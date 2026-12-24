import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

/**
 * Automatyczny test weryfikacyjny dla tabeli financeInvoiceCategories
 * oraz pola customCategoryId w financeInvoices.
 *
 * Uruchomienie:
 *   npx convex run testing_finance_custom_categories:runAll
 */
export const runAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    const suffix = Date.now();
    const catName = `Test Kategoria ${suffix}`;
    let catId: Id<"financeInvoiceCategories"> | null = null;
    let invId: Id<"financeInvoices"> | null = null;

    try {
      catId = await ctx.db.insert("financeInvoiceCategories", {
        name: catName,
        createdAt: suffix,
      });

      const foundCat = await ctx.db
        .query("financeInvoiceCategories")
        .withIndex("by_name", (q) => q.eq("name", catName))
        .first();
      if (!foundCat || foundCat._id !== catId) {
        throw new Error("Nie odnaleziono kategorii przez indeks by_name.");
      }

      invId = await ctx.db.insert("financeInvoices", {
        source: "ksef",
        number: `FV/CAT/${suffix}`,
        kind: "vat",
        direction: "expense",
        invoiceCategory: "cost",
        customCategoryId: catId,
        buyerName: "Dostawca Testowy Sp. z o.o.",
        issueDate: "2026-12-24",
        currency: "PLN",
        totalBrutto: 123,
        paidAmount: 0,
        ksefId: `8221041556-20261224-${String(suffix).slice(-6)}999999-CC`,
        ksefStatus: "ok",
        fakturowniaStatus: "issued",
        syncedAt: suffix,
      });

      const readInv = await ctx.db.get(invId);
      if (!readInv || readInv.customCategoryId !== catId) {
        throw new Error("Nie zapisano customCategoryId na fakturze.");
      }

      await ctx.db.patch(invId, { customCategoryId: undefined });
      const clearedInv = await ctx.db.get(invId);
      if (!clearedInv || clearedInv.customCategoryId !== undefined) {
        throw new Error("Nie wyczyszczono customCategoryId na fakturze.");
      }

      return {
        ok: true,
        categoryName: foundCat.name,
        categoryId: catId,
      };
    } finally {
      if (invId) await ctx.db.delete(invId);
      if (catId) await ctx.db.delete(catId);
    }
  },
});
