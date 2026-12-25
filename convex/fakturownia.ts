import { ConvexError, v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { action, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { deleteDriveItem, uploadFileToOrderSubfolder } from "./sharepoint";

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

export function appendOrderNumberToPositionName(
  positionName: string,
  orderNumber?: string | null
): string {
  const cleanName = positionName.trim();
  const cleanOrderNumber = orderNumber?.trim();
  if (!cleanName || !cleanOrderNumber) return cleanName;
  if (cleanName.toLowerCase().includes(cleanOrderNumber.toLowerCase())) {
    return cleanName;
  }
  return `${cleanName} ${cleanOrderNumber}`;
}

export function getFakturowniaCredentials(): { apiToken: string; subdomain: string } {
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
  return { apiToken, subdomain };
}

interface SellerInfo {
  departmentId?: number;
  sellerName?: string;
  sellerTaxNo?: string;
  sellerStreet?: string;
  sellerPostCode?: string;
  sellerCity?: string;
  deptDebug: string;
  invDebug: string;
}

async function resolveSellerInfo(
  apiToken: string,
  subdomain: string
): Promise<SellerInfo> {
  let departmentId: number | undefined = process.env.FAKTUROWNIA_DEPARTMENT_ID
    ? Number(process.env.FAKTUROWNIA_DEPARTMENT_ID)
    : undefined;
  if (departmentId !== undefined && !Number.isFinite(departmentId)) {
    departmentId = undefined;
  }
  let sellerName: string | undefined =
    process.env.FAKTUROWNIA_SELLER_NAME?.trim() || undefined;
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
            depts.find(
              (d) =>
                (d.main || d.default) &&
                (d.company_name?.trim() || d.name?.trim())
            ) ??
            depts.find((d) => Boolean(d.company_name?.trim() || d.name?.trim())) ??
            depts[0];
          if (!departmentId && chosen && typeof chosen.id === "number") {
            departmentId = chosen.id;
          }
          const resolvedName =
            chosen?.company_name?.trim() || chosen?.name?.trim();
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
          if (!sellerTaxNo && last.seller_tax_no?.trim())
            sellerTaxNo = last.seller_tax_no.trim();
          if (!sellerStreet && last.seller_street?.trim())
            sellerStreet = last.seller_street.trim();
          if (!sellerPostCode && last.seller_post_code?.trim())
            sellerPostCode = last.seller_post_code.trim();
          if (!sellerCity && last.seller_city?.trim())
            sellerCity = last.seller_city.trim();
        }
      } else {
        invDebug = `http_${invRes.status}`;
      }
    } catch (e) {
      invDebug = `err:${e instanceof Error ? e.message : "unknown"}`;
    }
  }

  return {
    departmentId,
    sellerName,
    sellerTaxNo,
    sellerStreet,
    sellerPostCode,
    sellerCity,
    deptDebug,
    invDebug,
  };
}

async function postFakturowniaInvoice(
  apiToken: string,
  subdomain: string,
  invoiceBody: Record<string, unknown>,
  sellerInfo: SellerInfo
) {
  const endpoint = `https://${subdomain}.fakturownia.pl/invoices.json`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      api_token: apiToken,
      invoice: invoiceBody,
    }),
  });

  const responseText = await response.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = responseText
      ? (JSON.parse(responseText) as Record<string, unknown>)
      : {};
  } catch {
    parsed = {};
  }

  if (!response.ok || parsed.code === "error") {
    console.error("Fakturownia API error:", response.status, responseText);
    let errMsg = `Błąd API Fakturowni (HTTP ${response.status}).`;
    if (typeof parsed.message === "string" && parsed.message.trim()) {
      errMsg = parsed.message;
    } else if (parsed.message && typeof parsed.message === "object") {
      errMsg = `Błąd walidacji Fakturowni: ${JSON.stringify(parsed.message)} [dept=${sellerInfo.deptDebug}, inv=${sellerInfo.invDebug}, sellerName=${Boolean(sellerInfo.sellerName)}, deptId=${sellerInfo.departmentId ?? "none"}]`;
    } else if (typeof parsed.error === "string" && parsed.error.trim()) {
      errMsg = parsed.error;
    }
    throw new ConvexError(errMsg);
  }

  const fakturowniaId = Number(parsed.id);
  if (!Number.isFinite(fakturowniaId)) {
    throw new ConvexError(
      "Nieoczekiwana odpowiedź z API Fakturowni (brak ID dokumentu)."
    );
  }

  const docNumber =
    (typeof parsed.number === "string" && parsed.number) || `#${fakturowniaId}`;
  const viewUrl =
    (typeof parsed.view_url === "string" && parsed.view_url) ||
    `https://${subdomain}.fakturownia.pl/invoices/${fakturowniaId}`;
  const status = typeof parsed.status === "string" ? parsed.status : undefined;
  const priceNet = Number(parsed.price_net);
  const priceGross = Number(parsed.price_gross);

  return {
    fakturowniaId,
    docNumber,
    viewUrl,
    status,
    priceNet: Number.isFinite(priceNet) ? Math.round(priceNet * 100) / 100 : undefined,
    priceGross: Number.isFinite(priceGross) ? Math.round(priceGross * 100) / 100 : undefined,
    parsedPositions: Array.isArray(parsed.positions) ? parsed.positions : undefined,
  };
}

function buildPaymentPayload(args: {
  paymentType: string;
  paymentDueMode: "days" | "date" | "off";
  paymentDueDays?: number;
  paymentDueDate?: string;
}): {
  fields: Record<string, unknown>;
  paymentToLabel: string;
} {
  if (args.paymentDueMode === "off") {
    return {
      fields: {
        payment_type: args.paymentType,
        payment_to_kind: "off",
      },
      paymentToLabel: "Brak terminu",
    };
  }
  if (args.paymentDueMode === "date") {
    const cleanDate = args.paymentDueDate?.trim();
    if (!cleanDate || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      throw new ConvexError("Wybierz poprawną datę terminu płatności z kalendarza.");
    }
    return {
      fields: {
        payment_type: args.paymentType,
        payment_to_kind: "other_date",
        payment_to: cleanDate,
      },
      paymentToLabel: cleanDate,
    };
  }

  const days = Math.round(args.paymentDueDays ?? 14);
  if (!Number.isFinite(days) || days < 0 || days > 365) {
    throw new ConvexError("Liczba dni terminu płatności musi wynosić od 0 do 365.");
  }
  return {
    fields: {
      payment_type: args.paymentType,
      payment_to_kind: days,
    },
    paymentToLabel: `${days} dni`,
  };
}

async function resolveBuyerAndContext(
  ctx: ActionCtx,
  orderId: Id<"orders">,
  overrides?: {
    buyerName?: string;
    buyerNip?: string;
    buyerEmail?: string;
    buyerStreet?: string;
    buyerPostalCity?: string;
  }
) {
  const context = await ctx.runQuery(
    internal.fakturowniaDocuments.getOrderCreateContext,
    { orderId }
  );
  if (!context) {
    throw new ConvexError("Zlecenie nie istnieje.");
  }

  const { order, client } = context;
  const buyerName =
    overrides?.buyerName?.trim() || client?.name || order.clientName;
  if (!buyerName) {
    throw new ConvexError("Podaj nazwę nabywcy.");
  }

  const buyerNip = overrides?.buyerNip?.trim() || client?.nip || undefined;
  const buyerEmail =
    overrides?.buyerEmail?.trim() ||
    client?.email ||
    order.clientEmail ||
    undefined;
  const buyerStreet =
    overrides?.buyerStreet?.trim() || client?.street || undefined;
  const { postCode: buyerPostCode, city: buyerCity } = splitPostalCity(
    overrides?.buyerPostalCity?.trim() || client?.postalCity
  );

  return {
    order,
    buyerFields: {
      buyer_name: buyerName,
      ...(buyerNip ? { buyer_tax_no: buyerNip } : {}),
      ...(buyerEmail ? { buyer_email: buyerEmail } : {}),
      ...(buyerStreet ? { buyer_street: buyerStreet } : {}),
      ...(buyerPostCode ? { buyer_post_code: buyerPostCode } : {}),
      ...(buyerCity ? { buyer_city: buyerCity } : {}),
    },
  };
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
      throw new ConvexError("Brak autoryzacji.");
    }

    const { apiToken, subdomain } = getFakturowniaCredentials();
    if (args.positions.length === 0) {
      throw new ConvexError("Dodaj co najmniej jedną pozycję zamówienia.");
    }

    const { order, buyerFields } = await resolveBuyerAndContext(
      ctx,
      args.orderId,
      args
    );
    const today = new Date().toISOString().slice(0, 10);
    const kind = args.kind ?? "estimate";

    const normalizedPositions = args.positions.map((pos) => {
      const cleanName = pos.name.trim();
      if (!cleanName) {
        throw new ConvexError("Nazwa pozycji na fakturze nie może być pusta.");
      }
      if (pos.quantity <= 0) {
        throw new ConvexError(
          `Ilość dla pozycji „${cleanName}” musi być większa od 0.`
        );
      }
      if (pos.priceNetto < 0) {
        throw new ConvexError(
          `Cena netto dla pozycji „${cleanName}” nie może być ujemna.`
        );
      }
      const priceNetto = Math.round(pos.priceNetto * 100) / 100;
      const totalBrutto = computeLineBrutto(
        priceNetto,
        pos.quantity,
        pos.vatRate
      );
      return {
        name: appendOrderNumberToPositionName(cleanName, order.orderNumber),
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

    const sellerInfo = await resolveSellerInfo(apiToken, subdomain);

    const invoiceBody: Record<string, unknown> = {
      kind,
      oid: order.orderNumber,
      issue_date: today,
      sell_date: today,
      ...(sellerInfo.departmentId
        ? { department_id: sellerInfo.departmentId }
        : {}),
      ...(sellerInfo.sellerName ? { seller_name: sellerInfo.sellerName } : {}),
      ...(sellerInfo.sellerTaxNo
        ? { seller_tax_no: sellerInfo.sellerTaxNo }
        : {}),
      ...(sellerInfo.sellerStreet
        ? { seller_street: sellerInfo.sellerStreet }
        : {}),
      ...(sellerInfo.sellerPostCode
        ? { seller_post_code: sellerInfo.sellerPostCode }
        : {}),
      ...(sellerInfo.sellerCity ? { seller_city: sellerInfo.sellerCity } : {}),
      ...buyerFields,
      ...(args.notes?.trim() ? { description: args.notes.trim() } : {}),
      positions: normalizedPositions.map((p) => ({
        name: p.name,
        tax: /^\d+$/.test(p.vatRate) ? Number(p.vatRate) : p.vatRate,
        quantity: p.quantity,
        quantity_unit: p.unit,
        price_net: p.priceNetto,
        total_price_gross: p.totalBrutto,
      })),
    };

    const result = await postFakturowniaInvoice(
      apiToken,
      subdomain,
      invoiceBody,
      sellerInfo
    );

    const documentId = await ctx.runMutation(
      internal.fakturowniaDocuments.recordCreatedDocument,
      {
        orderId: args.orderId,
        fakturowniaId: result.fakturowniaId,
        number: result.docNumber,
        kind,
        viewUrl: result.viewUrl,
        vatRate: summaryVatRate,
        totalNetto: result.priceNet ?? totalNetto,
        totalBrutto: result.priceGross ?? totalBrutto,
        positions: normalizedPositions,
        status: result.status,
        createdBy: userId,
      }
    );

    return {
      documentId,
      fakturowniaId: result.fakturowniaId,
      number: result.docNumber,
      viewUrl: result.viewUrl,
    };
  },
});

export const createInvoiceFromOrderInFakturownia = action({
  args: {
    orderId: v.id("orders"),
    sourceOrderFakturowniaId: v.number(),
    sourceVatRate: v.string(),
    sourceTotalNetto: v.number(),
    sourceTotalBrutto: v.number(),
    kind: v.union(v.literal("vat"), v.literal("advance"), v.literal("final")),
    advanceCreationMode: v.optional(
      v.union(v.literal("percent"), v.literal("amount"))
    ),
    advanceValue: v.optional(v.number()),
    relatedAdvanceIds: v.optional(v.array(v.number())),
    paymentType: v.string(),
    paymentDueMode: v.union(
      v.literal("days"),
      v.literal("date"),
      v.literal("off")
    ),
    paymentDueDays: v.optional(v.number()),
    paymentDueDate: v.optional(v.string()),
    customPositionName: v.optional(v.string()),
    notes: v.optional(v.string()),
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
      throw new ConvexError("Brak autoryzacji.");
    }

    const { apiToken, subdomain } = getFakturowniaCredentials();
    const { order, buyerFields } = await resolveBuyerAndContext(
      ctx,
      args.orderId
    );
    const payment = buildPaymentPayload({
      paymentType: args.paymentType,
      paymentDueMode: args.paymentDueMode,
      paymentDueDays: args.paymentDueDays,
      paymentDueDate: args.paymentDueDate,
    });

    if (args.kind === "advance") {
      const mode = args.advanceCreationMode ?? "percent";
      const val = args.advanceValue ?? 0;
      if (!Number.isFinite(val) || val <= 0) {
        throw new ConvexError("Podaj poprawną wartość zaliczki większą od 0.");
      }
      if (mode === "percent" && val > 100) {
        throw new ConvexError("Procent zaliczki nie może przekraczać 100%.");
      }

      const advSummary = await ctx.runQuery(
        internal.fakturowniaDocuments.getAdvanceSummaryForSourceOrder,
        {
          orderId: args.orderId,
          sourceOrderFakturowniaId: args.sourceOrderFakturowniaId,
        }
      );
      const remainingBrutto = Math.max(
        0,
        Math.round((args.sourceTotalBrutto - advSummary.existingAdvanceBrutto) * 100) / 100
      );
      const requestedBrutto =
        mode === "percent"
          ? Math.round(args.sourceTotalBrutto * (val / 100) * 100) / 100
          : Math.round(val * 100) / 100;

      if (remainingBrutto <= 0) {
        throw new ConvexError(
          "Wykorzystano już 100% wartości zamówienia na zaliczki. Wystaw fakturę końcową."
        );
      }
      if (requestedBrutto > remainingBrutto + 0.01) {
        const remainingPct =
          args.sourceTotalBrutto > 0
            ? Math.round((remainingBrutto / args.sourceTotalBrutto) * 1000) / 10
            : 0;
        throw new ConvexError(
          `Suma zaliczek nie może przekroczyć 100% wartości zamówienia. Maksymalna pozostała zaliczka to ${remainingPct}% (${remainingBrutto.toFixed(2)} zł brutto).`
        );
      }
    }

    const sellerInfo = await resolveSellerInfo(apiToken, subdomain);
    const today = new Date().toISOString().slice(0, 10);
    const cleanCustomName = args.customPositionName?.trim();

    const invoiceBody: Record<string, unknown> = {
      kind: args.kind,
      copy_invoice_from: args.sourceOrderFakturowniaId,
      oid: order.orderNumber,
      issue_date: today,
      sell_date: today,
      ...(sellerInfo.departmentId
        ? { department_id: sellerInfo.departmentId }
        : {}),
      ...(sellerInfo.sellerName ? { seller_name: sellerInfo.sellerName } : {}),
      ...(sellerInfo.sellerTaxNo
        ? { seller_tax_no: sellerInfo.sellerTaxNo }
        : {}),
      ...(sellerInfo.sellerStreet
        ? { seller_street: sellerInfo.sellerStreet }
        : {}),
      ...(sellerInfo.sellerPostCode
        ? { seller_post_code: sellerInfo.sellerPostCode }
        : {}),
      ...(sellerInfo.sellerCity ? { seller_city: sellerInfo.sellerCity } : {}),
      ...buyerFields,
      ...payment.fields,
      ...(args.notes?.trim() ? { description: args.notes.trim() } : {}),
    };

    if (args.kind === "advance") {
      invoiceBody.advance_creation_mode = args.advanceCreationMode ?? "percent";
      invoiceBody.advance_value = String(args.advanceValue);
      if (cleanCustomName) {
        invoiceBody.position_name = appendOrderNumberToPositionName(
          cleanCustomName,
          order.orderNumber
        );
      }
    }

    if (
      args.kind === "final" &&
      args.relatedAdvanceIds &&
      args.relatedAdvanceIds.length > 0
    ) {
      invoiceBody.invoice_ids = args.relatedAdvanceIds;
    }

    const result = await postFakturowniaInvoice(
      apiToken,
      subdomain,
      invoiceBody,
      sellerInfo
    );

    // Upewnij się, że każda pozycja na wystawionej fakturze (VAT / zaliczka / końcowa)
    // uwzględnia własną nazwę (jeśli podano) oraz ma na końcu numer zlecenia CRM
    if (result.parsedPositions && result.parsedPositions.length > 0) {
      const positionsToUpdate: Array<{ id: number; name: string }> = [];
      for (let idx = 0; idx < result.parsedPositions.length; idx++) {
        const pos = result.parsedPositions[idx] as
          | { id?: number; name?: string | null }
          | undefined;
        if (!pos?.id) continue;
        const currentName = typeof pos.name === "string" ? pos.name.trim() : "";
        const baseName =
          args.kind !== "advance" && idx === 0 && cleanCustomName
            ? cleanCustomName
            : currentName;
        if (!baseName) continue;
        const desiredName = appendOrderNumberToPositionName(
          baseName,
          order.orderNumber
        );
        if (desiredName && desiredName !== currentName) {
          positionsToUpdate.push({ id: pos.id, name: desiredName });
        }
      }

      if (positionsToUpdate.length > 0) {
        try {
          const putRes = await fetch(
            `https://${subdomain}.fakturownia.pl/invoices/${result.fakturowniaId}.json`,
            {
              method: "PUT",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
              },
              body: JSON.stringify({
                api_token: apiToken,
                invoice: {
                  positions: positionsToUpdate,
                },
              }),
            }
          );
          if (!putRes.ok) {
            const errText = await putRes.text().catch(() => "");
            console.error(
              `Failed to update position names on Fakturownia invoice (${putRes.status}):`,
              errText
            );
          }
        } catch (err) {
          console.error(
            "Failed to update position names on Fakturownia invoice:",
            err
          );
        }
      }
    }

    let fallbackNetto = args.sourceTotalNetto;
    let fallbackBrutto = args.sourceTotalBrutto;
    if (args.kind === "advance" && args.advanceValue) {
      if ((args.advanceCreationMode ?? "percent") === "percent") {
        const ratio = args.advanceValue / 100;
        fallbackNetto = Math.round(args.sourceTotalNetto * ratio * 100) / 100;
        fallbackBrutto = Math.round(args.sourceTotalBrutto * ratio * 100) / 100;
      } else {
        fallbackBrutto = Math.round(args.advanceValue * 100) / 100;
        fallbackNetto = /^\d+$/.test(args.sourceVatRate)
          ? Math.round(
              (fallbackBrutto / (1 + Number(args.sourceVatRate) / 100)) * 100
            ) / 100
          : fallbackBrutto;
      }
    }

    let sharepointUpload: { itemId: string; webUrl: string; fileName: string } | null = null;
    const orderFolderItemId = order.sharepoint?.subfolderItemId;
    if (order.sharepoint?.driveId && orderFolderItemId) {
      try {
        const pdfRes = await fetch(
          `https://${subdomain}.fakturownia.pl/invoices/${result.fakturowniaId}.pdf?api_token=${encodeURIComponent(apiToken)}`
        );
        if (pdfRes.ok) {
          const pdfBytes = await pdfRes.arrayBuffer();
          const safeNum = result.docNumber.replace(/[/\\:*?"<>|]+/g, "_");
          sharepointUpload = await uploadFileToOrderSubfolder({
            driveId: order.sharepoint.driveId,
            orderFolderItemId,
            subfolderName: "Faktury",
            fileName: `${safeNum}.pdf`,
            contentType: "application/pdf",
            bytes: pdfBytes,
          });
        } else {
          console.error(
            `Fakturownia PDF download failed (${pdfRes.status}) for invoice ${result.fakturowniaId}`
          );
        }
      } catch (err) {
        console.error("SharePoint Faktury PDF upload failed:", err);
      }
    }

    const documentId = await ctx.runMutation(
      internal.fakturowniaDocuments.recordCreatedDocument,
      {
        orderId: args.orderId,
        fakturowniaId: result.fakturowniaId,
        number: result.docNumber,
        kind: args.kind,
        viewUrl: result.viewUrl,
        sharepointWebUrl: sharepointUpload?.webUrl,
        sharepointItemId: sharepointUpload?.itemId,
        sharepointFileName: sharepointUpload?.fileName,
        parentFakturowniaId: args.sourceOrderFakturowniaId,
        relatedAdvanceIds:
          args.kind === "final" ? args.relatedAdvanceIds : undefined,
        paymentType: args.paymentType,
        paymentToLabel: payment.paymentToLabel,
        vatRate: args.sourceVatRate,
        totalNetto: result.priceNet ?? fallbackNetto,
        totalBrutto: result.priceGross ?? fallbackBrutto,
        positions: [],
        status: result.status,
        createdBy: userId,
      }
    );

    return {
      documentId,
      fakturowniaId: result.fakturowniaId,
      number: result.docNumber,
      viewUrl: result.viewUrl,
    };
  },
});

export const deleteDocumentInFakturownia = action({
  args: {
    documentId: v.id("fakturowniaDocuments"),
  },
  handler: async (
    ctx,
    { documentId }
  ): Promise<{
    deleted: true;
    deletedFinanceInvoices: number;
    unlinkedFinanceInvoices: number;
    removedChildDocuments: number;
    deletedSharepointFiles: number;
  }> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      throw new ConvexError("Brak autoryzacji.");
    }

    const check = await ctx.runQuery(
      internal.fakturowniaDocuments.getDocumentForDelete,
      { id: documentId, userId }
    );
    if (!check.allowed) {
      throw new ConvexError(
        "Tylko Super Admin może usuwać dokumenty Fakturowni."
      );
    }
    if (!check.doc) {
      throw new ConvexError("Dokument nie istnieje.");
    }

    const { apiToken, subdomain } = getFakturowniaCredentials();
    const endpoint = `https://${subdomain}.fakturownia.pl/invoices/${check.doc.fakturowniaId}.json?api_token=${encodeURIComponent(apiToken)}`;
    const response = await fetch(endpoint, {
      method: "DELETE",
      headers: { Accept: "application/json" },
    });

    if (!response.ok && response.status !== 404) {
      const responseText = await response.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = responseText
          ? (JSON.parse(responseText) as Record<string, unknown>)
          : {};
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

    // Jeśli usuwamy zamówienie bazowe, sprawdź w Fakturowni które z powiązanych faktur już nie istnieją (404)
    const deletedChildFakturowniaIds: number[] = [];
    for (const child of check.childDocs) {
      try {
        const childRes = await fetch(
          `https://${subdomain}.fakturownia.pl/invoices/${child.fakturowniaId}.json?api_token=${encodeURIComponent(apiToken)}`,
          { headers: { Accept: "application/json" } }
        );
        if (childRes.status === 404) {
          deletedChildFakturowniaIds.push(child.fakturowniaId);
        }
      } catch (err) {
        console.error(
          `Nie udało się sprawdzić statusu powiązanej faktury ${child.fakturowniaId} w Fakturowni:`,
          err
        );
      }
    }

    // Usuń powiązane pliki PDF z folderu SharePoint → Faktury (dla usuwanego dokumentu i odpinanych faktur)
    const driveId = check.driveId || process.env.MS_GRAPH_DRIVE_ID;
    let deletedSharepointFiles = 0;
    if (driveId) {
      const spItemsToDelete = [
        check.doc.sharepointItemId,
        ...check.childDocs.map((c) => c.sharepointItemId),
      ].filter((itemId): itemId is string => Boolean(itemId));

      for (const itemId of spItemsToDelete) {
        try {
          const removed = await deleteDriveItem({ driveId, itemId });
          if (removed) deletedSharepointFiles += 1;
        } catch (err) {
          console.error(
            `Nie udało się usunąć pliku PDF (${itemId}) z SharePoint Faktury:`,
            err
          );
        }
      }
    }

    const dbRes = await ctx.runMutation(
      internal.fakturowniaDocuments.removeDocument,
      {
        id: documentId,
        deletedChildFakturowniaIds,
      }
    );

    return {
      deleted: true,
      deletedFinanceInvoices: dbRes.deletedFinanceInvoices,
      unlinkedFinanceInvoices: dbRes.unlinkedFinanceInvoices,
      removedChildDocuments: dbRes.removedChildDocuments,
      deletedSharepointFiles,
    };
  },
});
