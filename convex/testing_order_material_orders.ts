import { mutation } from "./_generated/server";
import {
  addItemCore,
  createManualCore,
  removeCore,
  removeItemCore,
  toggleItemPickedUpCore,
  toggleOrderPickedUpCore,
  upsertFromOcrCore,
} from "./orderMaterialOrders";

export const verifyOrderMaterialOrders = mutation({
  args: {},
  handler: async (ctx) => {
    const orderId = await ctx.db.insert("orders", {
      orderNumber: `TEST-MAT-ORD-${Date.now()}`,
      status: "nowe",
      projectType: ["Stolarka aluminiowa"],
      valueNetto: 10000,
      valueVat: 2300,
      valueBrutto: 12300,
      vatRate: 23,
      items: [],
      clientName: "Klient Testowy Material Orders",
      createdAt: Date.now(),
    });

    try {
      // 1. Insert via upsertFromOcrCore
      const first = await upsertFromOcrCore(ctx, {
        orderId,
        fileItemId: "sp-file-test-001",
        fileName: "ZM_GLASS_0007.pdf",
        orderNumber: "ZM_GLASS 0007/12/2026/SGG Lubartów",
        documentDate: "07.12.2026",
        supplierName: "SGG Lubartów",
        materialName: "33.1/14Ar/33.1TM ramka Ciepła Czarna",
        thicknessLabel: "24 mm",
        items: [
          {
            lp: 1,
            widthMm: 804,
            heightMm: 1876,
            quantity: 1,
            areaUnitM2: 1.51,
            areaTotalM2: 1.51,
            weightTotalKg: 46.13,
            pricePerM2: 290,
            pricePerUnit: 437.41,
            priceTotal: 437.41,
            glassPosition: "ST-260806724-produkcja:1:2",
          },
          {
            lp: 2,
            widthMm: 855,
            heightMm: 1802,
            quantity: 2,
            areaUnitM2: 1.54,
            areaTotalM2: 3.08,
            weightTotalKg: 94.23,
            pricePerM2: 290,
            pricePerUnit: 446.81,
            priceTotal: 893.61,
            glassPosition: "ST-260806724-produkcja:1:4",
          },
        ],
      });

      const doc1 = await ctx.db.get(first.id);
      if (!doc1 || doc1.items.length !== 2 || doc1.totals.priceTotal !== 1331.02) {
        throw new Error("Niepoprawny zapis lub suma orderMaterialOrders po pierwszym OCR.");
      }
      if (doc1.pickedUp !== false) {
        throw new Error("Nowe zamówienie nie powinno być oznaczone jako pickedUp=true.");
      }

      // 2. Toggle single item pickedUp -> order remains pickedUp=false
      await toggleItemPickedUpCore(ctx, { id: first.id, lp: 1 });
      const doc2 = await ctx.db.get(first.id);
      if (
        !doc2 ||
        doc2.items[0].pickedUp !== true ||
        doc2.items[1].pickedUp !== false ||
        doc2.pickedUp !== false
      ) {
        throw new Error("Przełączenie pojedynczej pozycji nie zadziałało poprawnie.");
      }

      // 3. Re-upsert same fileItemId -> no duplicate, pickedUp on lp=1 preserved
      const second = await upsertFromOcrCore(ctx, {
        orderId,
        fileItemId: "sp-file-test-001",
        fileName: "ZM_GLASS_0007.pdf",
        orderNumber: "ZM_GLASS 0007/12/2026/SGG Lubartów",
        documentDate: "07.12.2026",
        supplierName: "SGG Lubartów",
        materialName: "33.1/14Ar/33.1TM ramka Ciepła Czarna",
        thicknessLabel: "24 mm",
        items: [
          {
            lp: 1,
            widthMm: 804,
            heightMm: 1876,
            quantity: 1,
            areaUnitM2: 1.51,
            areaTotalM2: 1.51,
            weightTotalKg: 46.13,
            pricePerM2: 290,
            pricePerUnit: 437.41,
            priceTotal: 437.41,
            glassPosition: "ST-260806724-produkcja:1:2",
          },
          {
            lp: 2,
            widthMm: 855,
            heightMm: 1802,
            quantity: 2,
            areaUnitM2: 1.54,
            areaTotalM2: 3.08,
            weightTotalKg: 94.23,
            pricePerM2: 290,
            pricePerUnit: 446.81,
            priceTotal: 893.61,
            glassPosition: "ST-260806724-produkcja:1:4",
          },
        ],
      });

      if (!second.updated || second.id !== first.id) {
        throw new Error("Ponowny OCR tego samego fileItemId powinien zaktualizować istniejący rekord.");
      }
      const doc3 = await ctx.db.get(first.id);
      if (!doc3 || doc3.items[0].pickedUp !== true || doc3.items[1].pickedUp !== false) {
        throw new Error("Ponowny OCR nie zachował statusu pickedUp dla istniejących pozycji.");
      }

      // 4. Bulk toggle order pickedUp=true -> all items become pickedUp=true
      await toggleOrderPickedUpCore(ctx, { id: first.id, pickedUp: true });
      const doc4 = await ctx.db.get(first.id);
      if (!doc4 || !doc4.pickedUp || !doc4.items.every((it) => it.pickedUp)) {
        throw new Error("Zbiorcze oznaczenie Odebrano nie zaktualizowało wszystkich pozycji.");
      }

      // 5. Remove OCR order
      await removeCore(ctx, { id: first.id });
      const deleted = await ctx.db.get(first.id);
      if (deleted !== null) {
        throw new Error("Usunięcie zamówienia nie powiodło się.");
      }

      // 6. Manual order creation + addItem (unique items without glassPosition/dimensions) + removeItem
      const manualId = await createManualCore(
        ctx,
        {
          orderId,
          materialName: "Dodatki montażowe i usługi",
          supplierName: "Dostawca Własny",
        },
        null
      );
      const lp1 = await addItemCore(ctx, {
        id: manualId,
        description: "Obróbka blacharska niestandardowa RAL 7016",
        unit: "kpl.",
        quantity: 2,
        pricePerUnit: 300,
        priceTotal: 600,
      });
      const lp2 = await addItemCore(ctx, {
        id: manualId,
        description: "Usługa transportu HDS",
        unit: "usł.",
        quantity: 1,
        pricePerUnit: 150,
        priceTotal: 150,
      });

      const manualDoc = await ctx.db.get(manualId);
      if (
        !manualDoc ||
        manualDoc.sourceType !== "manual" ||
        lp1 !== 1 ||
        lp2 !== 2 ||
        manualDoc.items.length !== 2 ||
        manualDoc.items[0].description !== "Obróbka blacharska niestandardowa RAL 7016" ||
        manualDoc.items[0].unit !== "kpl." ||
        manualDoc.items[0].glassPosition !== undefined ||
        manualDoc.totals.quantity !== 3 ||
        manualDoc.totals.areaTotalM2 !== 0 ||
        manualDoc.totals.priceTotal !== 750
      ) {
        throw new Error("Ręczne dodanie zamówienia lub unikalnej pozycji nie zapisało się poprawnie.");
      }

      await removeItemCore(ctx, { id: manualId, lp: 1 });
      const manualAfterRemove = await ctx.db.get(manualId);
      if (
        !manualAfterRemove ||
        manualAfterRemove.items.length !== 1 ||
        manualAfterRemove.totals.priceTotal !== 150
      ) {
        throw new Error("Usunięcie pozycji nie zaktualizowało poprawnie sum.");
      }

      await removeCore(ctx, { id: manualId });

      return { ok: true, message: "Wszystkie asercje orderMaterialOrders przeszły pomyślnie." };
    } finally {
      // Clean up temporary records
      const leftOrders = await ctx.db
        .query("orderMaterialOrders")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const m of leftOrders) {
        await ctx.db.delete(m._id);
      }
      const acts = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const a of acts) {
        await ctx.db.delete(a._id);
      }
      await ctx.db.delete(orderId);
    }
  },
});
