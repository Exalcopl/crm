import { internalMutation } from "./_generated/server";
import { upsertFinanceInvoicesCore } from "./financeCore";

/**
 * Automatyczny test weryfikacyjny dla zapisu, odczytu i zachowania danych KSeF
 * oraz kwot netto/VAT w tabeli financeInvoices.
 *
 * Uruchomienie:
 *   npx convex run testing_ksef_finance:runAll
 */
export const runAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    const suffix = Date.now();
    const ksefFkId = 9700000 + (suffix % 100000);
    const nonKsefFkId = 9750000 + (suffix % 100000);
    const testKsefId = `8231660000-20261223-${String(suffix).slice(-6)}000000-AB`;
    const testKsefLink = `https://qr.ksef.mf.gov.pl/invoice/test-${suffix}`;

    try {
      const insertResult = await upsertFinanceInvoicesCore(ctx, [
        {
          fakturowniaId: ksefFkId,
          number: `FK/KSEF/${suffix}`,
          kind: "vat",
          direction: "expense",
          invoiceCategory: "cost",
          buyerName: "Dostawca KSeF Sp. z o.o.",
          buyerTaxNo: "5252445767",
          issueDate: "2026-12-23",
          sellDate: "2026-12-22",
          paymentTo: "2027-01-06",
          paymentType: "transfer",
          description: "Faktura testowa z KSeF",
          currency: "PLN",
          priceNetto: 1000,
          priceTax: 230,
          totalBrutto: 1230,
          paidAmount: 0,
          ksefId: testKsefId,
          ksefKind: "ksef",
          ksefStatus: "ok",
          ksefLink: testKsefLink,
          fakturowniaStatus: "received",
        },
        {
          fakturowniaId: nonKsefFkId,
          number: `FV/NONKSEF/${suffix}`,
          kind: "vat",
          direction: "income",
          invoiceCategory: "sales",
          buyerName: "Klient Testowy Sp. z o.o.",
          issueDate: "2026-12-23",
          currency: "PLN",
          priceNetto: 2000,
          priceTax: 460,
          totalBrutto: 2460,
          paidAmount: 0,
          fakturowniaStatus: "issued",
        },
      ]);

      if (insertResult.inserted !== 2) {
        throw new Error(
          `Oczekiwano wstawienia 2 faktur testowych, wstawiono: ${insertResult.inserted}.`
        );
      }

      // Odczyt po indeksie by_ksef_id
      const byKsefId = await ctx.db
        .query("financeInvoices")
        .withIndex("by_ksef_id", (q) => q.eq("ksefId", testKsefId))
        .first();

      if (!byKsefId) {
        throw new Error("Indeks by_ksef_id nie zwrócił faktury KSeF.");
      }
      if (
        byKsefId.ksefStatus !== "ok" ||
        byKsefId.ksefKind !== "ksef" ||
        byKsefId.ksefLink !== testKsefLink ||
        byKsefId.priceNetto !== 1000 ||
        byKsefId.priceTax !== 230 ||
        byKsefId.sellDate !== "2026-12-22" ||
        byKsefId.paymentType !== "transfer" ||
        !byKsefId.ksefSyncedAt
      ) {
        throw new Error("Pola KSeF lub netto/VAT nie zostały poprawnie zapisane.");
      }

      // Odczyt po indeksie by_ksef_status
      const byStatus = await ctx.db
        .query("financeInvoices")
        .withIndex("by_ksef_status", (q) => q.eq("ksefStatus", "ok"))
        .collect();
      if (!byStatus.some((i) => i._id === byKsefId._id)) {
        throw new Error("Indeks by_ksef_status nie zwrócił faktury KSeF.");
      }

      // Symulacja ręcznej zmiany kategorii na "purchase"
      await ctx.db.patch(byKsefId._id, { invoiceCategory: "purchase" });

      // Ponowna synchronizacja listy (bez ksefLink i bez paymentType) nie powinna nadpisać istniejących danych
      await upsertFinanceInvoicesCore(ctx, [
        {
          fakturowniaId: ksefFkId,
          number: `FK/KSEF/${suffix}`,
          kind: "vat",
          direction: "expense",
          invoiceCategory: "cost",
          buyerName: "Dostawca KSeF Sp. z o.o.",
          buyerTaxNo: "5252445767",
          issueDate: "2026-12-23",
          currency: "PLN",
          priceNetto: 1000,
          priceTax: 230,
          totalBrutto: 1230,
          paidAmount: 1230,
          ksefId: testKsefId,
          ksefKind: "ksef",
          ksefStatus: "ok",
          fakturowniaStatus: "paid",
        },
      ]);

      const afterResync = await ctx.db.get(byKsefId._id);
      if (
        !afterResync ||
        afterResync.invoiceCategory !== "purchase" ||
        afterResync.ksefLink !== testKsefLink ||
        afterResync.paymentType !== "transfer" ||
        afterResync.fakturowniaStatus !== "paid"
      ) {
        throw new Error(
          "Resync nie zachował ksefLink, paymentType lub ręcznej kategorii 'purchase'."
        );
      }

      // Faktura bez KSeF powinna mieć ksefId === undefined
      const nonKsef = await ctx.db
        .query("financeInvoices")
        .withIndex("by_fakturownia_id", (q) => q.eq("fakturowniaId", nonKsefFkId))
        .first();
      if (!nonKsef || nonKsef.ksefId !== undefined || nonKsef.ksefStatus !== undefined) {
        throw new Error("Faktura bez KSeF nie powinna mieć wypełnionych pól KSeF.");
      }

      return {
        ok: true,
        checks: [
          "insert KSeF and non-KSeF invoices",
          "query by_ksef_id and by_ksef_status indexes",
          "verify priceNetto, priceTax, sellDate, ksefLink, ksefSyncedAt",
          "preserve ksefLink, paymentType, and manual purchase category on resync",
        ],
      };
    } finally {
      const a = await ctx.db
        .query("financeInvoices")
        .withIndex("by_fakturownia_id", (q) => q.eq("fakturowniaId", ksefFkId))
        .first();
      if (a) await ctx.db.delete(a._id);

      const b = await ctx.db
        .query("financeInvoices")
        .withIndex("by_fakturownia_id", (q) => q.eq("fakturowniaId", nonKsefFkId))
        .first();
      if (b) await ctx.db.delete(b._id);
    }
  },
});
