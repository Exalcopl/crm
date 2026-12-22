import { internalMutation } from "./_generated/server";
import {
  listFakturowniaDocumentsByOrderCore,
  recordCreatedFakturowniaDocumentCore,
  removeFakturowniaDocumentCore,
} from "./fakturowniaDocuments";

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
        number: `ZAM 2/12/2026 (${uniqueSuffix})`,
        kind: "client_order",
        vatRate: "8",
        totalNetto: 500,
        totalBrutto: 540,
        positions: [
          {
            name: "Usługa montażu stolarki",
            vatRate: "8",
            unit: "usł.",
            quantity: 1,
            priceNetto: 500,
            totalBrutto: 540,
          },
        ],
      });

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
