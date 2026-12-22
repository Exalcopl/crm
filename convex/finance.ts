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
import { requireFinanseAuth } from "./enableBankingDb";
import {
  runPaymentVerificationCore,
  upsertFinanceInvoicesCore,
} from "./financeCore";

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
  payment_to?: string | null;
  currency?: string | null;
  price_gross?: string | number | null;
  paid?: string | number | null;
  status?: string | null;
  view_url?: string | null;
  token?: string | null;
};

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
        paymentTo: v.optional(v.string()),
        currency: v.string(),
        totalBrutto: v.number(),
        paidAmount: v.number(),
        fakturowniaStatus: v.string(),
        viewUrl: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, { invoices }) => {
    const stats = await upsertFinanceInvoicesCore(ctx, invoices);
    const verification = await runPaymentVerificationCore(ctx);
    return { ...stats, verification };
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
    const inv = await ctx.db.get(financeInvoiceId);
    if (!inv) return;
    await ctx.db.patch(financeInvoiceId, {
      fakturowniaStatus: "paid",
      paidAmount,
      syncedAt: Date.now(),
    });
    if (inv.fakturowniaDocumentId) {
      await ctx.db.patch(inv.fakturowniaDocumentId, {
        status: "paid",
      });
    }
  },
});

export const syncFakturowniaInvoices = action({
  args: {
    period: v.optional(v.string()),
  },
  handler: async (
    ctx,
    { period }
  ): Promise<{ fetched: number; inserted: number; updated: number }> => {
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
      paymentTo?: string;
      currency: string;
      totalBrutto: number;
      paidAmount: number;
      fakturowniaStatus: string;
      viewUrl?: string;
    }> = [];
    const seenIds = new Set<number>();

    for (const incomeParam of ["yes", "no"] as const) {
      for (let page = 1; page <= 3; page++) {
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
        if (!Array.isArray(rows) || rows.length === 0) break;

        for (const row of rows) {
          if (seenIds.has(row.id)) continue;
          seenIds.add(row.id);

          const kind = (row.kind ?? "vat").toLowerCase();
          // Pomijamy zamówienia / proformy (estimate) — weryfikujemy wystawione faktury
          if (kind === "estimate") continue;

          const isExpense = incomeParam === "no" || row.income === false;
          const direction = isExpense ? "expense" : "income";
          const invoiceCategory = isExpense ? "cost" : "sales";
          const counterpartyName = isExpense
            ? row.seller_name?.trim() || row.buyer_name?.trim() || "Nieznany dostawca"
            : row.buyer_name?.trim() || "Nieznany kontrahent";
          const counterpartyTaxNo = isExpense
            ? row.seller_tax_no?.trim() || row.buyer_tax_no?.trim() || undefined
            : row.buyer_tax_no?.trim() || undefined;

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
            paymentTo: row.payment_to?.slice(0, 10) || undefined,
            currency: (row.currency ?? "PLN").toUpperCase(),
            totalBrutto: Number.isFinite(totalBrutto) ? totalBrutto : 0,
            paidAmount: Number.isFinite(paidAmount) ? paidAmount : 0,
            fakturowniaStatus: row.status?.trim() || "issued",
            viewUrl,
          });
        }

        if (rows.length < 100) break;
      }
    }

    const result = (await ctx.runMutation(
      internal.finance.upsertSyncedInvoices,
      { invoices: collected }
    )) as { inserted: number; updated: number };

    return {
      fetched: collected.length,
      ...result,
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
  ): Promise<{ ok: true; paidAmount: number }> => {
    await ctx.runQuery(internal.enableBankingDb.assertFinanseAccess, {
      action: "update",
    });

    const invoice = (await ctx.runQuery(internal.finance.getInvoiceForMarkPaid, {
      financeInvoiceId,
    })) as {
      _id: string;
      fakturowniaId: number;
      totalBrutto: number;
    } | null;
    if (!invoice) {
      throw new ConvexError("Faktura nie istnieje.");
    }

    const { apiToken, subdomain } = getFakturowniaCredentials();
    const targetPaid = paidAmount ?? invoice.totalBrutto;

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

    await ctx.runMutation(internal.finance.markInvoicePaidLocally, {
      financeInvoiceId,
      paidAmount: targetPaid,
    });

    return { ok: true, paidAmount: targetPaid };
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

    const crmDocs = await ctx.db.query("fakturowniaDocuments").collect();
    const crmDocByFakturowniaId = new Map(
      crmDocs.map((d) => [d.fakturowniaId, d])
    );

    const today = new Date().toISOString().slice(0, 10);
    const seenFakturowniaIds = new Set<number>();

    const syncedRows = invoices.map((inv) => {
      seenFakturowniaIds.add(inv.fakturowniaId);
      const crmDoc = crmDocByFakturowniaId.get(inv.fakturowniaId);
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

      return {
        rowKey: `inv-${inv._id}`,
        _id: inv._id as string,
        financeInvoiceId: inv._id,
        fakturowniaId: inv.fakturowniaId,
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
        paymentTo: inv.paymentTo,
        currency: inv.currency,
        totalBrutto: inv.totalBrutto,
        paidAmount: inv.paidAmount,
        fakturowniaStatus: inv.fakturowniaStatus,
        viewUrl: inv.viewUrl ?? crmDoc?.viewUrl,
        sharepointWebUrl: crmDoc?.sharepointWebUrl,
        orderId: resolvedOrderId,
        orderNumber: resolvedOrderId
          ? orderNumberById.get(resolvedOrderId as string) ?? null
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
          number: d.number,
          kind: d.kind,
          direction: "income",
          invoiceCategory: "sales",
          buyerName: linkedOrder?.clientName ?? "Kontrahent",
          buyerTaxNo: undefined as string | undefined,
          issueDate,
          paymentTo,
          currency: "PLN",
          totalBrutto: d.totalBrutto,
          paidAmount: isPaid ? d.totalBrutto : 0,
          fakturowniaStatus: d.status ?? "issued",
          viewUrl: d.viewUrl,
          sharepointWebUrl: d.sharepointWebUrl,
          orderId: d.orderId,
          orderNumber:
            orderNumberById.get(d.orderId as string) ??
            linkedOrder?.orderNumber ??
            null,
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
      }));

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
    };

    return {
      rows,
      unmatchedCredits,
      orderOptions,
      summary,
    };
  },
});

export const linkInvoiceToOrder = mutation({
  args: {
    financeInvoiceId: v.id("financeInvoices"),
    orderId: v.union(v.id("orders"), v.null()),
  },
  handler: async (ctx, { financeInvoiceId, orderId }) => {
    await requireFinanseAuth(ctx, "update");
    const inv = await ctx.db.get(financeInvoiceId);
    if (!inv) throw new Error("Faktura nie istnieje.");

    if (orderId) {
      const order = await ctx.db.get(orderId);
      if (!order) throw new Error("Zlecenie nie istnieje.");
    }

    const patch: {
      orderId: Id<"orders"> | undefined;
      invoiceCategory?: string;
    } = {
      orderId: orderId ?? undefined,
    };
    if (orderId && inv.direction === "expense") {
      patch.invoiceCategory = "purchase";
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
