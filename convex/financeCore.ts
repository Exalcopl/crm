import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { matchInvoicesWithTransactions } from "./financeMatching";

export function normalizeTaxNoDigits(raw?: string | null): string {
  if (!raw) return "";
  return raw.replace(/\D/g, "");
}

export function normalizeCompanyName(raw?: string | null): string {
  if (!raw) return "";
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Rozpoznaje faktycznego dostawcę ("od kogo jest faktura") dla faktur kosztowych z Fakturowni.
 * W API Fakturowni (income=no) zdarza się, że nasza firma (np. dział/department) jest w polu
 * seller_*, a faktyczny wystawca/dostawca w buyer_* (albo odwrotnie — dostawca w seller_*, nasza firma w buyer_*).
 */
export function resolveFakturowniaExpenseCounterparty(
  row: {
    seller_name?: string | null;
    seller_tax_no?: string | null;
    buyer_name?: string | null;
    buyer_tax_no?: string | null;
  },
  ownTaxNos: ReadonlySet<string>,
  ownNames: ReadonlySet<string>
): { name: string; taxNo?: string } {
  const sellerName = row.seller_name?.trim() || "";
  const sellerTax = row.seller_tax_no?.trim() || undefined;
  const buyerName = row.buyer_name?.trim() || "";
  const buyerTax = row.buyer_tax_no?.trim() || undefined;

  const sellerTaxDigits = normalizeTaxNoDigits(sellerTax);
  const buyerTaxDigits = normalizeTaxNoDigits(buyerTax);
  const sellerNameNorm = normalizeCompanyName(sellerName);
  const buyerNameNorm = normalizeCompanyName(buyerName);

  const sellerIsOwn =
    (sellerTaxDigits.length >= 8 && ownTaxNos.has(sellerTaxDigits)) ||
    (sellerNameNorm.length > 0 && ownNames.has(sellerNameNorm));
  const buyerIsOwn =
    (buyerTaxDigits.length >= 8 && ownTaxNos.has(buyerTaxDigits)) ||
    (buyerNameNorm.length > 0 && ownNames.has(buyerNameNorm));

  if (sellerIsOwn && !buyerIsOwn && (buyerName || buyerTax)) {
    return {
      name: buyerName || (buyerTax ? `Dostawca NIP ${buyerTax}` : "Nieznany dostawca"),
      taxNo: buyerTax,
    };
  }

  if (!sellerIsOwn && (sellerName || sellerTax)) {
    return {
      name: sellerName || (sellerTax ? `Dostawca NIP ${sellerTax}` : "Nieznany dostawca"),
      taxNo: sellerTax,
    };
  }

  return {
    name: buyerName || sellerName || "Nieznany dostawca",
    taxNo: buyerTax || sellerTax,
  };
}

export async function saveConnectionCore(
  ctx: MutationCtx,
  args: {
    sessionId: string;
    aspspName: string;
    aspspCountry: string;
    validUntil: string;
    accounts: Array<{
      uid: string;
      iban?: string;
      currency?: string;
      name?: string;
    }>;
    createdBy?: Id<"users">;
  }
) {
  const existing = await ctx.db
    .query("enableBankingConnections")
    .withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
    .first();
  if (existing) {
    await ctx.db.patch(existing._id, {
      status: "active",
      validUntil: args.validUntil,
      accounts: args.accounts,
    });
    return existing._id;
  }

  return await ctx.db.insert("enableBankingConnections", {
    sessionId: args.sessionId,
    aspspName: args.aspspName,
    aspspCountry: args.aspspCountry,
    validUntil: args.validUntil,
    status: "active",
    accounts: args.accounts,
    createdBy: args.createdBy,
    createdAt: Date.now(),
  });
}

export async function upsertTransactionsCore(
  ctx: MutationCtx,
  args: {
    connectionId: Id<"enableBankingConnections">;
    transactions: Array<{
      accountUid: string;
      externalId: string;
      bookingDate: string;
      valueDate?: string;
      amount: number;
      currency: string;
      creditDebitIndicator: string;
      status: string;
      debtorName?: string;
      debtorIban?: string;
      remittanceInformation: string;
    }>;
  }
) {
  let inserted = 0;
  let updated = 0;

  for (const tx of args.transactions) {
    const existing = await ctx.db
      .query("bankTransactions")
      .withIndex("by_external_id", (q) => q.eq("externalId", tx.externalId))
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        status: tx.status,
        bookingDate: tx.bookingDate,
        valueDate: tx.valueDate,
        amount: tx.amount,
        debtorName: tx.debtorName,
        debtorIban: tx.debtorIban,
        remittanceInformation: tx.remittanceInformation,
      });
      updated++;
    } else {
      await ctx.db.insert("bankTransactions", {
        connectionId: args.connectionId,
        accountUid: tx.accountUid,
        externalId: tx.externalId,
        bookingDate: tx.bookingDate,
        valueDate: tx.valueDate,
        amount: tx.amount,
        currency: tx.currency,
        creditDebitIndicator: tx.creditDebitIndicator,
        status: tx.status,
        debtorName: tx.debtorName,
        debtorIban: tx.debtorIban,
        remittanceInformation: tx.remittanceInformation,
        createdAt: Date.now(),
      });
      inserted++;
    }
  }

  await ctx.db.patch(args.connectionId, {
    lastSyncedAt: Date.now(),
  });

  return { inserted, updated };
}

export async function upsertFinanceInvoicesCore(
  ctx: MutationCtx,
  invoices: Array<{
    fakturowniaId: number;
    number: string;
    kind: string;
    direction?: string;
    invoiceCategory?: string;
    fakturowniaCategoryId?: number;
    buyerName: string;
    buyerTaxNo?: string;
    issueDate: string;
    paymentTo?: string;
    currency: string;
    totalBrutto: number;
    paidAmount: number;
    priceNetto?: number;
    priceTax?: number;
    sellDate?: string;
    paymentType?: string;
    description?: string;
    ksefId?: string;
    ksefKind?: string;
    ksefStatus?: string;
    ksefLink?: string;
    ksefVerificationLink?: string;
    ksefSyncedAt?: number;
    fakturowniaStatus: string;
    viewUrl?: string;
  }>
) {
  const crmDocs = await ctx.db.query("fakturowniaDocuments").collect();
  const crmDocByFakturowniaId = new Map(
    crmDocs.map((d) => [d.fakturowniaId, d])
  );

  let inserted = 0;
  let updated = 0;
  const now = Date.now();

  for (const inv of invoices) {
    const linkedDoc = crmDocByFakturowniaId.get(inv.fakturowniaId);
    const existing = await ctx.db
      .query("financeInvoices")
      .withIndex("by_fakturownia_id", (q) =>
        q.eq("fakturowniaId", inv.fakturowniaId)
      )
      .first();

    const direction = inv.direction ?? existing?.direction ?? "income";
    const resolvedOrderId = existing?.orderId ?? linkedDoc?.orderId;
    let resolvedCategory: string;
    if (direction === "expense") {
      if (
        existing?.invoiceCategory === "purchase" ||
        existing?.invoiceCategory === "cost"
      ) {
        resolvedCategory = existing.invoiceCategory;
      } else if (resolvedOrderId) {
        resolvedCategory = "purchase";
      } else {
        resolvedCategory = inv.invoiceCategory ?? "cost";
      }
    } else {
      resolvedCategory = "sales";
    }

    const payload = {
      fakturowniaId: inv.fakturowniaId,
      source: existing?.source ?? "fakturownia",
      number: inv.number,
      kind: inv.kind,
      direction,
      invoiceCategory: resolvedCategory,
      fakturowniaCategoryId:
        inv.fakturowniaCategoryId ?? existing?.fakturowniaCategoryId,
      orderId: resolvedOrderId,
      fakturowniaDocumentId: linkedDoc?._id ?? existing?.fakturowniaDocumentId,
      buyerName: inv.buyerName,
      buyerTaxNo: inv.buyerTaxNo,
      issueDate: inv.issueDate,
      paymentTo: inv.paymentTo,
      currency: inv.currency,
      totalBrutto: inv.totalBrutto,
      paidAmount: inv.paidAmount,
      priceNetto: inv.priceNetto ?? existing?.priceNetto,
      priceTax: inv.priceTax ?? existing?.priceTax,
      sellDate: inv.sellDate ?? existing?.sellDate,
      paymentType: inv.paymentType ?? existing?.paymentType,
      description: inv.description ?? existing?.description,
      ksefId: inv.ksefId ?? existing?.ksefId,
      ksefKind: inv.ksefKind ?? existing?.ksefKind,
      ksefStatus: inv.ksefStatus ?? existing?.ksefStatus,
      ksefLink: inv.ksefLink ?? existing?.ksefLink,
      ksefVerificationLink:
        inv.ksefVerificationLink ?? existing?.ksefVerificationLink,
      ksefSyncedAt:
        inv.ksefId || inv.ksefStatus || inv.ksefLink
          ? inv.ksefSyncedAt ?? now
          : existing?.ksefSyncedAt,
      fakturowniaStatus: inv.fakturowniaStatus,
      viewUrl: inv.viewUrl ?? linkedDoc?.viewUrl,
      syncedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, payload);
      updated++;
    } else {
      await ctx.db.insert("financeInvoices", payload);
      inserted++;
    }
  }

  return { inserted, updated };
}

export async function pruneDeletedFakturowniaInvoicesCore(
  ctx: MutationCtx,
  args: {
    seenFakturowniaIds: number[];
    pruneDirections: Array<"income" | "expense">;
    pruneSinceIssueDate: string;
    confirmedDeletedFakturowniaIds?: number[];
  }
): Promise<{
  deleted: number;
  deletedCrmDocuments: number;
  sharepointItemsToDelete: Array<{
    driveId: string;
    itemId: string;
    fileName?: string;
  }>;
}> {
  const confirmedDeletedSet = new Set(args.confirmedDeletedFakturowniaIds ?? []);
  const hasDateWindow =
    args.pruneDirections.length > 0 && Boolean(args.pruneSinceIssueDate);

  if (!hasDateWindow && confirmedDeletedSet.size === 0) {
    return { deleted: 0, deletedCrmDocuments: 0, sharepointItemsToDelete: [] };
  }

  const seenSet = new Set(args.seenFakturowniaIds);
  const directionSet = new Set(args.pruneDirections);
  const deletedFinanceInvoiceIds = new Set<string>();
  const deletedFakturowniaIds = new Set<number>();
  const deletedDocIdsFromFinance = new Set<string>();

  async function deleteFinanceInvoiceWithVerifications(inv: {
    _id: Id<"financeInvoices">;
    fakturowniaId?: number;
    fakturowniaDocumentId?: Id<"fakturowniaDocuments">;
  }) {
    if (deletedFinanceInvoiceIds.has(inv._id as string)) return;
    deletedFinanceInvoiceIds.add(inv._id as string);

    const verifications = await ctx.db
      .query("invoicePaymentVerifications")
      .withIndex("by_invoice", (q) => q.eq("financeInvoiceId", inv._id))
      .collect();
    for (const ver of verifications) {
      await ctx.db.delete(ver._id);
    }
    await ctx.db.delete(inv._id);
    if (inv.fakturowniaId !== undefined) {
      deletedFakturowniaIds.add(inv.fakturowniaId);
    }
    if (inv.fakturowniaDocumentId) {
      deletedDocIdsFromFinance.add(inv.fakturowniaDocumentId as string);
    }
  }

  if (hasDateWindow) {
    const candidates = await ctx.db
      .query("financeInvoices")
      .withIndex("by_issue_date", (q) =>
        q.gte("issueDate", args.pruneSinceIssueDate)
      )
      .collect();

    for (const inv of candidates) {
      if (inv.fakturowniaId === undefined) continue;
      if (inv.source === "ksef") continue;
      const invDirection = inv.direction === "expense" ? "expense" : "income";
      const isConfirmedDeleted = confirmedDeletedSet.has(inv.fakturowniaId);
      const isMissingInWindow =
        directionSet.has(invDirection) && !seenSet.has(inv.fakturowniaId);

      if (!isConfirmedDeleted && !isMissingInWindow) continue;

      await deleteFinanceInvoiceWithVerifications(inv);
    }
  }

  // Usuń również faktury z potwierdzonym 404 z Fakturowni spoza okna daty wystawienia
  for (const fkId of confirmedDeletedSet) {
    const matched = await ctx.db
      .query("financeInvoices")
      .withIndex("by_fakturownia_id", (q) => q.eq("fakturowniaId", fkId))
      .collect();
    for (const inv of matched) {
      if (inv.source === "ksef") continue;
      await deleteFinanceInvoiceWithVerifications(inv);
    }
  }

  // Usuń powiązane dokumenty ze zleceń (fakturowniaDocuments), które zostały usunięte w Fakturowni
  const allCrmDocs = await ctx.db.query("fakturowniaDocuments").collect();
  const cutoffMs = args.pruneSinceIssueDate
    ? Date.parse(`${args.pruneSinceIssueDate}T00:00:00.000Z`)
    : Number.POSITIVE_INFINITY;

  const orderDriveIdCache = new Map<string, string | null>();
  const sharepointItemsToDelete: Array<{
    driveId: string;
    itemId: string;
    fileName?: string;
  }> = [];
  let deletedCrmDocuments = 0;

  for (const doc of allCrmDocs) {
    const isConfirmedDeleted = confirmedDeletedSet.has(doc.fakturowniaId);
    const wasPrunedFromFinance =
      deletedDocIdsFromFinance.has(doc._id as string) ||
      deletedFakturowniaIds.has(doc.fakturowniaId);
    const isMissingInvoiceInWindow =
      hasDateWindow &&
      directionSet.has("income") &&
      doc.kind !== "estimate" &&
      doc.kind !== "client_order" &&
      Number.isFinite(cutoffMs) &&
      doc.createdAt >= cutoffMs &&
      !seenSet.has(doc.fakturowniaId);

    if (!isConfirmedDeleted && !wasPrunedFromFinance && !isMissingInvoiceInWindow) {
      continue;
    }

    if (doc.sharepointItemId) {
      const orderKey = doc.orderId as string;
      let driveId = orderDriveIdCache.get(orderKey);
      if (driveId === undefined) {
        const order = await ctx.db.get(doc.orderId);
        driveId = order?.sharepoint?.driveId ?? null;
        orderDriveIdCache.set(orderKey, driveId);
      }
      if (driveId) {
        sharepointItemsToDelete.push({
          driveId,
          itemId: doc.sharepointItemId,
          fileName: doc.sharepointFileName,
        });
      }
    }

    await ctx.db.delete(doc._id);
    deletedCrmDocuments += 1;
    deletedFakturowniaIds.add(doc.fakturowniaId);
  }

  return {
    deleted: deletedFakturowniaIds.size,
    deletedCrmDocuments,
    sharepointItemsToDelete,
  };
}

export interface KsefInvoiceUpsertInput {
  ksefId: string;
  number: string;
  kind: string;
  direction: "income" | "expense";
  invoiceCategory: "sales" | "purchase" | "cost";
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
  ksefLink?: string;
  ksefVerificationLink?: string;
}

export async function upsertKsefInvoicesCore(
  ctx: MutationCtx,
  invoices: KsefInvoiceUpsertInput[]
) {
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const now = Date.now();

  for (const inv of invoices) {
    const cleanKsefId = inv.ksefId.trim();
    if (!cleanKsefId) {
      skipped++;
      continue;
    }

    const existing = await ctx.db
      .query("financeInvoices")
      .withIndex("by_ksef_id", (q) => q.eq("ksefId", cleanKsefId))
      .first();

    if (existing) {
      // Jeśli faktura już istnieje (np. z Fakturowni), uzupełniamy tylko brakujące metadane KSeF i kwoty
      await ctx.db.patch(existing._id, {
        ksefId: cleanKsefId,
        ksefKind: existing.ksefKind ?? "ksef",
        ksefStatus: "ok",
        ksefLink: inv.ksefLink ?? existing.ksefLink,
        ksefVerificationLink:
          inv.ksefVerificationLink ?? existing.ksefVerificationLink,
        ksefSyncedAt: now,
        priceNetto: existing.priceNetto ?? inv.priceNetto,
        priceTax: existing.priceTax ?? inv.priceTax,
        sellDate: existing.sellDate ?? inv.sellDate,
        paymentTo: existing.paymentTo ?? inv.paymentTo,
        buyerTaxNo: existing.buyerTaxNo ?? inv.buyerTaxNo,
        syncedAt: now,
      });
      updated++;
    } else {
      await ctx.db.insert("financeInvoices", {
        fakturowniaId: undefined,
        source: "ksef",
        number: inv.number || cleanKsefId,
        kind: inv.kind || "vat",
        direction: inv.direction,
        invoiceCategory: inv.invoiceCategory,
        buyerName: inv.buyerName || "Nieznany kontrahent",
        buyerTaxNo: inv.buyerTaxNo,
        issueDate: inv.issueDate,
        sellDate: inv.sellDate,
        paymentTo: inv.paymentTo,
        paymentType: inv.paymentType,
        description: inv.description,
        currency: (inv.currency || "PLN").toUpperCase(),
        priceNetto: inv.priceNetto,
        priceTax: inv.priceTax,
        totalBrutto: inv.totalBrutto,
        paidAmount: 0,
        ksefId: cleanKsefId,
        ksefKind: "ksef",
        ksefStatus: "ok",
        ksefLink: inv.ksefLink,
        ksefVerificationLink: inv.ksefVerificationLink,
        ksefSyncedAt: now,
        fakturowniaStatus: "issued",
        syncedAt: now,
      });
      inserted++;
    }
  }

  return { inserted, updated, skipped };
}

export async function runPaymentVerificationCore(ctx: MutationCtx) {
  const invoices = await ctx.db.query("financeInvoices").collect();
  const transactions = await ctx.db
    .query("bankTransactions")
    .withIndex("by_credit_debit", (q) => q.eq("creditDebitIndicator", "CRDT"))
    .collect();

  const existingVerifications = await ctx.db
    .query("invoicePaymentVerifications")
    .collect();
  const verificationByInvoice = new Map(
    existingVerifications.map((v) => [v.financeInvoiceId as string, v])
  );

  const manualVerifiedInvoiceIds = new Set<string>();
  const manuallyUsedTxIds = new Set<string>();
  for (const ver of existingVerifications) {
    if (ver.matchMethod === "manual" && ver.verificationStatus === "verified") {
      manualVerifiedInvoiceIds.add(ver.financeInvoiceId as string);
      if (ver.bankTransactionId) {
        manuallyUsedTxIds.add(ver.bankTransactionId as string);
      }
    }
  }

  const invoicesToMatch = invoices
    .filter(
      (i) =>
        i.direction !== "expense" &&
        !manualVerifiedInvoiceIds.has(i._id as string)
    )
    .map((i) => ({
      id: i._id as string,
      number: i.number,
      buyerName: i.buyerName,
      totalBrutto: i.totalBrutto,
      paidAmount: i.paidAmount,
      currency: i.currency,
      fakturowniaStatus: i.fakturowniaStatus,
    }));

  const availableTransactions = transactions
    .filter((t) => !manuallyUsedTxIds.has(t._id as string))
    .map((t) => ({
      id: t._id as string,
      amount: t.amount,
      currency: t.currency,
      creditDebitIndicator: t.creditDebitIndicator,
      status: t.status,
      debtorName: t.debtorName,
      remittanceInformation: t.remittanceInformation,
      bookingDate: t.bookingDate,
    }));

  const matches = matchInvoicesWithTransactions(
    invoicesToMatch,
    availableTransactions
  );

  const now = Date.now();
  for (const m of matches) {
    const invoiceId = m.financeInvoiceId as Id<"financeInvoices">;
    const txId = m.bankTransactionId
      ? (m.bankTransactionId as Id<"bankTransactions">)
      : undefined;
    const existing = verificationByInvoice.get(m.financeInvoiceId);

    const payload = {
      financeInvoiceId: invoiceId,
      bankTransactionId: txId,
      verificationStatus: m.verificationStatus,
      matchMethod: m.matchMethod,
      matchedAmount: m.matchedAmount,
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, payload);
    } else {
      await ctx.db.insert("invoicePaymentVerifications", payload);
    }
  }

  return {
    processed: matches.length,
    verified: matches.filter((m) => m.verificationStatus === "verified").length,
    suggested: matches.filter((m) => m.verificationStatus === "suggested").length,
    discrepancy: matches.filter((m) => m.verificationStatus === "discrepancy")
      .length,
    unpaid: matches.filter((m) => m.verificationStatus === "unpaid").length,
  };
}

export async function markInvoicePaidLocallyCore(
  ctx: MutationCtx,
  args: {
    financeInvoiceId: Id<"financeInvoices">;
    paidAmount: number;
  }
) {
  const inv = await ctx.db.get(args.financeInvoiceId);
  if (!inv) return;

  const now = Date.now();
  await ctx.db.patch(args.financeInvoiceId, {
    fakturowniaStatus: "paid",
    paidAmount: args.paidAmount,
    syncedAt: now,
  });

  if (inv.fakturowniaDocumentId) {
    await ctx.db.patch(inv.fakturowniaDocumentId, {
      status: "paid",
    });
  }

  const existingVer = await ctx.db
    .query("invoicePaymentVerifications")
    .withIndex("by_invoice", (q) =>
      q.eq("financeInvoiceId", args.financeInvoiceId)
    )
    .first();

  const verPayload = {
    financeInvoiceId: args.financeInvoiceId,
    verificationStatus: "verified",
    matchMethod: inv.fakturowniaId ? "fakturownia_only" : "manual",
    matchedAmount: args.paidAmount,
    verifiedAt: now,
    updatedAt: now,
  };

  if (existingVer) {
    await ctx.db.patch(existingVer._id, verPayload);
  } else {
    await ctx.db.insert("invoicePaymentVerifications", verPayload);
  }
}

export async function markInvoiceUnpaidLocallyCore(
  ctx: MutationCtx,
  args: {
    financeInvoiceId: Id<"financeInvoices">;
  }
) {
  const inv = await ctx.db.get(args.financeInvoiceId);
  if (!inv) return;

  const now = Date.now();
  await ctx.db.patch(args.financeInvoiceId, {
    fakturowniaStatus: "issued",
    paidAmount: 0,
    syncedAt: now,
  });

  if (inv.fakturowniaDocumentId) {
    await ctx.db.patch(inv.fakturowniaDocumentId, {
      status: "issued",
    });
  }

  const existingVer = await ctx.db
    .query("invoicePaymentVerifications")
    .withIndex("by_invoice", (q) =>
      q.eq("financeInvoiceId", args.financeInvoiceId)
    )
    .first();

  if (existingVer) {
    await ctx.db.patch(existingVer._id, {
      bankTransactionId: undefined,
      verificationStatus: "unpaid",
      matchMethod: "none",
      matchedAmount: 0,
      verifiedBy: undefined,
      verifiedAt: undefined,
      updatedAt: now,
    });
  }
}
