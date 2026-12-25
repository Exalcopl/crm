import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  listFakturowniaDocumentsByOrderCore,
  recordCreatedFakturowniaDocumentCore,
  removeFakturowniaDocumentCore,
} from "./fakturowniaDocuments";
import { pruneDeletedFakturowniaInvoicesCore } from "./financeCore";

/**
 * Automatyczny test weryfikacyjny dla zapisu i odczytu dokumentów Fakturowni powiązanych ze zleceniem.
 * Uruchomienie:
 *   npx convex run testing_fakturownia_documents:runFakturowniaDocumentsTest
 */
export const runFakturowniaDocumentsTest = internalMutation({
  args: {},
  handler: async (ctx) => {
    const uniqueSuffix = Date.now();
    const now = Date.now();

    let orderId: Awaited<ReturnType<typeof ctx.db.insert<"orders">>> | null = null;
    let docId1: Awaited<ReturnType<typeof recordCreatedFakturowniaDocumentCore>> | null = null;
    let docId2: Awaited<ReturnType<typeof recordCreatedFakturowniaDocumentCore>> | null = null;

    try {
      orderId = await ctx.db.insert("orders", {
        orderNumber: `TEST_ZL_${uniqueSuffix}`,
        status: "nowe",
        valueNetto: 1111,
        valueVat: 255.53,
        valueBrutto: 1366.53,
        vatRate: 23,
        items: [],
        clientName: `TEST_Klient_${uniqueSuffix}`,
        createdAt: now,
      });

      docId1 = await recordCreatedFakturowniaDocumentCore(ctx, {
        orderId,
        fakturowniaId: 990001,
        number: `ZAM 1/12/2026 (${uniqueSuffix})`,
        kind: "client_order",
        viewUrl: "https://example.fakturownia.pl/invoices/990001",
        vatRate: "23",
        totalNetto: 1111,
        totalBrutto: 1366.53,
        positions: [
          {
            name: "Konstrukcja aluminiowa",
            vatRate: "23",
            unit: "kpl.",
            quantity: 1,
            priceNetto: 1111,
            totalBrutto: 1366.53,
          },
        ],
        status: "issued",
      });

      docId2 = await recordCreatedFakturowniaDocumentCore(ctx, {
        orderId,
        fakturowniaId: 990002,
        number: `ZAL 1/12/2026 (${uniqueSuffix})`,
        kind: "advance",
        parentFakturowniaId: 990001,
        paymentType: "transfer",
        paymentToLabel: "14 dni",
        vatRate: "8",
        totalNetto: 500,
        totalBrutto: 540,
        positions: [],
      });

      const doc2 = await ctx.db.get(docId2);
      if (
        !doc2 ||
        doc2.parentFakturowniaId !== 990001 ||
        doc2.paymentType !== "transfer" ||
        doc2.paymentToLabel !== "14 dni"
      ) {
        throw new Error("Niepoprawnie zapisane pola powiązania i płatności faktury zaliczkowej.");
      }

      const list = await listFakturowniaDocumentsByOrderCore(ctx, orderId);
      if (list.length !== 2) {
        throw new Error(`Oczekiwano 2 dokumentów dla zlecenia, otrzymano ${list.length}.`);
      }

      const first = list.find((d) => d._id === docId1);
      if (
        !first ||
        first.fakturowniaId !== 990001 ||
        first.vatRate !== "23" ||
        first.positions.length !== 1
      ) {
        throw new Error("Niepoprawnie zapisane dane dokumentu Fakturowni.");
      }

      await removeFakturowniaDocumentCore(ctx, docId1);
      const afterDelete = await ctx.db.get(docId1);
      docId1 = null;
      if (afterDelete !== null) {
        throw new Error("Dokument nie został usunięty z bazy.");
      }

      return {
        ok: true,
        checks: [
          "recordCreatedFakturowniaDocumentCore",
          "listFakturowniaDocumentsByOrderCore",
          "removeFakturowniaDocumentCore",
        ],
      };
    } finally {
      if (docId1) await ctx.db.delete(docId1);
      if (docId2) await ctx.db.delete(docId2);
      if (orderId) await ctx.db.delete(orderId);
    }
  },
});

/**
 * Automatyczny test weryfikacyjny usuwania kaskadowego z financeInvoices
 * (przy usuwaniu dokumentu ze zlecenia oraz przy synchronizacji z Fakturowni).
 * Uruchomienie:
 *   npx convex run testing_fakturownia_documents:runFakturowniaDeleteSyncTest
 */
export const runFakturowniaDeleteSyncTest = internalMutation({
  args: {},
  handler: async (ctx) => {
    const suffix = Date.now();
    const fkCascadeId = 998001000 + (suffix % 100000);
    const fkStaleId = 998101000 + (suffix % 100000);
    const fkActiveId = 998201000 + (suffix % 100000);
    const fkOldId = 998301000 + (suffix % 100000);

    const createdInvoiceIds: Id<"financeInvoices">[] = [];
    const createdVerificationIds: Id<"invoicePaymentVerifications">[] = [];
    let orderId: Id<"orders"> | null = null;
    let docId: Id<"fakturowniaDocuments"> | null = null;

    try {
      orderId = await ctx.db.insert("orders", {
        orderNumber: `TEST_DEL_${suffix}`,
        status: "nowe",
        valueNetto: 1000,
        valueVat: 230,
        valueBrutto: 1230,
        vatRate: 23,
        items: [],
        clientName: `TEST_Klient_${suffix}`,
        createdAt: suffix,
      });

      // 1. Test usuwania kaskadowego w removeFakturowniaDocumentCore
      docId = await recordCreatedFakturowniaDocumentCore(ctx, {
        orderId,
        fakturowniaId: fkCascadeId,
        number: `ZAL_DEL/${suffix}`,
        kind: "advance",
        vatRate: "23",
        totalNetto: 300,
        totalBrutto: 369,
        positions: [],
      });

      const cascadeInvId = await ctx.db.insert("financeInvoices", {
        fakturowniaId: fkCascadeId,
        source: "fakturownia",
        number: `ZAL_DEL/${suffix}`,
        kind: "advance",
        direction: "income",
        invoiceCategory: "sales",
        orderId,
        fakturowniaDocumentId: docId,
        buyerName: "Test Klient",
        issueDate: "2026-12-23",
        currency: "PLN",
        totalBrutto: 369,
        paidAmount: 0,
        priceNetto: 300,
        fakturowniaStatus: "issued",
        syncedAt: suffix,
      });
      createdInvoiceIds.push(cascadeInvId);

      const cascadeVerId = await ctx.db.insert("invoicePaymentVerifications", {
        financeInvoiceId: cascadeInvId,
        verificationStatus: "unpaid",
        matchMethod: "none",
        matchedAmount: 0,
        updatedAt: suffix,
      });
      createdVerificationIds.push(cascadeVerId);

      const delRes = await removeFakturowniaDocumentCore(ctx, docId);
      docId = null;
      if (delRes.deletedFinanceInvoices !== 1) {
        throw new Error(
          `Oczekiwano usunięcia 1 powiązanej faktury z financeInvoices, usunięto ${delRes.deletedFinanceInvoices}.`
        );
      }
      if ((await ctx.db.get(cascadeInvId)) !== null) {
        throw new Error("Rekord financeInvoices nie został usunięty kaskadowo.");
      }
      if ((await ctx.db.get(cascadeVerId)) !== null) {
        throw new Error("Rekord invoicePaymentVerifications nie został usunięty kaskadowo.");
      }

      // 2. Test pruneDeletedFakturowniaInvoicesCore
      const staleInvId = await ctx.db.insert("financeInvoices", {
        fakturowniaId: fkStaleId,
        source: "fakturownia",
        number: `ZAL_STALE/${suffix}`,
        kind: "advance",
        direction: "income",
        invoiceCategory: "sales",
        orderId,
        buyerName: "Test Klient",
        issueDate: "2026-12-22",
        currency: "PLN",
        totalBrutto: 409.96,
        paidAmount: 0,
        fakturowniaStatus: "issued",
        syncedAt: suffix,
      });
      createdInvoiceIds.push(staleInvId);

      const activeInvId = await ctx.db.insert("financeInvoices", {
        fakturowniaId: fkActiveId,
        source: "fakturownia",
        number: `ZAL_ACTIVE/${suffix}`,
        kind: "advance",
        direction: "income",
        invoiceCategory: "sales",
        orderId,
        buyerName: "Test Klient",
        issueDate: "2026-12-22",
        currency: "PLN",
        totalBrutto: 409.96,
        paidAmount: 409.96,
        fakturowniaStatus: "paid",
        syncedAt: suffix,
      });
      createdInvoiceIds.push(activeInvId);

      const oldInvId = await ctx.db.insert("financeInvoices", {
        fakturowniaId: fkOldId,
        source: "fakturownia",
        number: `ZAL_OLD/${suffix}`,
        kind: "advance",
        direction: "income",
        invoiceCategory: "sales",
        buyerName: "Test Klient",
        issueDate: "2025-01-10",
        currency: "PLN",
        totalBrutto: 100,
        paidAmount: 100,
        fakturowniaStatus: "paid",
        syncedAt: suffix,
      });
      createdInvoiceIds.push(oldInvId);

      const ksefInvId = await ctx.db.insert("financeInvoices", {
        source: "ksef",
        number: `KSEF_KEEP/${suffix}`,
        kind: "vat",
        direction: "income",
        invoiceCategory: "sales",
        buyerName: "Test Klient",
        issueDate: "2026-12-22",
        currency: "PLN",
        totalBrutto: 200,
        paidAmount: 0,
        ksefId: `TEST-KSEF-${suffix}`,
        ksefStatus: "ok",
        fakturowniaStatus: "issued",
        syncedAt: suffix,
      });
      createdInvoiceIds.push(ksefInvId);

      // Symulujemy pełny sync z Fakturowni zawierający fkActiveId (ale bez fkStaleId)
      const allExistingInWindow = await ctx.db
        .query("financeInvoices")
        .withIndex("by_issue_date", (q) => q.gte("issueDate", "2026-12-01"))
        .collect();
      const seenIds = allExistingInWindow
        .map((i) => i.fakturowniaId)
        .filter((id): id is number => id !== undefined && id !== fkStaleId);

      const pruneRes = await pruneDeletedFakturowniaInvoicesCore(ctx, {
        seenFakturowniaIds: seenIds,
        pruneDirections: ["income"],
        pruneSinceIssueDate: "2026-12-01",
      });

      if (pruneRes.deleted !== 1) {
        throw new Error(`Oczekiwano usunięcia 1 nieistniejącej faktury, usunięto ${pruneRes.deleted}.`);
      }
      if ((await ctx.db.get(staleInvId)) !== null) {
        throw new Error("Nieistniejąca w Fakturowni faktura (fkStaleId) nie została usunięta.");
      }
      if ((await ctx.db.get(activeInvId)) === null) {
        throw new Error("Aktywna faktura (fkActiveId) została błędnie usunięta.");
      }
      if ((await ctx.db.get(oldInvId)) === null) {
        throw new Error("Stara faktura spoza okna synchronizacji została błędnie usunięta.");
      }
      if ((await ctx.db.get(ksefInvId)) === null) {
        throw new Error("Faktura źródłowo z KSeF została błędnie usunięta.");
      }

      return {
        ok: true,
        checks: [
          "cascadeDeleteOnRemoveFakturowniaDocument",
          "pruneDeletedFakturowniaInvoicesCore",
        ],
      };
    } finally {
      for (const vid of createdVerificationIds) {
        if (await ctx.db.get(vid)) await ctx.db.delete(vid);
      }
      for (const iid of createdInvoiceIds) {
        if (await ctx.db.get(iid)) await ctx.db.delete(iid);
      }
      if (docId && (await ctx.db.get(docId))) await ctx.db.delete(docId);
      if (orderId && (await ctx.db.get(orderId))) await ctx.db.delete(orderId);
    }
  },
});
