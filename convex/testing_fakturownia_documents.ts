import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  listFakturowniaDocumentsByOrderCore,
  recordCreatedFakturowniaDocumentCore,
  removeFakturowniaDocumentCore,
} from "./fakturowniaDocuments";
import {
  markInvoicePaidLocallyCore,
  markInvoiceUnpaidLocallyCore,
  pruneDeletedFakturowniaInvoicesCore,
  resolveFakturowniaExpenseCounterparty,
} from "./financeCore";
import { appendOrderNumberToPositionName } from "./fakturownia";
import { computeOrderNetSettlementMap } from "./financeOrderProgress";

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

      const removeRes = await removeFakturowniaDocumentCore(ctx, docId1);
      const afterDelete = await ctx.db.get(docId1);
      const childAfterDelete = await ctx.db.get(docId2);
      docId1 = null;
      docId2 = null;
      if (afterDelete !== null) {
        throw new Error("Dokument nie został usunięty z bazy.");
      }
      if (childAfterDelete !== null || removeRes.removedChildDocuments !== 1) {
        throw new Error(
          "Powiązana faktura zaliczkowa nie została wyczyszczona ze zlecenia przy usunięciu zamówienia bazowego."
        );
      }

      return {
        ok: true,
        checks: [
          "recordCreatedFakturowniaDocumentCore",
          "listFakturowniaDocumentsByOrderCore",
          "removeFakturowniaDocumentCore",
          "cascadeCleanupChildOnBaseOrderRemove",
        ],
      };
    } finally {
      if (docId1 && (await ctx.db.get(docId1))) await ctx.db.delete(docId1);
      if (docId2 && (await ctx.db.get(docId2))) await ctx.db.delete(docId2);
      if (orderId && (await ctx.db.get(orderId))) await ctx.db.delete(orderId);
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

/**
 * Automatyczny test weryfikacyjny dla:
 * 1) usuwania dokumentów z fakturowniaDocuments + financeInvoices + zbierania plików SharePoint podczas synchronizacji z Fakturowni
 * 2) czyszczenia/odpinania powiązanych faktur przy usuwaniu zamówienia bazowego ze zlecenia
 * Uruchomienie:
 *   npx convex run testing_fakturownia_documents:runFakturowniaSyncAndBaseOrderCleanupTest
 */
export const runFakturowniaSyncAndBaseOrderCleanupTest = internalMutation({
  args: {},
  handler: async (ctx) => {
    const suffix = Date.now();
    const baseFkId = 997001000 + (suffix % 100000);
    const childKeepFkId = 997101000 + (suffix % 100000);
    const childDeletedFkId = 997201000 + (suffix % 100000);
    const syncDeletedInvFkId = 997301000 + (suffix % 100000);
    const syncDeletedEstFkId = 997401000 + (suffix % 100000);

    const createdDocIds: Id<"fakturowniaDocuments">[] = [];
    const createdInvIds: Id<"financeInvoices">[] = [];
    const createdVerIds: Id<"invoicePaymentVerifications">[] = [];
    let orderId: Id<"orders"> | null = null;

    try {
      orderId = await ctx.db.insert("orders", {
        orderNumber: `TEST_CLEAN_${suffix}`,
        status: "nowe",
        valueNetto: 2000,
        valueVat: 460,
        valueBrutto: 2460,
        vatRate: 23,
        items: [],
        clientName: `TEST_Klient_${suffix}`,
        sharepoint: {
          status: "created",
          attempts: 1,
          lastTriedAt: suffix,
          driveId: "test-drive-id",
          subfolderItemId: "test-folder-id",
          webUrl: "https://example.sharepoint.com/test",
        },
        createdAt: suffix,
      });

      // --- SCENARIUSZ 1: Prune podczas synchronizacji z Fakturowni (fakturowniaDocuments + financeInvoices + SharePoint) ---
      const syncDelInvDocId = await recordCreatedFakturowniaDocumentCore(ctx, {
        orderId,
        fakturowniaId: syncDeletedInvFkId,
        number: `FV_SYNC_DEL/${suffix}`,
        kind: "vat",
        sharepointItemId: "sp-item-sync-del-1",
        sharepointFileName: "FV_SYNC_DEL.pdf",
        vatRate: "23",
        totalNetto: 1000,
        totalBrutto: 1230,
        positions: [],
      });
      createdDocIds.push(syncDelInvDocId);

      const syncDelEstDocId = await recordCreatedFakturowniaDocumentCore(ctx, {
        orderId,
        fakturowniaId: syncDeletedEstFkId,
        number: `ZAM_SYNC_DEL/${suffix}`,
        kind: "estimate",
        vatRate: "23",
        totalNetto: 1000,
        totalBrutto: 1230,
        positions: [],
      });
      createdDocIds.push(syncDelEstDocId);

      const syncDelFinanceInvId = await ctx.db.insert("financeInvoices", {
        fakturowniaId: syncDeletedInvFkId,
        source: "fakturownia",
        number: `FV_SYNC_DEL/${suffix}`,
        kind: "vat",
        direction: "income",
        invoiceCategory: "sales",
        orderId,
        fakturowniaDocumentId: syncDelInvDocId,
        buyerName: "Test Klient",
        issueDate: "2026-12-20",
        currency: "PLN",
        totalBrutto: 1230,
        paidAmount: 0,
        fakturowniaStatus: "issued",
        syncedAt: suffix,
      });
      createdInvIds.push(syncDelFinanceInvId);

      const pruneRes = await pruneDeletedFakturowniaInvoicesCore(ctx, {
        seenFakturowniaIds: [],
        pruneDirections: [],
        pruneSinceIssueDate: "",
        confirmedDeletedFakturowniaIds: [syncDeletedInvFkId, syncDeletedEstFkId],
      });

      if ((await ctx.db.get(syncDelInvDocId)) !== null) {
        throw new Error("Usunięta w Fakturowni faktura pozostała w fakturowniaDocuments.");
      }
      if ((await ctx.db.get(syncDelEstDocId)) !== null) {
        throw new Error("Usunięte w Fakturowni zamówienie pozostało w fakturowniaDocuments.");
      }
      if ((await ctx.db.get(syncDelFinanceInvId)) !== null) {
        throw new Error("Usunięta w Fakturowni faktura pozostała w financeInvoices.");
      }
      if (pruneRes.deletedCrmDocuments !== 2) {
        throw new Error(`Oczekiwano deletedCrmDocuments=2, otrzymano ${pruneRes.deletedCrmDocuments}.`);
      }
      if (
        pruneRes.sharepointItemsToDelete.length !== 1 ||
        pruneRes.sharepointItemsToDelete[0]?.itemId !== "sp-item-sync-del-1" ||
        pruneRes.sharepointItemsToDelete[0]?.driveId !== "test-drive-id"
      ) {
        throw new Error("Niepoprawna lista plików SharePoint do usunięcia po synchronizacji.");
      }

      // --- SCENARIUSZ 2: Usunięcie zamówienia bazowego ze zlecenia ---
      const baseDocId = await recordCreatedFakturowniaDocumentCore(ctx, {
        orderId,
        fakturowniaId: baseFkId,
        number: `ZAM_BASE/${suffix}`,
        kind: "estimate",
        vatRate: "23",
        totalNetto: 2000,
        totalBrutto: 2460,
        positions: [],
      });
      createdDocIds.push(baseDocId);

      const childKeepDocId = await recordCreatedFakturowniaDocumentCore(ctx, {
        orderId,
        fakturowniaId: childKeepFkId,
        number: `ZAL_KEEP/${suffix}`,
        kind: "advance",
        parentFakturowniaId: baseFkId,
        sharepointItemId: "sp-item-child-keep",
        vatRate: "23",
        totalNetto: 600,
        totalBrutto: 738,
        positions: [],
      });
      createdDocIds.push(childKeepDocId);

      const childDeletedDocId = await recordCreatedFakturowniaDocumentCore(ctx, {
        orderId,
        fakturowniaId: childDeletedFkId,
        number: `ZAL_GONE/${suffix}`,
        kind: "advance",
        parentFakturowniaId: baseFkId,
        sharepointItemId: "sp-item-child-gone",
        vatRate: "23",
        totalNetto: 400,
        totalBrutto: 492,
        positions: [],
      });
      createdDocIds.push(childDeletedDocId);

      const childKeepFinanceId = await ctx.db.insert("financeInvoices", {
        fakturowniaId: childKeepFkId,
        source: "fakturownia",
        number: `ZAL_KEEP/${suffix}`,
        kind: "advance",
        direction: "income",
        invoiceCategory: "sales",
        orderId,
        fakturowniaDocumentId: childKeepDocId,
        buyerName: "Test Klient",
        issueDate: "2026-12-24",
        currency: "PLN",
        totalBrutto: 738,
        paidAmount: 0,
        fakturowniaStatus: "issued",
        syncedAt: suffix,
      });
      createdInvIds.push(childKeepFinanceId);

      const childDeletedFinanceId = await ctx.db.insert("financeInvoices", {
        fakturowniaId: childDeletedFkId,
        source: "fakturownia",
        number: `ZAL_GONE/${suffix}`,
        kind: "advance",
        direction: "income",
        invoiceCategory: "sales",
        orderId,
        fakturowniaDocumentId: childDeletedDocId,
        buyerName: "Test Klient",
        issueDate: "2026-12-24",
        currency: "PLN",
        totalBrutto: 492,
        paidAmount: 0,
        fakturowniaStatus: "issued",
        syncedAt: suffix,
      });
      createdInvIds.push(childDeletedFinanceId);

      const childDeletedVerId = await ctx.db.insert("invoicePaymentVerifications", {
        financeInvoiceId: childDeletedFinanceId,
        verificationStatus: "unpaid",
        matchMethod: "none",
        matchedAmount: 0,
        updatedAt: suffix,
      });
      createdVerIds.push(childDeletedVerId);

      const baseRemoveRes = await removeFakturowniaDocumentCore(ctx, baseDocId, {
        deletedChildFakturowniaIds: [childDeletedFkId],
      });

      if (baseRemoveRes.removedChildDocuments !== 2) {
        throw new Error(
          `Oczekiwano removedChildDocuments=2, otrzymano ${baseRemoveRes.removedChildDocuments}.`
        );
      }
      if (baseRemoveRes.unlinkedFinanceInvoices !== 1) {
        throw new Error(
          `Oczekiwano unlinkedFinanceInvoices=1, otrzymano ${baseRemoveRes.unlinkedFinanceInvoices}.`
        );
      }
      if (baseRemoveRes.deletedFinanceInvoices !== 1) {
        throw new Error(
          `Oczekiwano deletedFinanceInvoices=1, otrzymano ${baseRemoveRes.deletedFinanceInvoices}.`
        );
      }

      const remainingDocs = await listFakturowniaDocumentsByOrderCore(ctx, orderId);
      if (remainingDocs.length !== 0) {
        throw new Error(
          `Po usunięciu zamówienia bazowego powinno zostać 0 dokumentów na zleceniu, zostało ${remainingDocs.length}.`
        );
      }

      const keptFinance = await ctx.db.get(childKeepFinanceId);
      if (!keptFinance) {
        throw new Error("Aktywna w Fakturowni faktura została błędnie usunięta zamiast odpięta.");
      }
      if (keptFinance.orderId !== undefined || keptFinance.fakturowniaDocumentId !== undefined) {
        throw new Error("Aktywna faktura w financeInvoices nie została odpięta od zlecenia.");
      }

      if ((await ctx.db.get(childDeletedFinanceId)) !== null) {
        throw new Error("Usunięta w Fakturowni faktura potomna pozostała w financeInvoices.");
      }
      if ((await ctx.db.get(childDeletedVerId)) !== null) {
        throw new Error("Weryfikacja płatności usuniętej faktury potomnej pozostała w bazie.");
      }

      // --- SCENARIUSZ 3: Fallback paska postępu netto gdy zlecenie ma valueNetto=0 i brak zamówienia bazowego ---
      const fallbackMap = computeOrderNetSettlementMap(
        [{ _id: "ord_zero", valueNetto: 0, vatRate: 23 }],
        [],
        [
          {
            orderId: "ord_zero",
            direction: "income",
            currency: "PLN",
            priceNetto: 111516.7,
            totalBrutto: 137165.54,
            paidAmount: 0,
            verificationStatus: "unpaid",
            fakturowniaStatus: "issued",
          },
        ]
      );
      const fb = fallbackMap["ord_zero"];
      if (
        !fb ||
        fb.orderValueSource !== "invoiced" ||
        fb.orderNetto !== 111516.7 ||
        fb.paidPct !== 0 ||
        fb.invoicedPct !== 100
      ) {
        throw new Error(
          `Niepoprawny fallback orderNetto dla zlecenia bez wartości: ${JSON.stringify(fb)}`
        );
      }

      // --- SCENARIUSZ 4: Rozpoznawanie dostawcy (od kogo) na fakturach kosztowych Fakturowni ---
      const ownTaxNos = new Set(["8221041556"]);
      const ownNames = new Set(["alco józef sakowski"]);

      // Przypadek A: Fakturownia wpisała naszą firmę w seller_*, a dostawcę w buyer_*
      const expSwapped = resolveFakturowniaExpenseCounterparty(
        {
          seller_name: "ALCO JÓZEF SAKOWSKI",
          seller_tax_no: "822-104-15-56",
          buyer_name: "ALUPROF S.A.",
          buyer_tax_no: "5470242884",
        },
        ownTaxNos,
        ownNames
      );
      if (expSwapped.name !== "ALUPROF S.A." || expSwapped.taxNo !== "5470242884") {
        throw new Error(
          `Oczekiwano dostawcy ALUPROF S.A., otrzymano: ${JSON.stringify(expSwapped)}`
        );
      }

      // Przypadek B: Standardowo dostawca w seller_*, nasza firma w buyer_*
      const expNormal = resolveFakturowniaExpenseCounterparty(
        {
          seller_name: "ORLEN S.A.",
          seller_tax_no: "7740001454",
          buyer_name: "ALCO JÓZEF SAKOWSKI",
          buyer_tax_no: "8221041556",
        },
        ownTaxNos,
        ownNames
      );
      if (expNormal.name !== "ORLEN S.A." || expNormal.taxNo !== "7740001454") {
        throw new Error(
          `Oczekiwano dostawcy ORLEN S.A., otrzymano: ${JSON.stringify(expNormal)}`
        );
      }

      // --- SCENARIUSZ 5: Dopisywanie numeru zlecenia CRM na końcu nazwy pozycji faktury ---
      const posWithOrder = appendOrderNumberToPositionName(
        "Konstrukcja aluminiowa",
        "ST-261225915"
      );
      if (posWithOrder !== "Konstrukcja aluminiowa ST-261225915") {
        throw new Error(`Niepoprawna nazwa pozycji z numerem zlecenia: ${posWithOrder}`);
      }
      const posNoDup = appendOrderNumberToPositionName(
        "Konstrukcja aluminiowa ST-261225915",
        "ST-261225915"
      );
      if (posNoDup !== "Konstrukcja aluminiowa ST-261225915") {
        throw new Error(`Zduplikowano numer zlecenia w nazwie pozycji: ${posNoDup}`);
      }

      // --- SCENARIUSZ 6: Oznaczanie faktury z samego KSeF (bez fakturowniaId) jako opłaconej w CRM ---
      const ksefOnlyInvId = await ctx.db.insert("financeInvoices", {
        source: "ksef",
        number: `KSEF_PAID_${suffix}`,
        kind: "advance",
        direction: "income",
        invoiceCategory: "sales",
        orderId,
        buyerName: "Test KSeF Klient",
        issueDate: "2026-12-23",
        currency: "PLN",
        priceNetto: 1000,
        totalBrutto: 1230,
        paidAmount: 0,
        ksefId: `KSEF-PAID-TEST-${suffix}`,
        ksefStatus: "ok",
        fakturowniaStatus: "issued",
        syncedAt: suffix,
      });
      createdInvIds.push(ksefOnlyInvId);

      const ksefUnpaidVerId = await ctx.db.insert("invoicePaymentVerifications", {
        financeInvoiceId: ksefOnlyInvId,
        verificationStatus: "unpaid",
        matchMethod: "none",
        matchedAmount: 0,
        updatedAt: suffix,
      });
      createdVerIds.push(ksefUnpaidVerId);

      await markInvoicePaidLocallyCore(ctx, {
        financeInvoiceId: ksefOnlyInvId,
        paidAmount: 1230,
      });

      const updatedKsefInv = await ctx.db.get(ksefOnlyInvId);
      const updatedKsefVer = await ctx.db.get(ksefUnpaidVerId);
      if (
        !updatedKsefInv ||
        updatedKsefInv.fakturowniaStatus !== "paid" ||
        updatedKsefInv.paidAmount !== 1230
      ) {
        throw new Error("Faktura KSeF nie została zaktualizowana jako opłacona.");
      }
      if (
        !updatedKsefVer ||
        updatedKsefVer.verificationStatus !== "verified" ||
        updatedKsefVer.matchMethod !== "manual" ||
        updatedKsefVer.matchedAmount !== 1230
      ) {
        throw new Error(
          "Weryfikacja płatności faktury KSeF nie została zaktualizowana do verified/manual."
        );
      }

      // Cofnięcie opłacenia faktury KSeF
      await markInvoiceUnpaidLocallyCore(ctx, {
        financeInvoiceId: ksefOnlyInvId,
      });
      const revertedKsefInv = await ctx.db.get(ksefOnlyInvId);
      const revertedKsefVer = await ctx.db.get(ksefUnpaidVerId);
      if (
        !revertedKsefInv ||
        revertedKsefInv.fakturowniaStatus !== "issued" ||
        revertedKsefInv.paidAmount !== 0
      ) {
        throw new Error("Cofnięcie opłacenia faktury KSeF nie zresetowało statusu/kwoty.");
      }
      if (
        !revertedKsefVer ||
        revertedKsefVer.verificationStatus !== "unpaid" ||
        revertedKsefVer.matchMethod !== "none" ||
        revertedKsefVer.matchedAmount !== 0
      ) {
        throw new Error("Cofnięcie opłacenia faktury KSeF nie zresetowało weryfikacji.");
      }

      return {
        ok: true,
        checks: [
          "syncPruneDeletesFakturowniaDocumentsAndFinanceInvoices",
          "syncPruneCollectsSharepointPdfToDelete",
          "baseOrderDeleteRemovesAllChildCrmDocs",
          "baseOrderDeleteUnlinksActiveFinanceInvoices",
          "baseOrderDeleteRemoves404FinanceInvoicesAndVerifications",
          "orderProgressFallbackToInvoicedNettoWhenOrderValueZero",
          "resolveFakturowniaExpenseCounterpartySwappedAndNormal",
          "appendOrderNumberToPositionNameWithoutDuplicates",
          "markKsefOnlyInvoicePaidLocallyUpdatesInvoiceAndVerification",
          "markKsefOnlyInvoiceUnpaidLocallyResetsInvoiceAndVerification",
        ],
      };
    } finally {
      for (const vid of createdVerIds) {
        if (await ctx.db.get(vid)) await ctx.db.delete(vid);
      }
      for (const iid of createdInvIds) {
        if (await ctx.db.get(iid)) await ctx.db.delete(iid);
      }
      for (const did of createdDocIds) {
        if (await ctx.db.get(did)) await ctx.db.delete(did);
      }
      if (orderId && (await ctx.db.get(orderId))) await ctx.db.delete(orderId);
    }
  },
});
