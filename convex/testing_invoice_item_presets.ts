import { internalMutation } from "./_generated/server";
import {
  createInvoiceItemPresetCore,
  listInvoiceItemPresetsCore,
  removeInvoiceItemPresetCore,
  updateInvoiceItemPresetCore,
} from "./invoiceItemPresets";

/**
 * Automatyczny test weryfikacyjny dla słownika pozycji na fakturze i stawek VAT.
 * Uruchomienie:
 *   npx convex run testing_invoice_item_presets:runInvoiceItemPresetsTest
 */
export const runInvoiceItemPresetsTest = internalMutation({
  args: {},
  handler: async (ctx) => {
    const uniqueSuffix = Date.now();
    const itemName1 = `TEST_Montaż_stolarki_${uniqueSuffix}`;
    const itemName2 = `TEST_Konstrukcja_alu_${uniqueSuffix}`;
    const itemName1Renamed = `TEST_Montaż_z_obróbką_${uniqueSuffix}`;

    let id1: Awaited<ReturnType<typeof createInvoiceItemPresetCore>> | null = null;
    let id2: Awaited<ReturnType<typeof createInvoiceItemPresetCore>> | null = null;

    try {
      // 1. Tworzenie pozycji z różnymi stawkami VAT
      id1 = await createInvoiceItemPresetCore(ctx, {
        name: itemName1,
        vatRate: "8%",
        unit: "usł.",
      });
      id2 = await createInvoiceItemPresetCore(ctx, {
        name: itemName2,
        vatRate: "23",
        unit: "szt.",
        isActive: false,
      });

      const doc1 = await ctx.db.get(id1);
      if (!doc1 || doc1.name !== itemName1 || doc1.vatRate !== "8" || doc1.unit !== "usł." || !doc1.isActive) {
        throw new Error("Nie udało się poprawnie zapisać pozycji 1.");
      }

      const doc2 = await ctx.db.get(id2);
      if (!doc2 || doc2.vatRate !== "23" || doc2.isActive !== false) {
        throw new Error("Nie udało się poprawnie zapisać pozycji 2.");
      }

      // 2. Blokada duplikatu (case-insensitive + spacje)
      let duplicateBlocked = false;
      try {
        await createInvoiceItemPresetCore(ctx, {
          name: `  ${itemName1.toLowerCase()}  `,
          vatRate: "23",
        });
      } catch {
        duplicateBlocked = true;
      }
      if (!duplicateBlocked) {
        throw new Error("Duplikat nazwy pozycji nie został zablokowany.");
      }

      // 3. Walidacja nieprawidłowej stawki VAT
      let invalidVatBlocked = false;
      try {
        await createInvoiceItemPresetCore(ctx, {
          name: `TEST_Invalid_VAT_${uniqueSuffix}`,
          vatRate: "99",
        });
      } catch {
        invalidVatBlocked = true;
      }
      if (!invalidVatBlocked) {
        throw new Error("Nieprawidłowa stawka VAT nie została odrzucona.");
      }

      // 4. Odczyt listy wszystkich i tylko aktywnych
      const all = await listInvoiceItemPresetsCore(ctx, false);
      const activeOnly = await listInvoiceItemPresetsCore(ctx, true);
      if (!all.some((i) => i._id === id1) || !all.some((i) => i._id === id2)) {
        throw new Error("Lista wszystkich pozycji nie zawiera utworzonych rekordów.");
      }
      if (!activeOnly.some((i) => i._id === id1) || activeOnly.some((i) => i._id === id2)) {
        throw new Error("Filtrowanie onlyActive nie działa poprawnie.");
      }

      // 5. Edycja pozycji (nazwa, VAT na 'zw', wyczyszczenie jednostki)
      await updateInvoiceItemPresetCore(ctx, {
        id: id1,
        name: itemName1Renamed,
        vatRate: "zw",
        unit: null,
        isActive: false,
      });
      const updated1 = await ctx.db.get(id1);
      if (
        !updated1 ||
        updated1.name !== itemName1Renamed ||
        updated1.vatRate !== "zw" ||
        updated1.unit !== undefined ||
        updated1.isActive !== false
      ) {
        throw new Error("Edycja pozycji faktury nie zapisała poprawnych wartości.");
      }

      // 6. Usunięcie pozycji
      await removeInvoiceItemPresetCore(ctx, id1);
      const afterRemove = await ctx.db.get(id1);
      id1 = null;
      if (afterRemove !== null) {
        throw new Error("Pozycja nie została usunięta z bazy.");
      }

      return {
        ok: true,
        checks: [
          "createInvoiceItemPresetCore",
          "duplicateNameBlocked",
          "invalidVatBlocked",
          "listInvoiceItemPresetsCore",
          "updateInvoiceItemPresetCore",
          "removeInvoiceItemPresetCore",
        ],
      };
    } finally {
      if (id1) await ctx.db.delete(id1);
      if (id2) await ctx.db.delete(id2);
    }
  },
});
