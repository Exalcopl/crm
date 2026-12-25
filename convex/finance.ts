import { ConvexError, v } from "convex/values";
import {
  action,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { getFakturowniaCredentials } from "./fakturownia";
import { deleteDriveItem } from "./sharepoint";
import { requireFinanseAuth } from "./enableBankingDb";
import {
  markInvoicePaidLocallyCore,
  markInvoiceUnpaidLocallyCore,
  normalizeCompanyName,
  normalizeTaxNoDigits,
  pruneDeletedFakturowniaInvoicesCore,
  resolveFakturowniaExpenseCounterparty,
  runPaymentVerificationCore,
  upsertFinanceInvoicesCore,
  upsertKsefInvoicesCore,
} from "./financeCore";
import { computeOrderNetSettlementMap } from "./financeOrderProgress";

type FakturowniaInvoiceApiRow = {
  id: number;
  number?: string | null;
  kind?: string | null;
  income?: boolean | null;
  category_id?: number | null;
  buyer_name?: string | null;
  buyer_tax_no?: string | null;
  seller_name?: string | null;
  seller_tax_no?: string | null;
  issue_date?: string | null;
  sell_date?: string | null;
  payment_to?: string | null;
  payment_type?: string | null;
  description?: string | null;
  currency?: string | null;
  price_net?: string | number | null;
  price_tax?: string | number | null;
  price_gross?: string | number | null;
  paid?: string | number | null;
  status?: string | null;
  view_url?: string | null;
  token?: string | null;
  gov_id?: string | null;
  gov_kind?: string | null;
  gov_status?: string | null;
  gov_link?: string | null;
  gov_verification_link?: string | null;
  seller_ksef_taxpayer_status?: string | null;
};

type FakturowniaPositionApiRow = {
  id?: number;
  name?: string | null;
  description?: string | null;
  code?: string | null;
  gtu_code?: string | null;
  quantity?: string | number | null;
  quantity_unit?: string | null;
  tax?: string | number | null;
  price_net?: string | number | null;
  price_gross?: string | number | null;
  total_price_net?: string | number | null;
  total_price_tax?: string | number | null;
  total_price_gross?: string | number | null;
};

function parseOptionalNumber(val: string | number | null | undefined): number | undefined {
  if (val === null || val === undefined || val === "") return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined;
}

export const upsertSyncedInvoices = internalMutation({
  args: {
    invoices: v.array(
      v.object({
        fakturowniaId: v.number(),
        number: v.string(),
        kind: v.string(),
        direction: v.optional(v.string()),
        invoiceCategory: v.optional(v.string()),
        fakturowniaCategoryId: v.optional(v.number()),
        buyerName: v.string(),
        buyerTaxNo: v.optional(v.string()),
        issueDate: v.string(),
        sellDate: v.optional(v.string()),
        paymentTo: v.optional(v.string()),
        paymentType: v.optional(v.string()),
        description: v.optional(v.string()),
        currency: v.string(),
        priceNetto: v.optional(v.number()),
        priceTax: v.optional(v.number()),
        totalBrutto: v.number(),
        paidAmount: v.number(),
        ksefId: v.optional(v.string()),
        ksefKind: v.optional(v.string()),
        ksefStatus: v.optional(v.string()),
        ksefLink: v.optional(v.string()),
        ksefVerificationLink: v.optional(v.string()),
        fakturowniaStatus: v.string(),
        viewUrl: v.optional(v.string()),
      })
    ),
    pruneOptions: v.optional(
      v.object({
        pruneDirections: v.array(
          v.union(v.literal("income"), v.literal("expense"))
        ),
        pruneSinceIssueDate: v.string(),
      })
    ),
    confirmedDeletedFakturowniaIds: v.optional(v.array(v.number())),
  },
  handler: async (
    ctx,
    { invoices, pruneOptions, confirmedDeletedFakturowniaIds }
  ) => {
    const stats = await upsertFinanceInvoicesCore(ctx, invoices);
    const shouldPrune =
      Boolean(pruneOptions) ||
      Boolean(
        confirmedDeletedFakturowniaIds &&
          confirmedDeletedFakturowniaIds.length > 0
      );
    const prune = shouldPrune
      ? await pruneDeletedFakturowniaInvoicesCore(ctx, {
          seenFakturowniaIds: invoices.map((i) => i.fakturowniaId),
          pruneDirections: pruneOptions?.pruneDirections ?? [],
          pruneSinceIssueDate: pruneOptions?.pruneSinceIssueDate ?? "",
          confirmedDeletedFakturowniaIds,
        })
      : { deleted: 0, deletedCrmDocuments: 0, sharepointItemsToDelete: [] };
    const verification = await runPaymentVerificationCore(ctx);
    return {
      ...stats,
      deleted: prune.deleted,
      deletedCrmDocuments: prune.deletedCrmDocuments,
      sharepointItemsToDelete: prune.sharepointItemsToDelete,
      verification,
    };
  },
});

export const runVerification = mutation({
  args: {},
  handler: async (ctx) => {
    await requireFinanseAuth(ctx, "update");
    return await runPaymentVerificationCore(ctx);
  },
});

export const confirmVerification = mutation({
  args: {
    financeInvoiceId: v.id("financeInvoices"),
    bankTransactionId: v.optional(v.id("bankTransactions")),
    matchedAmount: v.optional(v.number()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireFinanseAuth(ctx, "update");
    const invoice = await ctx.db.get(args.financeInvoiceId);
    if (!invoice) throw new Error("Faktura nie istnieje.");

    let txAmount = args.matchedAmount ?? invoice.totalBrutto;
    if (args.bankTransactionId) {
      const tx = await ctx.db.get(args.bankTransactionId);
      if (!tx) throw new Error("Wybrana transakcja bankowa nie istnieje.");
      txAmount = args.matchedAmount ?? tx.amount;
    }

    const existing = await ctx.db
      .query("invoicePaymentVerifications")
      .withIndex("by_invoice", (q) =>
        q.eq("financeInvoiceId", args.financeInvoiceId)
      )
      .first();

    const now = Date.now();
    const payload = {
      financeInvoiceId: args.financeInvoiceId,
      bankTransactionId: args.bankTransactionId,
      verificationStatus: "verified",
      matchMethod: "manual",
      matchedAmount: txAmount,
      note: args.note,
      verifiedBy: userId,
      verifiedAt: now,
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, payload);
    } else {
      await ctx.db.insert("invoicePaymentVerifications", payload);
    }

    return { ok: true };
  },
});

export const upsertKsefInvoices = internalMutation({
  args: {
    invoices: v.array(
      v.object({
        ksefId: v.string(),
        number: v.string(),
        kind: v.string(),
        direction: v.union(v.literal("income"), v.literal("expense")),
        invoiceCategory: v.union(
          v.literal("sales"),
          v.literal("purchase"),
          v.literal("cost")
        ),
        buyerName: v.string(),
        buyerTaxNo: v.optional(v.string()),
        issueDate: v.string(),
        sellDate: v.optional(v.string()),
        paymentTo: v.optional(v.string()),
        paymentType: v.optional(v.string()),
        description: v.optional(v.string()),
        currency: v.string(),
        priceNetto: v.optional(v.number()),
        priceTax: v.optional(v.number()),
        totalBrutto: v.number(),
        ksefLink: v.optional(v.string()),
        ksefVerificationLink: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, { invoices }) => {
    return await upsertKsefInvoicesCore(ctx, invoices);
  },
});

export const runVerificationInternal = internalMutation({
  args: {},
  handler: async (ctx) => {
    return await runPaymentVerificationCore(ctx);
  },
});

export const getInvoiceForMarkPaid = internalQuery({
  args: {
    financeInvoiceId: v.id("financeInvoices"),
  },
  handler: async (ctx, { financeInvoiceId }) => {
    return await ctx.db.get(financeInvoiceId);
  },
});

export const markInvoicePaidLocally = internalMutation({
  args: {
    financeInvoiceId: v.id("financeInvoices"),
    paidAmount: v.number(),
  },
  handler: async (ctx, { financeInvoiceId, paidAmount }) => {
    await markInvoicePaidLocallyCore(ctx, { financeInvoiceId, paidAmount });
  },
});

export const markInvoiceUnpaidLocally = internalMutation({
  args: {
    financeInvoiceId: v.id("financeInvoices"),
  },
  handler: async (ctx, { financeInvoiceId }) => {
    await markInvoiceUnpaidLocallyCore(ctx, { financeInvoiceId });
  },
});

export const syncFakturowniaInvoices = action({
  args: {
    period: v.optional(v.string()),
  },
  handler: async (
    ctx,
    { period }
  ): Promise<{ fetched: number; inserted: number; updated: number; deleted: number }> => {
    await ctx.runQuery(internal.enableBankingDb.assertFinanseAccess, {
      action: "update",
    });

    const { apiToken, subdomain } = getFakturowniaCredentials();
    const selectedPeriod = period?.trim() || "last_90_days";
    const collected: Array<{
      fakturowniaId: number;
      number: string;
      kind: string;
      direction: string;
      invoiceCategory: string;
      fakturowniaCategoryId?: number;
      buyerName: string;
      buyerTaxNo?: string;
      issueDate: string;
      sellDate?: string;
      paymentTo?: string;
      paymentType?: string;
      description?: string;
      currency: string;
      priceNetto?: number;
      priceTax?: number;
      totalBrutto: number;
      paidAmount: number;
      ksefId?: string;
      ksefKind?: string;
      ksefStatus?: string;
      ksefLink?: string;
      ksefVerificationLink?: string;
      fakturowniaStatus: string;
      viewUrl?: string;
    }> = [];
    const seenIds = new Set<number>();
    const completedDirections: Array<"income" | "expense"> = [];
    const ownTaxNos = new Set<string>();
    const ownNames = new Set<string>();

    const envKsefNip = normalizeTaxNoDigits(process.env.KSEF_NIP);
    if (envKsefNip.length >= 8) ownTaxNos.add(envKsefNip);
    const envSellerName = normalizeCompanyName(process.env.FAKTUROWNIA_SELLER_NAME);
    if (envSellerName) ownNames.add(envSellerName);

    for (const incomeParam of ["yes", "no"] as const) {
      const dir: "income" | "expense" = incomeParam === "no" ? "expense" : "income";
      let reachedEnd = false;
      for (let page = 1; page <= 10; page++) {
        const url = `https://${subdomain}.fakturownia.pl/invoices.json?income=${incomeParam}&period=${encodeURIComponent(
          selectedPeriod
        )}&per_page=100&page=${page}&api_token=${encodeURIComponent(apiToken)}`;

        const res = await fetch(url, {
          headers: { Accept: "application/json" },
        });

        if (!res.ok) {
          const text = await res.text();
          throw new ConvexError(
            `Błąd Fakturowni (${res.status}): ${text.slice(0, 300)}`
          );
        }

        const rows = (await res.json()) as FakturowniaInvoiceApiRow[];
        if (!Array.isArray(rows) || rows.length === 0) {
          reachedEnd = true;
          break;
        }

        for (const row of rows) {
          if (seenIds.has(row.id)) continue;
          seenIds.add(row.id);

          const kind = (row.kind ?? "vat").toLowerCase();
          // Pomijamy zamówienia / proformy (estimate) — weryfikujemy wystawione faktury
          if (kind === "estimate") continue;

          const isExpense = incomeParam === "no" || row.income === false;
          const direction = isExpense ? "expense" : "income";
          const invoiceCategory = isExpense ? "cost" : "sales";

          if (!isExpense) {
            const ownTax = normalizeTaxNoDigits(row.seller_tax_no);
            if (ownTax.length >= 8) ownTaxNos.add(ownTax);
            const ownName = normalizeCompanyName(row.seller_name);
            if (ownName) ownNames.add(ownName);
          }

          let counterpartyName: string;
          let counterpartyTaxNo: string | undefined;
          if (isExpense) {
            const resolved = resolveFakturowniaExpenseCounterparty(
              row,
              ownTaxNos,
              ownNames
            );
            counterpartyName = resolved.name;
            counterpartyTaxNo = resolved.taxNo;
          } else {
            counterpartyName = row.buyer_name?.trim() || "Nieznany kontrahent";
            counterpartyTaxNo = row.buyer_tax_no?.trim() || undefined;
          }

          const totalBrutto = Number(row.price_gross ?? 0);
          const paidAmount = Number(row.paid ?? 0);
          const viewUrl =
            row.view_url ??
            (row.token
              ? `https://${subdomain}.fakturownia.pl/invoice/${row.token}`
              : undefined);

          collected.push({
            fakturowniaId: row.id,
            number: row.number?.trim() || `#${row.id}`,
            kind,
            direction,
            invoiceCategory,
            fakturowniaCategoryId:
              typeof row.category_id === "number" ? row.category_id : undefined,
            buyerName: counterpartyName,
            buyerTaxNo: counterpartyTaxNo,
            issueDate: row.issue_date?.slice(0, 10) || "",
            sellDate: row.sell_date?.slice(0, 10) || undefined,
            paymentTo: row.payment_to?.slice(0, 10) || undefined,
            paymentType: row.payment_type?.trim() || undefined,
            description: row.description?.trim() || undefined,
            currency: (row.currency ?? "PLN").toUpperCase(),
            priceNetto: parseOptionalNumber(row.price_net),
            priceTax: parseOptionalNumber(row.price_tax),
            totalBrutto: Number.isFinite(totalBrutto) ? totalBrutto : 0,
            paidAmount: Number.isFinite(paidAmount) ? paidAmount : 0,
            ksefId: row.gov_id?.trim() || undefined,
            ksefKind: row.gov_kind?.trim() || undefined,
            ksefStatus: row.gov_status?.trim() || undefined,
            ksefLink: row.gov_link?.trim() || undefined,
            ksefVerificationLink: row.gov_verification_link?.trim() || undefined,
            fakturowniaStatus: row.status?.trim() || "issued",
            viewUrl,
          });
        }

        if (rows.length < 100) {
          reachedEnd = true;
          break;
        }
      }
      if (reachedEnd) {
        completedDirections.push(dir);
      }
    }

    let pruneOptions:
      | {
          pruneDirections: Array<"income" | "expense">;
          pruneSinceIssueDate: string;
        }
      | undefined;

    if (completedDirections.length > 0 && selectedPeriod === "last_90_days") {
      // Bufor 5 dni na różnice stref czasowych względem okna last_90_days w Fakturowni
      const cutoff = new Date();
      cutoff.setUTCDate(cutoff.getUTCDate() - 85);
      pruneOptions = {
        pruneDirections: completedDirections,
        pruneSinceIssueDate: cutoff.toISOString().slice(0, 10),
      };
    }

    // Zweryfikuj w Fakturowni dokumenty przypisane do zleceń (fakturowniaDocuments), których nie było na pobranej liście
    const allCrmDocs = await ctx.runQuery(
      internal.fakturowniaDocuments.listAllForSync,
      {}
    );
    const missingCrmDocs = allCrmDocs
      .filter((d) => !seenIds.has(d.fakturowniaId))
      .slice(0, 40);

    const confirmedDeletedFakturowniaIds: number[] = [];
    for (let i = 0; i < missingCrmDocs.length; i += 5) {
      const batch = missingCrmDocs.slice(i, i + 5);
      const checks = await Promise.all(
        batch.map(async (doc) => {
          try {
            const res = await fetch(
              `https://${subdomain}.fakturownia.pl/invoices/${doc.fakturowniaId}.json?api_token=${encodeURIComponent(apiToken)}`,
              { headers: { Accept: "application/json" } }
            );
            return res.status === 404 ? doc.fakturowniaId : null;
          } catch {
            return null;
          }
        })
      );
      for (const deletedId of checks) {
        if (deletedId !== null) {
          confirmedDeletedFakturowniaIds.push(deletedId);
        }
      }
    }

    const result = (await ctx.runMutation(
      internal.finance.upsertSyncedInvoices,
      {
        invoices: collected,
        pruneOptions,
        confirmedDeletedFakturowniaIds:
          confirmedDeletedFakturowniaIds.length > 0
            ? confirmedDeletedFakturowniaIds
            : undefined,
      }
    )) as {
      inserted: number;
      updated: number;
      deleted: number;
      deletedCrmDocuments: number;
      sharepointItemsToDelete: Array<{
        driveId: string;
        itemId: string;
        fileName?: string;
      }>;
    };

    // Usuń z SharePoint (folder Faktury) pliki PDF po dokumentach usuniętych w Fakturowni
    for (const spItem of result.sharepointItemsToDelete ?? []) {
      try {
        await deleteDriveItem({
          driveId: spItem.driveId,
          itemId: spItem.itemId,
        });
      } catch (err) {
        console.error(
          `Nie udało się usunąć z SharePoint pliku po usuniętej fakturze (${spItem.itemId}):`,
          err
        );
      }
    }

    return {
      fetched: collected.length,
      inserted: result.inserted,
      updated: result.updated,
      deleted: result.deleted,
    };
  },
});

export const markInvoicePaidInFakturownia = action({
  args: {
    financeInvoiceId: v.id("financeInvoices"),
    paidAmount: v.optional(v.number()),
  },
  handler: async (
    ctx,
    { financeInvoiceId, paidAmount }
  ): Promise<{ ok: true; paidAmount: number; syncedWithFakturownia: boolean }> => {
    await ctx.runQuery(internal.enableBankingDb.assertFinanseAccess, {
      action: "update",
    });

    const invoice = (await ctx.runQuery(internal.finance.getInvoiceForMarkPaid, {
      financeInvoiceId,
    })) as {
      _id: string;
      fakturowniaId?: number;
      totalBrutto: number;
    } | null;
    if (!invoice) {
      throw new ConvexError("Faktura nie istnieje.");
    }

    const targetPaid = paidAmount ?? invoice.totalBrutto;
    let syncedWithFakturownia = false;

    if (invoice.fakturowniaId) {
      const { apiToken, subdomain } = getFakturowniaCredentials();
      const res = await fetch(
        `https://${subdomain}.fakturownia.pl/invoices/${invoice.fakturowniaId}.json`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            api_token: apiToken,
            invoice: {
              status: "paid",
              paid: targetPaid,
            },
          }),
        }
      );

      if (!res.ok) {
        const text = await res.text();
        throw new ConvexError(
          `Nie udało się zaktualizować faktury w Fakturowni (${res.status}): ${text.slice(0, 300)}`
        );
      }
      syncedWithFakturownia = true;
    }

    await ctx.runMutation(internal.finance.markInvoicePaidLocally, {
      financeInvoiceId,
      paidAmount: targetPaid,
    });

    return { ok: true, paidAmount: targetPaid, syncedWithFakturownia };
  },
});

export const markInvoiceUnpaidInFakturownia = action({
  args: {
    financeInvoiceId: v.id("financeInvoices"),
  },
  handler: async (
    ctx,
    { financeInvoiceId }
  ): Promise<{ ok: true; syncedWithFakturownia: boolean }> => {
    await ctx.runQuery(internal.enableBankingDb.assertFinanseAccess, {
      action: "update",
    });

    const invoice = (await ctx.runQuery(internal.finance.getInvoiceForMarkPaid, {
      financeInvoiceId,
    })) as {
      _id: string;
      fakturowniaId?: number;
    } | null;
    if (!invoice) {
      throw new ConvexError("Faktura nie istnieje.");
    }

    let syncedWithFakturownia = false;
    if (invoice.fakturowniaId) {
      const { apiToken, subdomain } = getFakturowniaCredentials();
      const res = await fetch(
        `https://${subdomain}.fakturownia.pl/invoices/${invoice.fakturowniaId}.json`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            api_token: apiToken,
            invoice: {
              status: "issued",
              paid: 0,
            },
          }),
        }
      );

      if (!res.ok) {
        const text = await res.text();
        throw new ConvexError(
          `Nie udało się cofnąć opłacenia faktury w Fakturowni (${res.status}): ${text.slice(0, 300)}`
        );
      }
      syncedWithFakturownia = true;
    }

    await ctx.runMutation(internal.finance.markInvoiceUnpaidLocally, {
      financeInvoiceId,
    });

    return { ok: true, syncedWithFakturownia };
  },
});

export const updateInvoiceKsefMetadata = internalMutation({
  args: {
    financeInvoiceId: v.id("financeInvoices"),
    priceNetto: v.optional(v.number()),
    priceTax: v.optional(v.number()),
    sellDate: v.optional(v.string()),
    paymentType: v.optional(v.string()),
    description: v.optional(v.string()),
    ksefId: v.optional(v.string()),
    ksefKind: v.optional(v.string()),
    ksefStatus: v.optional(v.string()),
    ksefLink: v.optional(v.string()),
    ksefVerificationLink: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.financeInvoiceId);
    if (!existing) return;
    await ctx.db.patch(args.financeInvoiceId, {
      ...(args.priceNetto !== undefined ? { priceNetto: args.priceNetto } : {}),
      ...(args.priceTax !== undefined ? { priceTax: args.priceTax } : {}),
      ...(args.sellDate ? { sellDate: args.sellDate } : {}),
      ...(args.paymentType ? { paymentType: args.paymentType } : {}),
      ...(args.description !== undefined ? { description: args.description } : {}),
      ...(args.ksefId ? { ksefId: args.ksefId } : {}),
      ...(args.ksefKind ? { ksefKind: args.ksefKind } : {}),
      ...(args.ksefStatus ? { ksefStatus: args.ksefStatus } : {}),
      ...(args.ksefLink ? { ksefLink: args.ksefLink } : {}),
      ...(args.ksefVerificationLink
        ? { ksefVerificationLink: args.ksefVerificationLink }
        : {}),
      ...(args.ksefId || args.ksefStatus || args.ksefLink
        ? { ksefSyncedAt: Date.now() }
        : {}),
    });
  },
});

export const getFakturowniaInvoiceDetails = action({
  args: {
    financeInvoiceId: v.id("financeInvoices"),
  },
  handler: async (
    ctx,
    { financeInvoiceId }
  ): Promise<{
    description?: string;
    sellDate?: string;
    paymentType?: string;
    priceNetto?: number;
    priceTax?: number;
    totalBrutto?: number;
    ksefId?: string;
    ksefKind?: string;
    ksefStatus?: string;
    ksefLink?: string;
    ksefVerificationLink?: string;
    sellerKsefTaxpayerStatus?: string;
    positions: Array<{
      name: string;
      description?: string;
      code?: string;
      gtuCode?: string;
      quantity: number;
      unit: string;
      vatRate: string;
      priceNetto?: number;
      priceGross?: number;
      totalNetto?: number;
      totalTax?: number;
      totalGross?: number;
    }>;
  }> => {
    await ctx.runQuery(internal.enableBankingDb.assertFinanseAccess, {
      action: "read",
    });

    const invoice = (await ctx.runQuery(internal.finance.getInvoiceForMarkPaid, {
      financeInvoiceId,
    })) as {
      _id: Id<"financeInvoices">;
      fakturowniaId?: number;
    } | null;
    if (!invoice) {
      throw new ConvexError("Faktura nie istnieje.");
    }
    if (!invoice.fakturowniaId) {
      throw new ConvexError(
        "Ta faktura pochodzi bezpośrednio z KSeF (brak szczegółów z Fakturowni)."
      );
    }

    const { apiToken, subdomain } = getFakturowniaCredentials();
    const res = await fetch(
      `https://${subdomain}.fakturownia.pl/invoices/${invoice.fakturowniaId}.json?api_token=${encodeURIComponent(apiToken)}`,
      { headers: { Accept: "application/json" } }
    );
    if (!res.ok) {
      const text = await res.text();
      throw new ConvexError(
        `Nie udało się pobrać szczegółów faktury z Fakturowni (${res.status}): ${text.slice(0, 200)}`
      );
    }

    const data = (await res.json()) as FakturowniaInvoiceApiRow & {
      positions?: FakturowniaPositionApiRow[] | null;
    };

    const priceNetto = parseOptionalNumber(data.price_net);
    const priceTax = parseOptionalNumber(data.price_tax);
    const totalBrutto = parseOptionalNumber(data.price_gross);
    const sellDate = data.sell_date?.slice(0, 10) || undefined;
    const paymentType = data.payment_type?.trim() || undefined;
    const description = data.description?.trim() || undefined;
    const ksefId = data.gov_id?.trim() || undefined;
    const ksefKind = data.gov_kind?.trim() || undefined;
    const ksefStatus = data.gov_status?.trim() || undefined;
    const ksefLink = data.gov_link?.trim() || undefined;
    const ksefVerificationLink = data.gov_verification_link?.trim() || undefined;
    const sellerKsefTaxpayerStatus =
      data.seller_ksef_taxpayer_status?.trim() || undefined;

    await ctx.runMutation(internal.finance.updateInvoiceKsefMetadata, {
      financeInvoiceId,
      priceNetto,
      priceTax,
      sellDate,
      paymentType,
      description,
      ksefId,
      ksefKind,
      ksefStatus,
      ksefLink,
      ksefVerificationLink,
    });

    const positions = Array.isArray(data.positions)
      ? data.positions.map((p) => ({
          name: p.name?.trim() || "Pozycja",
          description: p.description?.trim() || undefined,
          code: p.code?.trim() || undefined,
          gtuCode: p.gtu_code?.trim() || undefined,
          quantity: parseOptionalNumber(p.quantity) ?? 1,
          unit: p.quantity_unit?.trim() || "szt.",
          vatRate:
            p.tax !== null && p.tax !== undefined && String(p.tax).trim() !== ""
              ? String(p.tax)
              : "—",
          priceNetto: parseOptionalNumber(p.price_net),
          priceGross: parseOptionalNumber(p.price_gross),
          totalNetto: parseOptionalNumber(p.total_price_net),
          totalTax: parseOptionalNumber(p.total_price_tax),
          totalGross: parseOptionalNumber(p.total_price_gross),
        }))
      : [];

    return {
      description,
      sellDate,
      paymentType,
      priceNetto,
      priceTax,
      totalBrutto,
      ksefId,
      ksefKind,
      ksefStatus,
      ksefLink,
      ksefVerificationLink,
      sellerKsefTaxpayerStatus,
      positions,
    };
  },
});

export const getKsefInvoiceXml = action({
  args: {
    financeInvoiceId: v.id("financeInvoices"),
  },
  handler: async (
    ctx,
    { financeInvoiceId }
  ): Promise<{
    fileName: string;
    contentType: string;
    xml: string;
  }> => {
    await ctx.runQuery(internal.enableBankingDb.assertFinanseAccess, {
      action: "read",
    });

    const invoice = (await ctx.runQuery(internal.finance.getInvoiceForMarkPaid, {
      financeInvoiceId,
    })) as {
      _id: Id<"financeInvoices">;
      fakturowniaId?: number;
      number: string;
      ksefId?: string;
    } | null;
    if (!invoice) {
      throw new ConvexError("Faktura nie istnieje.");
    }
    if (!invoice.fakturowniaId) {
      throw new ConvexError(
        "Ta faktura pochodzi bezpośrednio z KSeF — pobieranie XML z Fakturowni jest niedostępne."
      );
    }

    const { apiToken, subdomain } = getFakturowniaCredentials();
    const res = await fetch(
      `https://${subdomain}.fakturownia.pl/invoices/${invoice.fakturowniaId}/attachment?kind=gov&api_token=${encodeURIComponent(apiToken)}`
    );
    if (!res.ok) {
      const text = await res.text();
      throw new ConvexError(
        `Nie udało się pobrać pliku XML KSeF (${res.status}): ${text.slice(0, 200)}`
      );
    }

    const xml = await res.text();
    const contentType = res.headers.get("content-type") || "text/xml";
    const safeBase = (invoice.ksefId || invoice.number || String(invoice.fakturowniaId)).replace(
      /[/\\:*?"<>|]+/g,
      "_"
    );

    return {
      fileName: `${safeBase}.xml`,
      contentType,
      xml,
    };
  },
});

export const getFinanceDashboardData = query({
  args: {},
  handler: async (ctx) => {
    await requireFinanseAuth(ctx, "read");

    const invoices = await ctx.db
      .query("financeInvoices")
      .withIndex("by_issue_date")
      .order("desc")
      .collect();

    const verifications = await ctx.db
      .query("invoicePaymentVerifications")
      .collect();
    const verificationByInvoice = new Map(
      verifications.map((v) => [v.financeInvoiceId as string, v])
    );

    const transactions = await ctx.db
      .query("bankTransactions")
      .withIndex("by_credit_debit", (q) => q.eq("creditDebitIndicator", "CRDT"))
      .order("desc")
      .take(300);
    const txById = new Map(transactions.map((t) => [t._id as string, t]));

    const usedTxIds = new Set<string>();
    for (const v of verifications) {
      if (v.bankTransactionId) {
        usedTxIds.add(v.bankTransactionId as string);
      }
    }

    const orders = await ctx.db.query("orders").collect();
    const orderById = new Map(orders.map((o) => [o._id as string, o]));
    const orderNumberById = new Map(
      orders.map((o) => [
        o._id as string,
        o.orderNumber ?? o.customLabel ?? o.clientName ?? "Zlecenie",
      ])
    );

    // Dziedziczenie tekstu własnego (customLabel) z powiązanej wyceny, jeśli zlecenie nie ma własnego
    const missingQuoteIds = Array.from(
      new Set(
        orders
          .filter((o) => !o.customLabel && o.quoteId)
          .map((o) => o.quoteId!)
      )
    );
    const quoteCustomLabelById = new Map<string, string>();
    if (missingQuoteIds.length > 0) {
      const linkedQuotes = await Promise.all(
        missingQuoteIds.map((id) => ctx.db.get(id))
      );
      for (const q of linkedQuotes) {
        if (q?.customLabel) {
          quoteCustomLabelById.set(q._id as string, q.customLabel);
        }
      }
    }
    const orderCustomLabelById = new Map<string, string>();
    for (const o of orders) {
      const label =
        o.customLabel?.trim() ||
        (o.quoteId ? quoteCustomLabelById.get(o.quoteId as string) : undefined) ||
        "";
      if (label) {
        orderCustomLabelById.set(o._id as string, label);
      }
    }

    const crmDocs = await ctx.db.query("fakturowniaDocuments").collect();
    const crmDocByFakturowniaId = new Map(
      crmDocs.map((d) => [d.fakturowniaId, d])
    );

    const categories = await ctx.db
      .query("financeInvoiceCategories")
      .withIndex("by_name")
      .collect();
    const categoryById = new Map(
      categories.map((c) => [c._id as string, c])
    );

    const today = new Date().toISOString().slice(0, 10);
    const seenFakturowniaIds = new Set<number>();

    const syncedRows = invoices.map((inv) => {
      if (inv.fakturowniaId !== undefined) {
        seenFakturowniaIds.add(inv.fakturowniaId);
      }
      const crmDoc =
        inv.fakturowniaId !== undefined
          ? crmDocByFakturowniaId.get(inv.fakturowniaId)
          : undefined;
      const resolvedOrderId = inv.orderId ?? crmDoc?.orderId;
      const ver = verificationByInvoice.get(inv._id as string);
      const matchedTx = ver?.bankTransactionId
        ? txById.get(ver.bankTransactionId as string) ?? null
        : null;
      const verificationStatus =
        ver?.verificationStatus ??
        (inv.fakturowniaStatus === "paid" ? "verified" : "unpaid");
      const isOverdue =
        verificationStatus !== "verified" &&
        Boolean(inv.paymentTo) &&
        inv.paymentTo! < today;

      const resolvedPriceNetto =
        inv.priceNetto !== undefined
          ? inv.priceNetto
          : crmDoc?.totalNetto !== undefined
            ? crmDoc.totalNetto
            : inv.priceTax !== undefined
              ? Math.round((inv.totalBrutto - inv.priceTax) * 100) / 100
              : undefined;

      return {
        rowKey: `inv-${inv._id}`,
        _id: inv._id as string,
        financeInvoiceId: inv._id,
        fakturowniaId: inv.fakturowniaId,
        source: inv.source ?? "fakturownia",
        number: inv.number,
        kind: inv.kind,
        direction: inv.direction ?? "income",
        invoiceCategory:
          inv.invoiceCategory ??
          (inv.direction === "expense"
            ? resolvedOrderId
              ? "purchase"
              : "cost"
            : "sales"),
        buyerName: inv.buyerName,
        buyerTaxNo: inv.buyerTaxNo,
        issueDate: inv.issueDate,
        sellDate: inv.sellDate,
        paymentTo: inv.paymentTo,
        paymentType: inv.paymentType,
        description: inv.description,
        currency: inv.currency,
        priceNetto: resolvedPriceNetto,
        priceTax: inv.priceTax,
        totalBrutto: inv.totalBrutto,
        paidAmount: inv.paidAmount,
        ksefId: inv.ksefId,
        ksefKind: inv.ksefKind,
        ksefStatus: inv.ksefStatus,
        ksefLink: inv.ksefLink,
        ksefVerificationLink: inv.ksefVerificationLink,
        ksefSyncedAt: inv.ksefSyncedAt,
        fakturowniaStatus: inv.fakturowniaStatus,
        viewUrl: inv.viewUrl ?? crmDoc?.viewUrl,
        sharepointWebUrl: crmDoc?.sharepointWebUrl,
        orderId: resolvedOrderId,
        orderNumber: resolvedOrderId
          ? orderNumberById.get(resolvedOrderId as string) ?? null
          : null,
        orderCustomLabel: resolvedOrderId
          ? orderCustomLabelById.get(resolvedOrderId as string) ?? null
          : null,
        customCategoryId: inv.customCategoryId ?? null,
        customCategoryName: inv.customCategoryId
          ? categoryById.get(inv.customCategoryId as string)?.name ?? null
          : null,
        customCategoryColor: inv.customCategoryId
          ? categoryById.get(inv.customCategoryId as string)?.color ?? null
          : null,
        verificationStatus,
        matchMethod: ver?.matchMethod ?? "none",
        matchedAmount: ver?.matchedAmount ?? 0,
        verifiedAt: ver?.verifiedAt ?? null,
        isOverdue,
        matchedTransaction: matchedTx
          ? {
              _id: matchedTx._id,
              bookingDate: matchedTx.bookingDate,
              amount: matchedTx.amount,
              currency: matchedTx.currency,
              debtorName: matchedTx.debtorName ?? null,
              debtorIban: matchedTx.debtorIban ?? null,
              remittanceInformation: matchedTx.remittanceInformation,
              status: matchedTx.status,
            }
          : null,
      };
    });

    // Dołącz faktury utworzone w CRM (fakturowniaDocuments), których jeszcze nie zsynchronizowano do financeInvoices
    const unsyncedCrmRows = crmDocs
      .filter(
        (d) =>
          !seenFakturowniaIds.has(d.fakturowniaId) &&
          d.kind !== "estimate" &&
          d.kind !== "client_order"
      )
      .map((d) => {
        const linkedOrder = orderById.get(d.orderId as string);
        const issueDate = new Date(d.createdAt).toISOString().slice(0, 10);
        let paymentTo: string | undefined;
        if (d.paymentToLabel && /^\d{4}-\d{2}-\d{2}$/.test(d.paymentToLabel)) {
          paymentTo = d.paymentToLabel;
        } else if (d.paymentToLabel) {
          const daysMatch = d.paymentToLabel.match(/^(\d+)\s+dni/);
          if (daysMatch) {
            const dt = new Date(d.createdAt);
            dt.setDate(dt.getDate() + Number(daysMatch[1]));
            paymentTo = dt.toISOString().slice(0, 10);
          }
        }
        const isPaid = d.status === "paid";
        const verificationStatus = isPaid ? "verified" : "unpaid";
        const isOverdue = !isPaid && Boolean(paymentTo) && paymentTo! < today;

        return {
          rowKey: `crm-${d._id}`,
          _id: null as string | null,
          financeInvoiceId: null as Id<"financeInvoices"> | null,
          fakturowniaId: d.fakturowniaId,
          source: "fakturownia",
          number: d.number,
          kind: d.kind,
          direction: "income",
          invoiceCategory: "sales",
          buyerName: linkedOrder?.clientName ?? "Kontrahent",
          buyerTaxNo: undefined as string | undefined,
          issueDate,
          sellDate: undefined as string | undefined,
          paymentTo,
          paymentType: d.paymentType,
          description: undefined as string | undefined,
          currency: "PLN",
          priceNetto: d.totalNetto as number | undefined,
          priceTax: Math.round((d.totalBrutto - d.totalNetto) * 100) / 100 as number | undefined,
          totalBrutto: d.totalBrutto,
          paidAmount: isPaid ? d.totalBrutto : 0,
          ksefId: undefined as string | undefined,
          ksefKind: undefined as string | undefined,
          ksefStatus: undefined as string | undefined,
          ksefLink: undefined as string | undefined,
          ksefVerificationLink: undefined as string | undefined,
          ksefSyncedAt: undefined as number | undefined,
          fakturowniaStatus: d.status ?? "issued",
          viewUrl: d.viewUrl,
          sharepointWebUrl: d.sharepointWebUrl,
          orderId: d.orderId,
          orderNumber:
            orderNumberById.get(d.orderId as string) ??
            linkedOrder?.orderNumber ??
            null,
          orderCustomLabel:
            orderCustomLabelById.get(d.orderId as string) ?? null,
          customCategoryId: null as Id<"financeInvoiceCategories"> | null,
          customCategoryName: null as string | null,
          customCategoryColor: null as string | null,
          verificationStatus,
          matchMethod: "none",
          matchedAmount: 0,
          verifiedAt: null as number | null,
          isOverdue,
          matchedTransaction: null,
        };
      });

    const rows = [...syncedRows, ...unsyncedCrmRows].sort((a, b) =>
      b.issueDate.localeCompare(a.issueDate)
    );

    const unmatchedCredits = transactions.filter(
      (t) => !usedTxIds.has(t._id as string)
    );

    const orderOptions = orders
      .filter((o) => !o.archived)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((o) => ({
        _id: o._id,
        orderNumber: o.orderNumber,
        clientName: o.clientName,
        customLabel: orderCustomLabelById.get(o._id as string) ?? null,
      }));

    const round2 = (n: number) => Math.round(n * 100) / 100;
    let salesBrutto = 0;
    let salesNetto = 0;
    let salesCount = 0;
    let expenseBrutto = 0;
    let expenseNetto = 0;
    let expenseCount = 0;
    let purchaseBrutto = 0;
    let costBrutto = 0;
    let overdueBrutto = 0;
    let ksefSyncedCount = 0;
    let ksefMissingCount = 0;
    let ksefErrorCount = 0;
    let ksefProcessingCount = 0;

    for (const r of rows) {
      const isPln = r.currency === "PLN";
      if (r.direction === "expense") {
        expenseCount += 1;
        if (isPln) {
          expenseBrutto += r.totalBrutto;
          expenseNetto += r.priceNetto ?? 0;
          if (r.invoiceCategory === "purchase") purchaseBrutto += r.totalBrutto;
          else costBrutto += r.totalBrutto;
        }
      } else {
        salesCount += 1;
        if (isPln) {
          salesBrutto += r.totalBrutto;
          salesNetto += r.priceNetto ?? 0;
        }
      }
      if (r.isOverdue && isPln) {
        overdueBrutto += Math.max(0, r.totalBrutto - r.paidAmount);
      }

      const ks = r.ksefStatus?.toLowerCase();
      if (ks === "ok" || (r.ksefId && !ks)) {
        ksefSyncedCount += 1;
      } else if (ks === "processing") {
        ksefProcessingCount += 1;
      } else if (ks && ks !== "ok") {
        ksefErrorCount += 1;
      } else {
        ksefMissingCount += 1;
      }
    }

    const summary = {
      totalInvoices: rows.length,
      verifiedCount: rows.filter((r) => r.verificationStatus === "verified").length,
      suggestedCount: rows.filter(
        (r) =>
          r.verificationStatus === "suggested" ||
          r.verificationStatus === "discrepancy"
      ).length,
      unpaidCount: rows.filter((r) => r.verificationStatus === "unpaid").length,
      overdueCount: rows.filter((r) => r.isOverdue).length,
      unmatchedCreditsCount: unmatchedCredits.length,
      salesBrutto: round2(salesBrutto),
      salesNetto: round2(salesNetto),
      salesCount,
      expenseBrutto: round2(expenseBrutto),
      expenseNetto: round2(expenseNetto),
      expenseCount,
      purchaseBrutto: round2(purchaseBrutto),
      costBrutto: round2(costBrutto),
      balanceBrutto: round2(salesBrutto - expenseBrutto),
      overdueBrutto: round2(overdueBrutto),
      ksefSyncedCount,
      ksefMissingCount,
      ksefErrorCount,
      ksefProcessingCount,
    };

    const orderSettlementByOrderId = computeOrderNetSettlementMap(
      orders.map((o) => ({
        _id: o._id as string,
        valueNetto: o.valueNetto,
        vatRate: o.vatRate,
      })),
      crmDocs.map((d) => ({
        orderId: d.orderId as string,
        kind: d.kind,
        number: d.number,
        totalNetto: d.totalNetto,
        createdAt: d.createdAt,
      })),
      rows.map((r) => ({
        orderId: r.orderId ? (r.orderId as string) : null,
        direction: r.direction,
        currency: r.currency,
        priceNetto: r.priceNetto,
        totalBrutto: r.totalBrutto,
        paidAmount: r.paidAmount,
        verificationStatus: r.verificationStatus,
        fakturowniaStatus: r.fakturowniaStatus,
      }))
    );

    return {
      rows,
      unmatchedCredits,
      orderOptions,
      categories,
      summary,
      orderSettlementByOrderId,
    };
  },
});

export const createInvoiceCategory = mutation({
  args: {
    name: v.string(),
    color: v.optional(v.string()),
  },
  handler: async (ctx, { name, color }) => {
    await requireFinanseAuth(ctx, "update");
    const clean = name.trim();
    if (!clean) {
      throw new Error("Nazwa kategorii nie może być pusta.");
    }
    const existingAll = await ctx.db
      .query("financeInvoiceCategories")
      .collect();
    const match = existingAll.find(
      (c) => c.name.trim().toLowerCase() === clean.toLowerCase()
    );
    if (match) {
      return match;
    }
    const id = await ctx.db.insert("financeInvoiceCategories", {
      name: clean,
      color: color?.trim() || undefined,
      createdAt: Date.now(),
    });
    return await ctx.db.get(id);
  },
});

export const linkInvoiceToOrder = mutation({
  args: {
    financeInvoiceId: v.id("financeInvoices"),
    orderId: v.union(v.id("orders"), v.null()),
    customCategoryId: v.optional(
      v.union(v.id("financeInvoiceCategories"), v.null())
    ),
  },
  handler: async (ctx, { financeInvoiceId, orderId, customCategoryId }) => {
    await requireFinanseAuth(ctx, "update");
    const inv = await ctx.db.get(financeInvoiceId);
    if (!inv) throw new Error("Faktura nie istnieje.");

    if (orderId) {
      const order = await ctx.db.get(orderId);
      if (!order) throw new Error("Zlecenie nie istnieje.");
    }
    if (customCategoryId) {
      const cat = await ctx.db.get(customCategoryId);
      if (!cat) throw new Error("Wybrana kategoria nie istnieje.");
    }

    const patch: {
      orderId: Id<"orders"> | undefined;
      invoiceCategory?: string;
      customCategoryId?: Id<"financeInvoiceCategories"> | undefined;
    } = {
      orderId: orderId ?? undefined,
    };
    if (orderId && inv.direction === "expense") {
      patch.invoiceCategory = "purchase";
    }
    if (customCategoryId !== undefined) {
      patch.customCategoryId = customCategoryId ?? undefined;
    }

    await ctx.db.patch(financeInvoiceId, patch);
    return { ok: true };
  },
});

export const updateInvoiceCategory = mutation({
  args: {
    financeInvoiceId: v.id("financeInvoices"),
    invoiceCategory: v.union(v.literal("purchase"), v.literal("cost")),
  },
  handler: async (ctx, { financeInvoiceId, invoiceCategory }) => {
    await requireFinanseAuth(ctx, "update");
    const inv = await ctx.db.get(financeInvoiceId);
    if (!inv) throw new Error("Faktura nie istnieje.");
    if (inv.direction !== "expense") {
      throw new Error("Kategorie Zakupowa/Kosztowa dotyczą wyłącznie faktur wydatkowych.");
    }

    await ctx.db.patch(financeInvoiceId, {
      invoiceCategory,
    });
    return { ok: true };
  },
});

export const verifyFinansePin = mutation({
  args: {
    pin: v.string(),
  },
  handler: async (ctx, { pin }) => {
    await requireFinanseAuth(ctx, "read");
    const expected = process.env.FINANSE_PIN?.trim() || "1919";
    if (pin.trim() === expected) {
      return { ok: true as const };
    }
    return { ok: false as const, error: "Nieprawidłowy kod PIN." };
  },
});
