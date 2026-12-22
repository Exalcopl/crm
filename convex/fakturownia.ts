import { ConvexError, v } from "convex/values";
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
    kind: v.optional(
      v.union(v.literal("estimate"), v.literal("client_order"), v.literal("proforma"))
    ),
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
      throw new ConvexError(
        "Brak zmiennej środowiskowej FAKTUROWNIA_API_TOKEN w Convex."
      );
    }

    const rawDomain = process.env.FAKTUROWNIA_DOMAIN?.trim();
    if (!rawDomain) {
      throw new ConvexError(
        "Brak zmiennej środowiskowej FAKTUROWNIA_DOMAIN w Convex (np. 'exalco' dla exalco.fakturownia.pl)."
      );
    }
    const subdomain = normalizeSubdomain(rawDomain);
    if (!subdomain) {
      throw new ConvexError("Nieprawidłowa wartość zmiennej FAKTUROWNIA_DOMAIN.");
    }

    if (args.positions.length === 0) {
      throw new ConvexError("Dodaj co najmniej jedną pozycję zamówienia.");
    }

    const context = await ctx.runQuery(
      internal.fakturowniaDocuments.getOrderCreateContext,
      { orderId: args.orderId }
    );
    if (!context) {
      throw new ConvexError("Zlecenie nie istnieje.");
    }

    const { order, client } = context;
    const buyerName =
      args.buyerName?.trim() || client?.name || order.clientName;
    if (!buyerName) {
      throw new ConvexError("Podaj nazwę nabywcy.");
    }

    const buyerNip = args.buyerNip?.trim() || client?.nip || undefined;
    const buyerEmail =
      args.buyerEmail?.trim() || client?.email || order.clientEmail || undefined;
    const buyerStreet = args.buyerStreet?.trim() || client?.street || undefined;
    const { postCode: buyerPostCode, city: buyerCity } = splitPostalCity(
      args.buyerPostalCity?.trim() || client?.postalCity
    );

    const today = new Date().toISOString().slice(0, 10);
    const kind = args.kind ?? "estimate";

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

    // Pobierz domyślny dział (sprzedawcę) z Fakturowni, aby uniknąć błędu "seller_name - pole nie może być puste"
    let departmentId: number | undefined = process.env.FAKTUROWNIA_DEPARTMENT_ID
      ? Number(process.env.FAKTUROWNIA_DEPARTMENT_ID)
      : undefined;
    if (departmentId !== undefined && !Number.isFinite(departmentId)) {
      departmentId = undefined;
    }
    let sellerName: string | undefined = process.env.FAKTUROWNIA_SELLER_NAME?.trim() || undefined;
    let sellerTaxNo: string | undefined;
    let sellerStreet: string | undefined;
    let sellerPostCode: string | undefined;
    let sellerCity: string | undefined;
    let deptDebug = "skipped";
    let invDebug = "skipped";

    if (!sellerName) {
      try {
        const deptRes = await fetch(
          `https://${subdomain}.fakturownia.pl/departments.json?api_token=${encodeURIComponent(apiToken)}`,
          { headers: { Accept: "application/json" } }
        );
        if (deptRes.ok) {
          const depts = (await deptRes.json()) as Array<{
            id?: number;
            name?: string | null;
            company_name?: string | null;
            tax_no?: string | null;
            street?: string | null;
            post_code?: string | null;
            city?: string | null;
            main?: boolean;
            default?: boolean;
          }>;
          deptDebug = `ok(count=${Array.isArray(depts) ? depts.length : "non-array"})`;
          if (Array.isArray(depts) && depts.length > 0) {
            const chosen =
              depts.find((d) => (d.main || d.default) && (d.company_name?.trim() || d.name?.trim())) ??
              depts.find((d) => Boolean(d.company_name?.trim() || d.name?.trim())) ??
              depts[0];
            if (!departmentId && chosen && typeof chosen.id === "number") {
              departmentId = chosen.id;
            }
            const resolvedName = chosen?.company_name?.trim() || chosen?.name?.trim();
            if (resolvedName) sellerName = resolvedName;
            if (chosen?.tax_no?.trim()) sellerTaxNo = chosen.tax_no.trim();
            if (chosen?.street?.trim()) sellerStreet = chosen.street.trim();
            if (chosen?.post_code?.trim()) sellerPostCode = chosen.post_code.trim();
            if (chosen?.city?.trim()) sellerCity = chosen.city.trim();
            deptDebug += ` keys=${Object.keys(chosen ?? {}).join(",")}`;
          }
        } else {
          deptDebug = `http_${deptRes.status}`;
        }
      } catch (e) {
        deptDebug = `err:${e instanceof Error ? e.message : "unknown"}`;
      }
    }

    // Fallback: jeśli /departments.json nie zwróciło seller_name, pobierz dane sprzedawcy z ostatniego dokumentu w Fakturowni
    if (!sellerName) {
      try {
        const invRes = await fetch(
          `https://${subdomain}.fakturownia.pl/invoices.json?per_page=1&api_token=${encodeURIComponent(apiToken)}`,
          { headers: { Accept: "application/json" } }
        );
        if (invRes.ok) {
          const invs = (await invRes.json()) as Array<{
            department_id?: number | null;
            seller_name?: string | null;
            seller_tax_no?: string | null;
            seller_street?: string | null;
            seller_post_code?: string | null;
            seller_city?: string | null;
          }>;
          invDebug = `ok(count=${Array.isArray(invs) ? invs.length : "non-array"})`;
          const last = Array.isArray(invs) ? invs[0] : undefined;
          if (last) {
            if (!departmentId && typeof last.department_id === "number") {
              departmentId = last.department_id;
            }
            if (last.seller_name?.trim()) sellerName = last.seller_name.trim();
            if (!sellerTaxNo && last.seller_tax_no?.trim()) sellerTaxNo = last.seller_tax_no.trim();
            if (!sellerStreet && last.seller_street?.trim()) sellerStreet = last.seller_street.trim();
            if (!sellerPostCode && last.seller_post_code?.trim()) sellerPostCode = last.seller_post_code.trim();
            if (!sellerCity && last.seller_city?.trim()) sellerCity = last.seller_city.trim();
          }
        } else {
          invDebug = `http_${invRes.status}`;
        }
      } catch (e) {
        invDebug = `err:${e instanceof Error ? e.message : "unknown"}`;
      }
    }

    const payload = {
      api_token: apiToken,
      invoice: {
        kind,
        oid: order.orderNumber,
        issue_date: today,
        sell_date: today,
        ...(departmentId ? { department_id: departmentId } : {}),
        ...(sellerName ? { seller_name: sellerName } : {}),
        ...(sellerTaxNo ? { seller_tax_no: sellerTaxNo } : {}),
        ...(sellerStreet ? { seller_street: sellerStreet } : {}),
        ...(sellerPostCode ? { seller_post_code: sellerPostCode } : {}),
        ...(sellerCity ? { seller_city: sellerCity } : {}),
        buyer_name: buyerName,
        ...(buyerNip ? { buyer_tax_no: buyerNip } : {}),
        ...(buyerEmail ? { buyer_email: buyerEmail } : {}),
        ...(buyerStreet ? { buyer_street: buyerStreet } : {}),
        ...(buyerPostCode ? { buyer_post_code: buyerPostCode } : {}),
        ...(buyerCity ? { buyer_city: buyerCity } : {}),
        ...(args.notes?.trim() ? { description: args.notes.trim() } : {}),
        positions: normalizedPositions.map((p) => ({
          name: p.name,
          tax: /^\d+$/.test(p.vatRate) ? Number(p.vatRate) : p.vatRate,
          quantity: p.quantity,
          quantity_unit: p.unit,
          price_net: p.priceNetto,
          total_price_gross: p.totalBrutto,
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
      console.error("Fakturownia API error:", response.status, responseText);
      let errMsg = `Błąd API Fakturowni (HTTP ${response.status}).`;
      if (typeof parsed.message === "string" && parsed.message.trim()) {
        errMsg = parsed.message;
      } else if (parsed.message && typeof parsed.message === "object") {
        errMsg = `Błąd walidacji Fakturowni: ${JSON.stringify(parsed.message)} [dept=${deptDebug}, inv=${invDebug}, sellerName=${Boolean(sellerName)}, deptId=${departmentId ?? "none"}]`;
      } else if (typeof parsed.error === "string" && parsed.error.trim()) {
        errMsg = parsed.error;
      }
      throw new ConvexError(errMsg);
    }

    const fakturowniaId = Number(parsed.id);
    if (!Number.isFinite(fakturowniaId)) {
      throw new ConvexError("Nieoczekiwana odpowiedź z API Fakturowni (brak ID dokumentu).");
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

export const deleteDocumentInFakturownia = action({
  args: {
    documentId: v.id("fakturowniaDocuments"),
  },
  handler: async (ctx, { documentId }): Promise<{ deleted: true }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new ConvexError("Brak autoryzacji.");
    }

    const check = await ctx.runQuery(
      internal.fakturowniaDocuments.getDocumentForDelete,
      { id: documentId, userId }
    );
    if (!check.allowed) {
      throw new ConvexError("Tylko Super Admin może usuwać dokumenty Fakturowni.");
    }
    if (!check.doc) {
      throw new ConvexError("Dokument nie istnieje.");
    }

    const apiToken = process.env.FAKTUROWNIA_API_TOKEN?.trim();
    const rawDomain = process.env.FAKTUROWNIA_DOMAIN?.trim();
    if (!apiToken || !rawDomain) {
      throw new ConvexError("Brak konfiguracji FAKTUROWNIA_API_TOKEN lub FAKTUROWNIA_DOMAIN w Convex.");
    }
    const subdomain = normalizeSubdomain(rawDomain);

    const endpoint = `https://${subdomain}.fakturownia.pl/invoices/${check.doc.fakturowniaId}.json?api_token=${encodeURIComponent(apiToken)}`;
    const response = await fetch(endpoint, {
      method: "DELETE",
      headers: { Accept: "application/json" },
    });

    // 404 oznacza, że dokument został już wcześniej usunięty w Fakturowni — czyścimy wpis w CRM
    if (!response.ok && response.status !== 404) {
      const responseText = await response.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = responseText ? (JSON.parse(responseText) as Record<string, unknown>) : {};
      } catch {
        parsed = {};
      }
      const errMsg =
        (typeof parsed.message === "string" && parsed.message.trim()) ||
        (parsed.message && typeof parsed.message === "object"
          ? `Błąd Fakturowni: ${JSON.stringify(parsed.message)}`
          : null) ||
        (typeof parsed.error === "string" && parsed.error.trim()) ||
        `Nie udało się usunąć dokumentu w Fakturowni (HTTP ${response.status}).`;
      throw new ConvexError(errMsg);
    }

    await ctx.runMutation(internal.fakturowniaDocuments.removeDocument, {
      id: documentId,
    });

    return { deleted: true };
  },
});
