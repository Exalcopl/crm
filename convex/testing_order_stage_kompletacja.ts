import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  createOrderProductionStageCore,
  removeOrderProductionStageCore,
} from "./orderProductionStages";
import {
  addStageKompletacjaItemCore,
  updateStageKompletacjaItemCore,
  removeStageKompletacjaItemCore,
} from "./orderStageKompletacja";
import { removeOrderItemCore } from "./orders";

export const _runOrderStageKompletacjaTest = internalMutation({
  args: { tag: v.string() },
  handler: async (ctx, { tag }) => {
    const now = Date.now();

    let superRole = await ctx.db
      .query("roles")
      .withIndex("by_name", (q) => q.eq("name", "super_admin"))
      .first();
    let createdSuperRoleId: Id<"roles"> | null = null;
    if (!superRole) {
      createdSuperRoleId = await ctx.db.insert("roles", {
        name: "super_admin",
        displayName: "Super Admin",
        isSystem: true,
      });
      superRole = await ctx.db.get(createdSuperRoleId);
    }

    const userId = await ctx.db.insert("users", {
      name: "Test Kompletacja Admin",
      email: `kompl-${tag}@example.com`,
      roleId: superRole!._id,
      isActive: true,
    });

    const orderId = await ctx.db.insert("orders", {
      orderNumber: `__TEST-KOMP-${tag}`,
      status: "kompletacja",
      clientName: "Klient Testowy Kompletacja",
      valueNetto: 2000,
      valueVat: 460,
      valueBrutto: 2460,
      vatRate: 23,
      items: [
        { lp: 1, description: "Okno A", quantity: 1, unit: "szt.", priceNetto: 1000, valueNetto: 1000 },
        { lp: 2, description: "Okno B", quantity: 1, unit: "szt.", priceNetto: 1000, valueNetto: 1000 },
      ],
      createdAt: now,
    });

    try {
      const stageId = await createOrderProductionStageCore(
        ctx,
        { orderId, name: "Etap 1", itemLps: [1, 2] },
        userId
      );

      // 1. Add custom kompletacja items to lp=1 & lp=2
      const item1Id = await addStageKompletacjaItemCore(
        ctx,
        {
          orderId,
          stageId,
          itemLp: 1,
          name: "Szyba 4TM",
          quantity: 2,
          unit: "szt.",
        },
        userId
      );
      const item2aId = await addStageKompletacjaItemCore(
        ctx,
        { orderId, stageId, itemLp: 2, name: "Profile", quantity: 1, unit: "kpl." },
        userId
      );
      await addStageKompletacjaItemCore(
        ctx,
        { orderId, stageId, itemLp: 2, name: "Okucia", quantity: 1, unit: "kpl." },
        userId
      );
      await addStageKompletacjaItemCore(
        ctx,
        { orderId, stageId, itemLp: 2, name: "Uszczelki", quantity: 1, unit: "kpl." },
        userId
      );
      await addStageKompletacjaItemCore(
        ctx,
        { orderId, stageId, itemLp: 2, name: "Szyba", quantity: 1, unit: "szt." },
        userId
      );

      // 2. Update status and quantity
      await updateStageKompletacjaItemCore(
        ctx,
        { id: item1Id, status: "ready", quantity: 3, notes: "Na magazynie" },
        userId
      );
      const updatedItem = await ctx.db.get(item1Id);
      if (updatedItem?.status !== "ready" || updatedItem.quantity !== 3 || updatedItem.notes !== "Na magazynie") {
        throw new Error("Niepoprawna aktualizacja elementu kompletacji.");
      }

      // 3. Remove one item
      await removeStageKompletacjaItemCore(ctx, { id: item2aId }, userId);
      let stageItems = await ctx.db
        .query("orderStageKompletacjaItems")
        .withIndex("by_stage", (q) => q.eq("stageId", stageId))
        .collect();
      if (stageItems.length !== 4) {
        throw new Error(`Oczekiwano 4 elementów w etapie po usunięciu jednego, otrzymano ${stageItems.length}`);
      }

      // 4. Remove order item lp=1 -> lp=1 kompletacja removed, lp=2 renumbered to lp=1
      await removeOrderItemCore(ctx, { id: orderId, lp: 1 }, userId);
      stageItems = await ctx.db
        .query("orderStageKompletacjaItems")
        .withIndex("by_stage", (q) => q.eq("stageId", stageId))
        .collect();
      if (stageItems.length !== 3 || stageItems.some((it) => it.itemLp !== 1)) {
        throw new Error("Elementy kompletacji nie zsynchronizowały się po usunięciu pozycji zlecenia.");
      }

      // 5. Remove stage -> all kompletacja items removed
      await removeOrderProductionStageCore(ctx, { id: stageId }, userId);
      const remaining = await ctx.db
        .query("orderStageKompletacjaItems")
        .withIndex("by_stage", (q) => q.eq("stageId", stageId))
        .collect();
      if (remaining.length !== 0) {
        throw new Error("Elementy kompletacji powinny zostać usunięte razem z etapem.");
      }

      return { ok: true };
    } finally {
      const kItems = await ctx.db
        .query("orderStageKompletacjaItems")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const k of kItems) await ctx.db.delete(k._id);

      const stages = await ctx.db
        .query("orderProductionStages")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const s of stages) await ctx.db.delete(s._id);

      const activities = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const a of activities) await ctx.db.delete(a._id);

      await ctx.db.delete(orderId);
      await ctx.db.delete(userId);
      if (createdSuperRoleId) {
        await ctx.db.delete(createdSuperRoleId);
      }
    }
  },
});

export const runVerification = internalAction({
  args: {},
  handler: async (ctx): Promise<{ ok: boolean }> => {
    const tag = `${Date.now()}`;
    return await ctx.runMutation(
      internal.testing_order_stage_kompletacja._runOrderStageKompletacjaTest,
      { tag }
    );
  },
});
