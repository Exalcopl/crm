import { internalMutation } from "./_generated/server";
import { upsertFinanceInvoicesCore } from "./financeCore";

/**
 * Automatyczny test weryfikacyjny dla zapisu, odczytu i zachowania kategorii faktur
 * (Sprzedażowe / Zakupowe / Kosztowe) w tabeli financeInvoices.
 *
 * Uruchomienie:
 *   npx convex run testing_finance_categories:runFinanceCategoriesTest
 */
export const runFinanceCategoriesTest = internalMutation({
  args: {},
  handler: async (ctx) => {
    const suffix = Date.now();
    const salesFkId = 9800000 + (suffix % 100000);
    const expenseFkId = 9900000 + (suffix % 100000);

    try {
      const insertResult = await upsertFinanceInvoicesCore(ctx, [
        {
          fakturowniaId: salesFkId,
          number: `FV/TEST/${suffix}`,
          kind: "vat",
          direction: "income",
          invoiceCategory: "sales",
          buyerName: "Klient Testowy Sp. z o.o.",
          issueDate: "2026-12-22",
          currency: "PLN",
          totalBrutto: 1230,
          paidAmount: 0,
          fakturowniaStatus: "issued",
        },
        {
          fakturowniaId: expenseFkId,
          number: `FK/TEST/${suffix}`,
          kind: "vat",
          direction: "expense",
          invoiceCategory: "cost",
          buyerName: "Dostawca Testowy S.A.",
          issueDate: "2026-12-22",
          currency: "PLN",
          totalBrutto: 615,
          paidAmount: 0,
          fakturowniaStatus: "issued",
        },
      ]);

      if (insertResult.inserted !== 2) {
        throw new Error(
          `Oczekiwano wstawienia 2 faktur testowych, wstawiono: ${insertResult.inserted}.`
        );
      }

      const salesInv = await ctx.db
        .query("financeInvoices")
        .withIndex("by_fakturownia_id", (q) => q.eq("fakturowniaId", salesFkId))
        .first();
      const expenseInv = await ctx.db
        .query("financeInvoices")
        .withIndex("by_fakturownia_id", (q) =>
          q.eq("fakturowniaId", expenseFkId)
        )
        .first();

      if (!salesInv || salesInv.invoiceCategory !== "sales") {
        throw new Error("Faktura sprzedażowa nie została poprawnie zapisana.");
      }
      if (
        !expenseInv ||
        expenseInv.direction !== "expense" ||
        expenseInv.invoiceCategory !== "cost"
      ) {
        throw new Error("Faktura kosztowa nie została poprawnie zapisana.");
      }

      // Symulacja ręcznej zmiany kategorii na "purchase" (Zakupowa)
      await ctx.db.patch(expenseInv._id, { invoiceCategory: "purchase" });

      // Ponowna synchronizacja z Fakturowni nie powinna nadpisać ręcznie ustawionej kategorii "purchase"
      await upsertFinanceInvoicesCore(ctx, [
        {
          fakturowniaId: expenseFkId,
          number: `FK/TEST/${suffix}`,
          kind: "vat",
          direction: "expense",
          invoiceCategory: "cost",
          buyerName: "Dostawca Testowy S.A.",
          issueDate: "2026-12-22",
          currency: "PLN",
          totalBrutto: 615,
          paidAmount: 615,
          fakturowniaStatus: "paid",
        },
      ]);

      const afterResync = await ctx.db.get(expenseInv._id);
      if (
        !afterResync ||
        afterResync.invoiceCategory !== "purchase" ||
        afterResync.fakturowniaStatus !== "paid"
      ) {
        throw new Error(
          "Ponowna synchronizacja nie zachowała kategorii 'purchase' lub nie zaktualizowała statusu."
        );
      }

      const byCategory = await ctx.db
        .query("financeInvoices")
        .withIndex("by_category", (q) => q.eq("invoiceCategory", "purchase"))
        .collect();
      if (!byCategory.some((i) => i._id === expenseInv._id)) {
        throw new Error("Indeks by_category nie zwrócił faktury zakupowej.");
      }

      return {
        ok: true,
        checks: [
          "insert sales & expense",
          "preserve manual purchase category on resync",
          "query by_category index",
        ],
      };
    } finally {
      const s = await ctx.db
        .query("financeInvoices")
        .withIndex("by_fakturownia_id", (q) => q.eq("fakturowniaId", salesFkId))
        .first();
      if (s) await ctx.db.delete(s._id);

      const e = await ctx.db
        .query("financeInvoices")
        .withIndex("by_fakturownia_id", (q) =>
          q.eq("fakturowniaId", expenseFkId)
        )
        .first();
      if (e) await ctx.db.delete(e._id);
    }
  },
});
