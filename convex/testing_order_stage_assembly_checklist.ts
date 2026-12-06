import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  createOrderProductionStageCore,
  removeOrderProductionStageCore,
} from "./orderProductionStages";
import {
  addBatchStageAssemblyChecklistCore,
  addStageAssemblyChecklistItemCore,
  removeStageAssemblyChecklistItemCore,
  updateStageAssemblyChecklistItemCore,
} from "./orderStageAssemblyChecklist";

export const _runOrderStageAssemblyChecklistTest = internalMutation({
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
      name: "Test Montaż Admin",
      email: `montaz-${tag}@example.com`,
      roleId: superRole!._id,
      isActive: true,
    });

    const orderId = await ctx.db.insert("orders", {
      orderNumber: `__TEST-MONT-${tag}`,
      status: "produkcja",
      clientName: "Klient Testowy Montaż",
      valueNetto: 3000,
      valueVat: 690,
      valueBrutto: 3690,
      vatRate: 23,
      items: [
        { lp: 1, description: "Okno A", quantity: 1, unit: "szt.", priceNetto: 1500, valueNetto: 1500 },
        { lp: 2, description: "Drzwi B", quantity: 1, unit: "szt.", priceNetto: 1500, valueNetto: 1500 },
      ],
      createdAt: now,
    });

    try {
      const stageId = await createOrderProductionStageCore(
        ctx,
        { orderId, name: "Etap 1", itemLps: [1, 2] },
        userId
      );

      // 1. Add single item
      const item1Id = await addStageAssemblyChecklistItemCore(ctx, {
        orderId,
        stageId,
        label: "Piany i silikony",
        quantity: 6,
        unit: "szt.",
      });

      // 2. Batch add presets (duplicate "Piany i silikony" should be skipped)
      const batchIds = await addBatchStageAssemblyChecklistCore(ctx, {
        orderId,
        stageId,
        labels: ["Piany i silikony", "Kotwy / śruby", "Przyssawki / manipulator"],
      });
      if (batchIds.length !== 2) {
        throw new Error(`Oczekiwano 2 nowych pozycji z batcha (duplikat pominięty), otrzymano ${batchIds.length}.`);
      }

      // 3. Toggle checked & update quantity
      await updateStageAssemblyChecklistItemCore(ctx, {
        id: item1Id,
        checked: true,
        quantity: 8,
      });

      const updated = await ctx.db.get(item1Id);
      if (updated?.checked !== true || updated.quantity !== 8) {
        throw new Error("Aktualizacja pozycji checklisty montażowej nie powiodła się.");
      }

      // 4. Remove one item
      await removeStageAssemblyChecklistItemCore(ctx, { id: batchIds[0] });
      const remaining = await ctx.db
        .query("orderStageAssemblyChecklistItems")
        .withIndex("by_stage", (q) => q.eq("stageId", stageId))
        .collect();
      if (remaining.length !== 2) {
        throw new Error(`Oczekiwano 2 pozostałych pozycji, znaleziono ${remaining.length}.`);
      }

      // 5. Cascade delete when stage is removed
      await removeOrderProductionStageCore(ctx, { id: stageId }, userId);
      const afterCascade = await ctx.db
        .query("orderStageAssemblyChecklistItems")
        .withIndex("by_stage", (q) => q.eq("stageId", stageId))
        .collect();
      if (afterCascade.length !== 0) {
        throw new Error("Pozycje checklisty montażowej nie zostały usunięte kaskadowo po usunięciu etapu.");
      }

      return { ok: true };
    } finally {
      const leftover = await ctx.db
        .query("orderStageAssemblyChecklistItems")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const it of leftover) await ctx.db.delete(it._id);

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
      if (createdSuperRoleId) await ctx.db.delete(createdSuperRoleId);
    }
  },
});

export const runVerification = internalAction({
  args: {},
  handler: async (ctx): Promise<{ ok: boolean }> => {
    const tag = `${Date.now()}`;
    return await ctx.runMutation(
      internal.testing_order_stage_assembly_checklist._runOrderStageAssemblyChecklistTest,
      { tag }
    );
  },
});
