import { internalMutation } from "./_generated/server";
import {
  createOrderCategoryCore,
  updateOrderCategoryCore,
  removeOrderCategoryCore,
  setOrderCategorySuppliersCore,
} from "./orderCategories";

/**
 * Automatyczny test weryfikacyjny dla kategorii zamówień i powiązania z dostawcami.
 * Uruchomienie:
 *   npx convex run testing_order_categories:runOrderCategoriesTest
 */
export const runOrderCategoriesTest = internalMutation({
  args: {},
  handler: async (ctx) => {
    const uniqueSuffix = Date.now();
    const catName1 = `TEST_Szklo_${uniqueSuffix}`;
    const catName2 = `TEST_Profile_${uniqueSuffix}`;
    const catName1Renamed = `TEST_Szklo_Hartowane_${uniqueSuffix}`;

    let cat1Id: Awaited<ReturnType<typeof createOrderCategoryCore>> | null = null;
    let cat2Id: Awaited<ReturnType<typeof createOrderCategoryCore>> | null = null;
    let supplierId: Awaited<ReturnType<typeof ctx.db.insert<"suppliers">>> | null = null;
    let supplier2Id: Awaited<ReturnType<typeof ctx.db.insert<"suppliers">>> | null = null;

    try {
      // 1. Tworzenie 2 kategorii
      cat1Id = await createOrderCategoryCore(ctx, {
        name: catName1,
        color: "#38bdf8",
        description: "Testowa kategoria szkła",
      });
      cat2Id = await createOrderCategoryCore(ctx, {
        name: catName2,
        color: "#a78bfa",
      });

      const cat1Doc = await ctx.db.get(cat1Id);
      if (!cat1Doc || cat1Doc.name !== catName1 || cat1Doc.color !== "#38bdf8") {
        throw new Error("Nie udało się poprawnie zapisać kategorii 1.");
      }

      // 2. Blokada duplikatu (case-insensitive)
      let duplicateBlocked = false;
      try {
        await createOrderCategoryCore(ctx, {
          name: `  ${catName1.toLowerCase()}  `,
        });
      } catch {
        duplicateBlocked = true;
      }
      if (!duplicateBlocked) {
        throw new Error("Duplikat nazwy kategorii nie został zablokowany.");
      }

      // 3. Edycja kategorii
      await updateOrderCategoryCore(ctx, {
        id: cat1Id,
        name: catName1Renamed,
        color: "#34d399",
      });
      const cat1Updated = await ctx.db.get(cat1Id);
      if (!cat1Updated || cat1Updated.name !== catName1Renamed || cat1Updated.color !== "#34d399") {
        throw new Error("Edycja kategorii nie zapisała nowych danych.");
      }

      // 4. Powiązanie dostawców od strony kategorii (setOrderCategorySuppliersCore)
      const now = Date.now();
      supplierId = await ctx.db.insert("suppliers", {
        nip: "5260250995",
        nipNormalized: `test${uniqueSuffix}a`,
        name: `TEST_Dostawca_A_${uniqueSuffix}`,
        orderCategoryIds: [cat2Id],
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
      supplier2Id = await ctx.db.insert("suppliers", {
        nip: "5260250995",
        nipNormalized: `test${uniqueSuffix}b`,
        name: `TEST_Dostawca_B_${uniqueSuffix}`,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });

      await setOrderCategorySuppliersCore(ctx, cat1Id, [supplierId, supplier2Id]);

      const supplierABefore = await ctx.db.get(supplierId);
      const supplierBBefore = await ctx.db.get(supplier2Id);
      if (
        !supplierABefore?.orderCategoryIds?.includes(cat1Id) ||
        !supplierABefore?.orderCategoryIds?.includes(cat2Id) ||
        !supplierBBefore?.orderCategoryIds?.includes(cat1Id)
      ) {
        throw new Error("setOrderCategorySuppliersCore nie przypiął kategorii do obu dostawców.");
      }

      // Odpięcie dostawcy B przez setOrderCategorySuppliersCore
      await setOrderCategorySuppliersCore(ctx, cat1Id, [supplierId]);
      const supplierBAfterUnlink = await ctx.db.get(supplier2Id);
      if (supplierBAfterUnlink?.orderCategoryIds?.includes(cat1Id)) {
        throw new Error("setOrderCategorySuppliersCore nie odpiął dostawcy B.");
      }

      // 5. Usunięcie kategorii 1 -> automatyczne odpięcie od dostawcy A
      const removeRes = await removeOrderCategoryCore(ctx, cat1Id);
      cat1Id = null;

      if (removeRes.unlinkedSuppliers < 1) {
        throw new Error("Usunięcie kategorii nie odpięło jej od powiązanego dostawcy.");
      }

      const supplierAfter = await ctx.db.get(supplierId);
      if (
        !supplierAfter ||
        !supplierAfter.orderCategoryIds ||
        supplierAfter.orderCategoryIds.length !== 1 ||
        supplierAfter.orderCategoryIds[0] !== cat2Id
      ) {
        throw new Error("Po usunięciu kategorii 1 u dostawcy A powinna zostać wyłącznie kategoria 2.");
      }

      return {
        ok: true,
        checks: [
          "createOrderCategoryCore",
          "duplicateNameBlocked",
          "updateOrderCategoryCore",
          "setOrderCategorySuppliersCoreLinkAndUnlink",
          "removeOrderCategoryAutoUnlink",
        ],
      };
    } finally {
      // Sprzątanie testowych danych
      if (supplierId) {
        await ctx.db.delete(supplierId);
      }
      if (supplier2Id) {
        await ctx.db.delete(supplier2Id);
      }
      if (cat1Id) {
        await ctx.db.delete(cat1Id);
      }
      if (cat2Id) {
        await ctx.db.delete(cat2Id);
      }
    }
  },
});
