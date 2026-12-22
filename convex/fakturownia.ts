import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

function normalizeSubdomain(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\.fakturownia\.pl.*$/i, "")
    .replace(/\/+$/, "");
}

function splitPostalCity(postalCity?: string): { postCode?: string; city?: string } {
  if (!postalCity) return {};
  const trimmed = postalCity.trim();
  const match = trimmed.match(/^(\d{2}-\d{3})\s+(.+)$/);
  if (match) {
    return { postCode: match[1], city: match[2].trim() };
  }
  return { city: trimmed || undefined };
}

function computeLineBrutto(priceNetto: number, quantity: number, vatRate: string): number {
  const lineNetto = priceNetto * quantity;
  if (/^\d+$/.test(vatRate)) {
    const rate = Number(vatRate);
    return Math.round(lineNetto * (1 + rate / 100) * 100) / 100;
  }
  return Math.round(lineNetto * 100) / 100;
}

export const createOrderInFakturownia = action({
  args: {
    orderId: v.id("orders"),
    kind: v.optional(v.union(v.literal("client_order"), v.literal("proforma"))),
    buyerName: v.optional(v.string()),
    buyerNip: v.optional(v.string()),
    buyerEmail: v.optional(v.string()),
    buyerStreet: v.optional(v.string()),
    buyerPostalCity: v.optional(v.string()),
    notes: v.optional(v.string()),
    positions: v.array(
      v.object({
        name: v.string(),
        vatRate: v.string(),
        unit: v.optional(v.string()),
        quantity: v.number(),
        priceNetto: v.number(),
      })
    ),
  },
  handler: async (
    ctx,
    args
  ): Promise<{
    documentId: Id<"fakturowniaDocuments">;
    fakturowniaId: number;
    number: string;
    viewUrl: string;
  }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new Error("Brak autoryzacji.");
    }

    const apiToken = process.env.FAKTUROWNIA_API_TOKEN?.trim();
    if (!apiToken) {
      throw new Error(
        "Brak zmiennej środowiskowej FAKTUROWNIA_API_TOKEN w Convex."
      );
    }

    const rawDomain = process.env.FAKTUROWNIA_DOMAIN?.trim();
    if (!rawDomain) {
      throw new Error(
        "Brak zmiennej środowiskowej FAKTUROWNIA_DOMAIN w Convex (np. 'exalco' dla exalco.fakturownia.pl)."
      );
    }
    const subdomain = normalizeSubdomain(rawDomain);
    if (!subdomain) {
      throw new Error("Nieprawidłowa wartość zmiennej FAKTUROWNIA_DOMAIN.");
    }

    if (args.positions.length === 0) {
      throw new Error("Dodaj co najmniej jedną pozycję zamówienia.");
    }

    const context = await ctx.runQuery(
      internal.fakturowniaDocuments.getOrderCreateContext,
      { orderId: args.orderId }
    );
    if (!context) {
      throw new Error("Zlecenie nie istnieje.");
    }

    const { order, client } = context;
    const buyerName =
      args.buyerName?.trim() || client?.name || order.clientName;
    if (!buyerName) {
      throw new Error("Podaj nazwę nabywcy.");
    }

    const buyerNip = args.buyerNip?.trim() || client?.nip || undefined;
    const buyerEmail =
      args.buyerEmail?.trim() || client?.email || order.clientEmail || undefined;
    const buyerStreet = args.buyerStreet?.trim() || client?.street || undefined;
    const { postCode: buyerPostCode, city: buyerCity } = splitPostalCity(
      args.buyerPostalCity?.trim() || client?.postalCity
    );

    const today = new Date().toISOString().slice(0, 10);
    const kind = args.kind ?? "client_order";

    const normalizedPositions = args.positions.map((pos) => {
      const cleanName = pos.name.trim();
      if (!cleanName) {
        throw new Error("Nazwa pozycji na fakturze nie może być pusta.");
      }
      if (pos.quantity <= 0) {
        throw new Error(`Ilość dla pozycji „${cleanName}” musi być większa od 0.`);
      }
      if (pos.priceNetto < 0) {
        throw new Error(`Cena netto dla pozycji „${cleanName}” nie może być ujemna.`);
      }
      const priceNetto = Math.round(pos.priceNetto * 100) / 100;
      const totalBrutto = computeLineBrutto(priceNetto, pos.quantity, pos.vatRate);
      return {
        name: cleanName,
        vatRate: pos.vatRate,
        unit: pos.unit?.trim() || "szt.",
        quantity: pos.quantity,
        priceNetto,
        totalBrutto,
      };
    });

    const totalNetto =
      Math.round(
        normalizedPositions.reduce(
          (acc, p) => acc + p.priceNetto * p.quantity,
          0
        ) * 100
      ) / 100;
    const totalBrutto =
      Math.round(
        normalizedPositions.reduce((acc, p) => acc + p.totalBrutto, 0) * 100
      ) / 100;

    const uniqueVatRates = Array.from(
      new Set(normalizedPositions.map((p) => p.vatRate))
    );
    const summaryVatRate =
      uniqueVatRates.length === 1 ? uniqueVatRates[0]! : "różne";

    const payload = {
      api_token: apiToken,
      invoice: {
        kind,
        oid: order.orderNumber,
        issue_date: today,
        sell_date: today,
        buyer_name: buyerName,
        ...(buyerNip ? { buyer_tax_no: buyerNip } : {}),
        ...(buyerEmail ? { buyer_email: buyerEmail } : {}),
        ...(buyerStreet ? { buyer_street: buyerStreet } : {}),
        ...(buyerPostCode ? { buyer_post_code: buyerPostCode } : {}),
        ...(buyerCity ? { buyer_city: buyerCity } : {}),
        ...(args.notes?.trim() ? { description: args.notes.trim() } : {}),
        positions: normalizedPositions.map((p) => ({
          name: p.name,
          tax: p.vatRate,
          quantity: p.quantity,
          quantity_unit: p.unit,
          price_net: p.priceNetto,
        })),
      },
    };

    const endpoint = `https://${subdomain}.fakturownia.pl/invoices.json`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });

    const responseText = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = responseText ? (JSON.parse(responseText) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (!response.ok || parsed.code === "error") {
      const errMsg =
        (typeof parsed.message === "string" && parsed.message) ||
        (typeof parsed.error === "string" && parsed.error) ||
        `Błąd API Fakturowni (HTTP ${response.status}).`;
      throw new Error(errMsg);
    }

    const fakturowniaId = Number(parsed.id);
    if (!Number.isFinite(fakturowniaId)) {
      throw new Error("Nieoczekiwana odpowiedź z API Fakturowni (brak ID dokumentu).");
    }

    const docNumber =
      (typeof parsed.number === "string" && parsed.number) ||
      `#${fakturowniaId}`;
    const viewUrl =
      (typeof parsed.view_url === "string" && parsed.view_url) ||
      `https://${subdomain}.fakturownia.pl/invoices/${fakturowniaId}`;
    const status = typeof parsed.status === "string" ? parsed.status : undefined;

    const documentId = await ctx.runMutation(
      internal.fakturowniaDocuments.recordCreatedDocument,
      {
        orderId: args.orderId,
        fakturowniaId,
        number: docNumber,
        kind,
        viewUrl,
        vatRate: summaryVatRate,
        totalNetto,
        totalBrutto,
        positions: normalizedPositions,
        status,
        createdBy: userId,
      }
    );

    return {
      documentId,
      fakturowniaId,
      number: docNumber,
      viewUrl,
    };
  },
});
