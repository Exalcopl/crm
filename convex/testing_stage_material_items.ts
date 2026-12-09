import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  createOrderProductionStageCore,
  removeOrderProductionStageCore,
  setStageMaterialOrderItemsCore,
  unlinkMaterialOrderItemCore,
  listMaterialItemsByOrderCore,
} from "./orderProductionStages";
import {
  createManualCore,
  addItemCore,
  removeItemCore,
  removeCore,
} from "./orderMaterialOrders";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

export const _runStageMaterialItemsTest = internalMutation({
  args: { tag: v.string() },
  handler: async (ctx, { tag }) => {
    const now = Date.now();
    const userId = await ctx.db.insert("users", {
      name: "Test Stage Material Items",
      email: `stage-mat-${tag}@example.com`,
      isActive: true,
    });

    const mkOrder = (suffix: string) =>
      ctx.db.insert("orders", {
        orderNumber: `__TEST-STAGE-MAT-${suffix}-${tag}`,
        status: "nowe",
        clientName: "Klient Testowy",
        valueNetto: 1000,
        valueVat: 230,
        valueBrutto: 1230,
        vatRate: 23,
        items: [
          { lp: 1, description: "Pozycja 1", quantity: 1, unit: "szt.", priceNetto: 500, valueNetto: 500 },
          { lp: 2, description: "Pozycja 2", quantity: 1, unit: "szt.", priceNetto: 500, valueNetto: 500 },
        ],
        createdAt: now,
      });

    const orderId = await mkOrder("A");
    const otherOrderId = await mkOrder("B");
    const orderIds: Id<"orders">[] = [orderId, otherOrderId];

    try {
      const stage1 = (await createOrderProductionStageCore(
        ctx,
        { orderId, name: "Etap 1", itemLps: [1] },
        userId
      )) as Id<"orderProductionStages">;
      const stage2 = (await createOrderProductionStageCore(
        ctx,
        { orderId, name: "Etap 2", itemLps: [2] },
        userId
      )) as Id<"orderProductionStages">;

      const moA = await createManualCore(
        ctx,
        { orderId, materialName: "Szkło", supplierName: "Dostawca A" },
        userId
      );
      await addItemCore(ctx, { id: moA, description: "Szyba 1", quantity: 2, priceTotal: 100 });
      await addItemCore(ctx, { id: moA, description: "Szyba 2", quantity: 1, priceTotal: 50 });
      const moB = await createManualCore(
        ctx,
        { orderId, materialName: "Okucia", supplierName: "Dostawca B" },
        userId
      );
      await addItemCore(ctx, { id: moB, description: "Zawias", quantity: 4, priceTotal: 40 });
      const moOther = await createManualCore(
        ctx,
        { orderId: otherOrderId, materialName: "Obce", supplierName: "X" },
        userId
      );
      await addItemCore(ctx, { id: moOther, description: "Obca", quantity: 1, priceTotal: 1 });

      // 1. Zapis i odczyt
      await setStageMaterialOrderItemsCore(
        ctx,
        {
          id: stage1,
          items: [
            { materialOrderId: moA, lp: 1 },
            { materialOrderId: moA, lp: 2 },
            { materialOrderId: moA, lp: 1 }, // duplikat
          ],
        },
        userId
      );
      let s1 = await ctx.db.get(stage1);
      assert(s1?.materialOrderItems?.length === 2, "stage1 should have 2 refs (deduped)");
      let listed = await listMaterialItemsByOrderCore(ctx, orderId);
      const l1 = listed.find((x) => x.stageId === stage1)!;
      assert(l1.items.length === 2, "list should resolve 2 items for stage1");
      assert(l1.items[0]!.supplierName === "Dostawca A", "resolved supplierName");
      assert(l1.items.some((i) => i.description === "Szyba 1" && i.quantity === 2), "resolved desc/qty");
      assert(l1.items.every((i) => i.pickupStatus === "oczekuje"), "pickup status oczekuje");

      // 2. Przeniesienie do Etapu 2 (1 pozycja → 1 etap)
      await setStageMaterialOrderItemsCore(
        ctx,
        { id: stage2, items: [{ materialOrderId: moA, lp: 2 }, { materialOrderId: moB, lp: 1 }] },
        userId
      );
      s1 = await ctx.db.get(stage1);
      const s2 = await ctx.db.get(stage2);
      assert(s1?.materialOrderItems?.length === 1, "moA:2 moved out of stage1");
      assert(s1!.materialOrderItems![0]!.lp === 1, "stage1 keeps moA:1");
      assert(s2?.materialOrderItems?.length === 2, "stage2 has 2 refs");

      // 3. Walidacja: obce zlecenie, nieistniejąca pozycja
      let threw = false;
      try {
        await setStageMaterialOrderItemsCore(
          ctx,
          { id: stage1, items: [{ materialOrderId: moOther, lp: 1 }] },
          userId
        );
      } catch {
        threw = true;
      }
      assert(threw, "should reject material order from another order");
      threw = false;
      try {
        await setStageMaterialOrderItemsCore(
          ctx,
          { id: stage1, items: [{ materialOrderId: moA, lp: 99 }] },
          userId
        );
      } catch {
        threw = true;
      }
      assert(threw, "should reject non-existing lp");

      // 4. Odpięcie
      await unlinkMaterialOrderItemCore(ctx, { id: stage2, materialOrderId: moB, lp: 1 });
      const s2b = await ctx.db.get(stage2);
      assert(s2b?.materialOrderItems?.length === 1, "unlink removes ref");

      // 5. Usunięcie pozycji zamówienia czyści referencję
      await removeItemCore(ctx, { id: moA, lp: 2 });
      const s2c = await ctx.db.get(stage2);
      assert((s2c?.materialOrderItems ?? []).length === 0, "removeItem cleans stage refs");

      // 6. Usunięcie zamówienia czyści referencje
      await removeCore(ctx, { id: moA });
      const s1c = await ctx.db.get(stage1);
      assert((s1c?.materialOrderItems ?? []).length === 0, "remove material order cleans refs");

      // 7. Usunięcie etapu nie rusza zamówień
      await setStageMaterialOrderItemsCore(
        ctx,
        { id: stage1, items: [{ materialOrderId: moB, lp: 1 }] },
        userId
      );
      await removeOrderProductionStageCore(ctx, { id: stage1 }, userId);
      const moBAfter = await ctx.db.get(moB);
      assert(moBAfter && moBAfter.items.length === 1, "material order intact after stage removal");
      listed = await listMaterialItemsByOrderCore(ctx, orderId);
      assert(listed.length === 1, "only stage2 remains");

      return { ok: true };
    } finally {
      for (const oid of orderIds) {
        for (const table of ["orderProductionStages", "orderMaterialOrders", "orderActivity"] as const) {
          const docs = await ctx.db
            .query(table)
            .withIndex("by_order", (q) => q.eq("orderId", oid))
            .collect();
          for (const d of docs) await ctx.db.delete(d._id);
        }
        await ctx.db.delete(oid);
      }
      await ctx.db.delete(userId);
    }
  },
});

export const runVerification = internalAction({
  args: {},
  handler: async (ctx): Promise<{ ok: boolean }> => {
    const tag = `${Date.now()}`;
    return await ctx.runMutation(
      internal.testing_stage_material_items._runStageMaterialItemsTest,
      { tag }
    );
  },
});
