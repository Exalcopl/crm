import { v } from "convex/values";
import { query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import { hasPermission } from "./permissions";

export type SearchEntityType = "wyceny" | "zlecenia" | "faktury";

export interface SearchResultItem {
  id: string;
  type: SearchEntityType;
  title: string;
  subtitle?: string;
  details?: string;
  status?: {
    label: string;
    variant: "default" | "success" | "warning" | "info" | "secondary" | "danger";
  };
  url: string;
  updatedAt?: number;
  score: number;
  snippet?: string;
  sharepointWebUrl?: string;
  archived?: boolean;
}

const POLISH_CHAR_MAP: Record<string, string> = {
  ą: "a", Ą: "a",
  ć: "c", Ć: "c",
  ę: "e", Ę: "e",
  ł: "l", Ł: "l",
  ń: "n", Ń: "n",
  ó: "o", Ó: "o",
  ś: "s", Ś: "s",
  ź: "z", Ź: "z",
  ż: "z", Ż: "z",
};

export function normalizeText(text: string): string {
  if (!text) return "";
  const str = text.toLowerCase();
  let normalized = "";
  for (let i = 0; i < str.length; i++) {
    const char = str[i];
    normalized += POLISH_CHAR_MAP[char] || char;
  }
  return normalized;
}

export function normalizeDigitsOnly(text: string): string {
  if (!text) return "";
  return text.replace(/\D/g, "");
}

function calculateScore(
  queryNorm: string,
  digitsNorm: string,
  fields: { text: string; weight: number; isDigits?: boolean }[]
): { score: number; snippet?: string } {
  let totalScore = 0;
  let bestSnippet: string | undefined = undefined;
  const queryTokens = queryNorm.split(/\s+/).filter(Boolean);

  for (const field of fields) {
    if (!field.text) continue;
    const fieldNorm = normalizeText(field.text);

    // Exact match
    if (fieldNorm === queryNorm) {
      totalScore += field.weight * 10;
      if (!bestSnippet) bestSnippet = field.text;
    }
    // Starts with match
    else if (fieldNorm.startsWith(queryNorm)) {
      totalScore += field.weight * 5;
      if (!bestSnippet) bestSnippet = field.text;
    }
    // Includes match
    else if (fieldNorm.includes(queryNorm)) {
      totalScore += field.weight * 2;
      if (!bestSnippet) bestSnippet = field.text;
    }
    // Multi-word token match (e.g. words in different order or extra whitespace)
    else if (
      queryTokens.length > 1 &&
      queryTokens.every((token) => fieldNorm.includes(token))
    ) {
      totalScore += field.weight * 1.5;
      if (!bestSnippet) bestSnippet = field.text;
    }

    // Check digit matching for phones / NIP / postal codes
    if (field.isDigits && digitsNorm.length >= 3) {
      const fieldDigits = normalizeDigitsOnly(field.text);
      if (fieldDigits.includes(digitsNorm)) {
        totalScore += field.weight * 4;
        if (!bestSnippet) bestSnippet = field.text;
      }
    }
  }

  return { score: totalScore, snippet: bestSnippet };
}

function getQuoteStatusVariant(
  status: string
): "default" | "success" | "warning" | "info" | "secondary" | "danger" {
  switch (status) {
    case "Zrobione":
      return "success";
    case "Pomiary i uzgodnienia":
      return "info";
    case "Kontakt z klientem":
      return "warning";
    case "Do zrobienia":
    default:
      return "secondary";
  }
}

function getOrderStatusVariant(
  status: string
): "default" | "success" | "warning" | "info" | "secondary" | "danger" {
  switch (status) {
    case "gotowe":
      return "success";
    case "produkcja":
    case "montaz":
      return "info";
    case "akceptacja":
    case "kompletacja":
      return "warning";
    case "wstrzymane":
      return "danger";
    case "nowe":
    default:
      return "secondary";
  }
}

function formatCurrency(value: number | null | undefined, currency = "PLN"): string {
  if (value === null || value === undefined) return "";
  return new Intl.NumberFormat("pl-PL", {
    style: "currency",
    currency: currency || "PLN",
    maximumFractionDigits: currency === "PLN" ? 0 : 2,
  }).format(value);
}

function getInvoiceCategoryLabel(category?: string, direction?: string): string {
  if (category === "purchase") return "Zakupowa";
  if (category === "cost" || direction === "expense") return "Kosztowa";
  return "Sprzedażowa";
}

export const querySearch = query({
  args: {
    query: v.string(),
    types: v.optional(v.array(v.string())),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return [];
    }

    const rawQuery = args.query.trim();
    if (!rawQuery) {
      return [];
    }

    // Check permissions independently for quotes/orders and finance
    const canReadQuotes = await hasPermission(ctx, "wyceny", "read");
    const canReadFinanse = await hasPermission(ctx, "finanse", "read");
    if (!canReadQuotes && !canReadFinanse) {
      return [];
    }

    // Check prefix filtering e.g. "w: pergola", "z: 2026", "f: FV/2026"
    let searchTypes: string[] =
      args.types ?? [
        ...(canReadQuotes ? ["wyceny", "zlecenia"] : []),
        ...(canReadFinanse ? ["faktury"] : []),
      ];
    let cleanQuery = rawQuery;

    if (rawQuery.toLowerCase().startsWith("w:")) {
      searchTypes = ["wyceny"];
      cleanQuery = rawQuery.slice(2).trim();
    } else if (rawQuery.toLowerCase().startsWith("z:")) {
      searchTypes = ["zlecenia"];
      cleanQuery = rawQuery.slice(2).trim();
    } else if (rawQuery.toLowerCase().startsWith("f:")) {
      searchTypes = ["faktury"];
      cleanQuery = rawQuery.slice(2).trim();
    }

    if (!cleanQuery) {
      return [];
    }

    const queryNorm = normalizeText(cleanQuery);
    const digitsNorm = normalizeDigitsOnly(cleanQuery);
    const maxLimit = args.limit ?? 20;

    const results: SearchResultItem[] = [];
    let allQuotes: Doc<"quotes">[] | null = null;
    const orderNumberById = new Map<string, string>();

    // 1. Search Quotes (including archived)
    if (canReadQuotes && searchTypes.includes("wyceny")) {
      allQuotes = await ctx.db.query("quotes").collect();

      for (const q of allQuotes) {
        const fields = [
          { text: q.code, weight: 10 },
          { text: q.customLabel ?? "", weight: 8 },
          { text: q.contact?.name ?? "", weight: 9 },
          { text: q.contact?.phone ?? "", weight: 7, isDigits: true },
          { text: q.contact?.email ?? "", weight: 7 },
          { text: q.contact?.nip ?? "", weight: 7, isDigits: true },
          { text: q.contact?.contactPerson ?? "", weight: 6 },
          { text: q.investment?.name ?? "", weight: 5 },
          { text: q.investment?.address ?? "", weight: 5 },
          { text: q.notes ?? "", weight: 3 },
        ];

        const { score, snippet } = calculateScore(queryNorm, digitsNorm, fields);

        if (score > 0) {
          const clientName = q.contact?.name ?? "Brak klienta";
          const cityOrAddr = q.contact?.postalCity || q.investment?.address || "";
          const valStr = formatCurrency(q.value);
          const isArchived = Boolean(q.archived);

          results.push({
            id: q._id,
            type: "wyceny",
            title: q.code + (q.customLabel ? ` (${q.customLabel})` : ""),
            subtitle: clientName + (cityOrAddr ? ` • ${cityOrAddr}` : ""),
            details: valStr ? `Wartość: ${valStr}` : undefined,
            status: {
              label: q.status,
              variant: getQuoteStatusVariant(q.status),
            },
            url: `/admin/wyceny/${q.code}`,
            score: isArchived ? score * 0.85 : score,
            snippet,
            sharepointWebUrl: q.sharepoint?.webUrl,
            archived: isArchived,
          });
        }
      }
    }

    // 2. Search Orders (including archived)
    if (canReadQuotes && searchTypes.includes("zlecenia")) {
      const orders = await ctx.db.query("orders").collect();
      for (const o of orders) {
        if (o.orderNumber) {
          orderNumberById.set(o._id, o.orderNumber);
        }
      }

      // Orders inherit customLabel from their linked quote when o.customLabel is unset
      const quoteCustomLabelById = new Map<string, string>();
      if (allQuotes) {
        for (const q of allQuotes) {
          if (q.customLabel) {
            quoteCustomLabelById.set(q._id, q.customLabel);
          }
        }
      } else {
        const missingQuoteIds = Array.from(
          new Set(
            orders
              .filter((o) => !o.customLabel && o.quoteId)
              .map((o) => o.quoteId!)
          )
        );
        const linkedQuotes = await Promise.all(
          missingQuoteIds.map((id) => ctx.db.get(id))
        );
        for (const q of linkedQuotes) {
          if (q?.customLabel) {
            quoteCustomLabelById.set(q._id, q.customLabel);
          }
        }
      }

      for (const o of orders) {
        const effectiveCustomLabel =
          o.customLabel ||
          (o.quoteId ? quoteCustomLabelById.get(o.quoteId) : undefined) ||
          "";

        const itemsText = (o.items || [])
          .map((item) => item.description)
          .join(" ");

        const fields = [
          { text: o.orderNumber, weight: 10 },
          { text: effectiveCustomLabel, weight: 8 },
          { text: o.clientName ?? "", weight: 9 },
          { text: o.clientPhone ?? "", weight: 7, isDigits: true },
          { text: o.clientEmail ?? "", weight: 7 },
          { text: o.investment?.address ?? "", weight: 5 },
          { text: o.notes ?? "", weight: 3 },
          { text: itemsText, weight: 4 },
        ];

        const { score, snippet } = calculateScore(queryNorm, digitsNorm, fields);

        if (score > 0) {
          const clientName = o.clientName || "Brak klienta";
          const addr = o.investment?.address || "";
          const valStr = formatCurrency(o.valueBrutto);
          const isArchived = Boolean(o.archived);

          results.push({
            id: o._id,
            type: "zlecenia",
            title: o.orderNumber + (effectiveCustomLabel ? ` (${effectiveCustomLabel})` : ""),
            subtitle: clientName + (addr ? ` • ${addr}` : ""),
            details: valStr ? `Wartość: ${valStr} brutto` : undefined,
            status: {
              label: o.status,
              variant: getOrderStatusVariant(o.status),
            },
            url: `/admin/zlecenia/${o._id}`,

            score: isArchived ? score * 0.85 : score,
            snippet,
            sharepointWebUrl: o.sharepoint?.webUrl,
            archived: isArchived,
          });
        }
      }
    }

    // 3. Search Finance Invoices (Fakturownia + direct KSeF)
    if (canReadFinanse && searchTypes.includes("faktury")) {
      const invoices = await ctx.db.query("financeInvoices").collect();
      const verifications = await ctx.db
        .query("invoicePaymentVerifications")
        .collect();
      const verificationByInvoiceId = new Map(
        verifications.map((ver) => [ver.financeInvoiceId as string, ver])
      );

      // Resolve order numbers for linked invoices not yet in map
      const missingOrderIds = Array.from(
        new Set(
          invoices
            .map((inv) => inv.orderId)
            .filter(
              (id): id is NonNullable<typeof id> =>
                Boolean(id) && !orderNumberById.has(id as string)
            )
        )
      );
      if (missingOrderIds.length > 0) {
        const linkedOrders = await Promise.all(
          missingOrderIds.map((id) => ctx.db.get(id))
        );
        for (const o of linkedOrders) {
          if (o?.orderNumber) {
            orderNumberById.set(o._id, o.orderNumber);
          }
        }
      }

      const today = new Date().toISOString().slice(0, 10);

      for (const inv of invoices) {
        const linkedOrderNumber = inv.orderId
          ? orderNumberById.get(inv.orderId as string) ?? ""
          : "";

        const fields = [
          { text: inv.number, weight: 10 },
          { text: inv.ksefId ?? "", weight: 10 },
          { text: inv.buyerName ?? "", weight: 9 },
          { text: inv.buyerTaxNo ?? "", weight: 8, isDigits: true },
          { text: linkedOrderNumber, weight: 7 },
          { text: inv.description ?? "", weight: 3 },
        ];

        const { score, snippet } = calculateScore(queryNorm, digitsNorm, fields);
        if (score > 0) {
          const ver = verificationByInvoiceId.get(inv._id as string);
          const verificationStatus =
            ver?.verificationStatus ??
            (inv.fakturowniaStatus === "paid" ? "verified" : "unpaid");
          const isOverdue =
            verificationStatus !== "verified" &&
            Boolean(inv.paymentTo) &&
            inv.paymentTo! < today;

          let statusObj: SearchResultItem["status"];
          if (verificationStatus === "verified") {
            statusObj = { label: "Opłacona", variant: "success" };
          } else if (isOverdue) {
            statusObj = { label: "Po terminie", variant: "danger" };
          } else if (verificationStatus === "suggested") {
            statusObj = { label: "Do potwierdzenia", variant: "warning" };
          } else {
            statusObj = { label: "Nieopłacona", variant: "secondary" };
          }

          const categoryLabel = getInvoiceCategoryLabel(
            inv.invoiceCategory,
            inv.direction
          );
          const amountStr = formatCurrency(inv.totalBrutto, inv.currency);
          const subtitleParts = [inv.buyerName || "Brak kontrahenta"];
          if (inv.buyerTaxNo) subtitleParts.push(`NIP: ${inv.buyerTaxNo}`);
          if (linkedOrderNumber) subtitleParts.push(linkedOrderNumber);

          const detailParts = [`${amountStr} brutto`, categoryLabel];
          if (inv.issueDate) detailParts.push(inv.issueDate);

          results.push({
            id: inv._id,
            type: "faktury",
            title: inv.number,
            subtitle: subtitleParts.join(" • "),
            details: detailParts.join(" • "),
            status: statusObj,
            url: `/admin/finanse?invoice=${inv._id}`,
            updatedAt: inv.syncedAt,
            score,
            snippet,
          });
        }
      }
    }

    // Sort by relevance score descending
    results.sort((a, b) => b.score - a.score);

    return results.slice(0, maxLimit);
  },
});
