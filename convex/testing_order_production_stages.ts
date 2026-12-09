import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  createOrderProductionStageCore,
  renameOrderProductionStageCore,
  assignItemsToStageCore,
  unassignItemFromStageCore,
  updateOrderProductionStageDatesCore,
  updateOrderProductionStagePhaseDatesCore,
  moveItemsToStageCore,
  reorderOrderProductionStagesCore,
  removeOrderProductionStageCore,
  toggleProducedItemCore,
  setAllProducedCore,
} from "./orderProductionStages";
import { removeOrderItemCore } from "./orders";

export const _runOrderProductionStagesTest = internalMutation({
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
      name: "Test Stages Admin",
      email: `stages-${tag}@example.com`,
      roleId: superRole!._id,
      isActive: true,
    });

    const orderId = await ctx.db.insert("orders", {
      orderNumber: `__TEST-STAGES-${tag}`,
      status: "nowe",
      clientName: "Klient Testowy Etapy",
      valueNetto: 3000,
      valueVat: 690,
      valueBrutto: 3690,
      vatRate: 23,
      items: [
        { lp: 1, description: "Pozycja 1", quantity: 1, unit: "szt.", priceNetto: 1000, valueNetto: 1000 },
        { lp: 2, description: "Pozycja 2", quantity: 1, unit: "szt.", priceNetto: 1000, valueNetto: 1000 },
        { lp: 3, description: "Pozycja 3", quantity: 1, unit: "szt.", priceNetto: 1000, valueNetto: 1000 },
      ],
      createdAt: now,
    });

    try {
      // 1. Create two stages
      const stage1Id = await createOrderProductionStageCore(
        ctx,
        { orderId, name: "Etap 1 — Parter", itemLps: [1, 2] },
        userId
      );
      const stage2Id = await createOrderProductionStageCore(
        ctx,
        { orderId, name: "Etap 2 — Piętro", itemLps: [3] },
        userId
      );

      let stage1 = await ctx.db.get(stage1Id);
      let stage2 = await ctx.db.get(stage2Id);
      if (JSON.stringify(stage1?.itemLps) !== "[1,2]") {
        throw new Error(`Nieoczekiwane pozycje etapu 1: ${JSON.stringify(stage1?.itemLps)}`);
      }
      if (JSON.stringify(stage2?.itemLps) !== "[3]") {
        throw new Error(`Nieoczekiwane pozycje etapu 2: ${JSON.stringify(stage2?.itemLps)}`);
      }

      // 2. Move item 2 to stage 2 (1:1 auto-detach from stage 1)
      await assignItemsToStageCore(ctx, { id: stage2Id, itemLps: [2, 3] }, userId);
      stage1 = await ctx.db.get(stage1Id);
      stage2 = await ctx.db.get(stage2Id);
      if (JSON.stringify(stage1?.itemLps) !== "[1]") {
        throw new Error(`Pozycja 2 powinna zostać odpięta od etapu 1: ${JSON.stringify(stage1?.itemLps)}`);
      }
      if (JSON.stringify(stage2?.itemLps) !== "[2,3]") {
        throw new Error(`Etap 2 powinien mieć pozycje [2,3]: ${JSON.stringify(stage2?.itemLps)}`);
      }

      // 3. Rename & set/clear dates
      await renameOrderProductionStageCore(ctx, { id: stage1Id, name: "Etap 1 — Fundament" }, userId);
      await updateOrderProductionStageDatesCore(
        ctx,
        { id: stage1Id, startDate: "2026-12-10", endDate: "2026-12-15" },
        userId
      );
      stage1 = await ctx.db.get(stage1Id);
      if (stage1?.name !== "Etap 1 — Fundament" || stage1.startDate !== "2026-12-10" || stage1.endDate !== "2026-12-15") {
        throw new Error("Niepoprawna zmiana nazwy lub zapis dat etapu 1.");
      }

      await updateOrderProductionStageDatesCore(ctx, { id: stage1Id }, userId);
      stage1 = await ctx.db.get(stage1Id);
      if (stage1?.startDate !== undefined || stage1?.endDate !== undefined) {
        throw new Error("Daty etapu powinny zostać wyczyszczone.");
      }

      // 3b. Set and clear all 5 phases on stage 1
      await updateOrderProductionStagePhaseDatesCore(
        ctx,
        {
          id: stage1Id,
          kompletacjaStartDate: "2026-12-01",
          kompletacjaEndDate: "2026-12-03",
          productionStartDate: "2026-12-04",
          productionEndDate: "2026-12-08",
          readyForReleaseStartDate: "2026-12-09",
          readyForReleaseEndDate: "2026-12-10",
          deliveryDate: "2026-12-11",
          assemblyStartDate: "2026-12-12",
          assemblyEndDate: "2026-12-14",
        },
        userId
      );
      stage1 = await ctx.db.get(stage1Id);
      if (
        stage1?.kompletacjaStartDate !== "2026-12-01" ||
        stage1?.productionEndDate !== "2026-12-08" ||
        stage1?.readyForReleaseStartDate !== "2026-12-09" ||
        stage1?.deliveryDate !== "2026-12-11" ||
        stage1?.assemblyEndDate !== "2026-12-14"
      ) {
        throw new Error("Niepoprawny zapis 5 faz etapu pozycji.");
      }

      await updateOrderProductionStagePhaseDatesCore(
        ctx,
        {
          id: stage1Id,
          kompletacjaStartDate: null,
          kompletacjaEndDate: null,
          deliveryDate: null,
        },
        userId
      );
      stage1 = await ctx.db.get(stage1Id);
      if (stage1?.kompletacjaStartDate !== undefined || stage1?.deliveryDate !== undefined) {
        throw new Error("Wybrane fazy etapu powinny zostać wyczyszczone.");
      }
      if (stage1?.productionStartDate !== "2026-12-04") {
        throw new Error("Pozostałe fazy etapu nie powinny zostać nadpisane.");
      }

      // 4. Remove order item lp=1 and verify renumbering in stage 2 ([2,3] -> [1,2])
      await removeOrderItemCore(ctx, { id: orderId, lp: 1 }, userId);
      stage1 = await ctx.db.get(stage1Id);
      stage2 = await ctx.db.get(stage2Id);
      if (JSON.stringify(stage1?.itemLps) !== "[]") {
        throw new Error(`Etap 1 powinien być pusty po usunięciu Lp.1: ${JSON.stringify(stage1?.itemLps)}`);
      }
      if (JSON.stringify(stage2?.itemLps) !== "[1,2]") {
        throw new Error(`Etap 2 powinien mieć przenumerowane pozycje [1,2]: ${JSON.stringify(stage2?.itemLps)}`);
      }

      // 5. Move items between stages & backlog + reorder stages
      await moveItemsToStageCore(
        ctx,
        { orderId, targetStageId: stage1Id, itemLps: [1, 2] },
        userId
      );
      stage1 = await ctx.db.get(stage1Id);
      stage2 = await ctx.db.get(stage2Id);
      if (JSON.stringify(stage1?.itemLps) !== "[1,2]" || JSON.stringify(stage2?.itemLps) !== "[]") {
        throw new Error("moveItemsToStageCore powinien przenieść [1,2] do etapu 1.");
      }

      await moveItemsToStageCore(
        ctx,
        { orderId, targetStageId: null, itemLps: [1] },
        userId
      );
      stage1 = await ctx.db.get(stage1Id);
      if (JSON.stringify(stage1?.itemLps) !== "[2]") {
        throw new Error("moveItemsToStageCore z null powinien przenieść pozycję 1 do backlogu.");
      }

      await reorderOrderProductionStagesCore(
        ctx,
        { orderId, orderedStageIds: [stage2Id, stage1Id] },
        userId
      );
      stage1 = await ctx.db.get(stage1Id);
      stage2 = await ctx.db.get(stage2Id);
      if (stage2?.order !== 0 || stage1?.order !== 1) {
        throw new Error("reorderOrderProductionStagesCore nie zaktualizował kolejności etapów.");
      }

      // 6. Unassign item & remove stages
      await unassignItemFromStageCore(ctx, { orderId, lp: 2 }, userId);
      stage1 = await ctx.db.get(stage1Id);
      if (JSON.stringify(stage1?.itemLps) !== "[]") {
        throw new Error(`Etap 1 powinien być pusty po odpięciu Lp.2: ${JSON.stringify(stage1?.itemLps)}`);
      }

      await removeOrderProductionStageCore(ctx, { id: stage1Id }, userId);
      await removeOrderProductionStageCore(ctx, { id: stage2Id }, userId);

      const remainingStages = await ctx.db
        .query("orderProductionStages")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      if (remainingStages.length !== 0) {
        throw new Error("Wszystkie etapy powinny zostać usunięte.");
      }

      // 7. Auto-naming when creating stages without providing `name`: ETAP 1, ETAP 2, ETAP 3
      const auto1Id = await createOrderProductionStageCore(
        ctx,
        { orderId, itemLps: [] },
        userId
      );
      const auto2Id = await createOrderProductionStageCore(
        ctx,
        { orderId, itemLps: [] },
        userId
      );
      const auto1 = await ctx.db.get(auto1Id);
      const auto2 = await ctx.db.get(auto2Id);
      if (auto1?.name !== "ETAP 1" || auto2?.name !== "ETAP 2") {
        throw new Error(
          `Niepoprawne automatyczne nazewnictwo etapów: "${auto1?.name}", "${auto2?.name}" (oczekiwano "ETAP 1", "ETAP 2")`
        );
      }

      // Removing ETAP 1 while ETAP 2 exists should still create ETAP 3 next (not duplicate ETAP 2)
      await removeOrderProductionStageCore(ctx, { id: auto1Id }, userId);
      const auto3Id = await createOrderProductionStageCore(
        ctx,
        { orderId, itemLps: [] },
        userId
      );
      const auto3 = await ctx.db.get(auto3Id);
      if (auto3?.name !== "ETAP 3") {
        throw new Error(
          `Kolejny automatyczny etap po usunięciu ETAP 1 powinien nazywać się "ETAP 3", otrzymano "${auto3?.name}"`
        );
      }
      await removeOrderProductionStageCore(ctx, { id: auto2Id }, userId);
      await removeOrderProductionStageCore(ctx, { id: auto3Id }, userId);

      // 8. Verification of per-stage producedItemLps tracking & syncing
      const prodStageAId = await createOrderProductionStageCore(
        ctx,
        { orderId, name: "ETAP PROD A", itemLps: [1, 2] },
        userId
      );
      const prodStageBId = await createOrderProductionStageCore(
        ctx,
        { orderId, name: "ETAP PROD B", itemLps: [] },
        userId
      );

      await toggleProducedItemCore(ctx, { id: prodStageAId, lp: 1, produced: true }, userId);
      let prodStageA = await ctx.db.get(prodStageAId);
      if (JSON.stringify(prodStageA?.producedItemLps) !== "[1]") {
        throw new Error(
          `Expected producedItemLps [1] after toggle true, got ${JSON.stringify(prodStageA?.producedItemLps)}`
        );
      }

      let threwOnMissingLp = false;
      try {
        await toggleProducedItemCore(ctx, { id: prodStageAId, lp: 99, produced: true }, userId);
      } catch {
        threwOnMissingLp = true;
      }
      if (!threwOnMissingLp) {
        throw new Error("toggleProducedItemCore should reject lp not assigned to stage");
      }

      await toggleProducedItemCore(ctx, { id: prodStageAId, lp: 1, produced: false }, userId);
      prodStageA = await ctx.db.get(prodStageAId);
      if ((prodStageA?.producedItemLps?.length ?? 0) !== 0) {
        throw new Error(
          `Expected empty producedItemLps after uncheck, got ${JSON.stringify(prodStageA?.producedItemLps)}`
        );
      }

      await setAllProducedCore(ctx, { id: prodStageAId, produced: true }, userId);
      prodStageA = await ctx.db.get(prodStageAId);
      if (JSON.stringify(prodStageA?.producedItemLps) !== "[1,2]") {
        throw new Error(
          `Expected producedItemLps [1,2] after setAllProduced(true), got ${JSON.stringify(prodStageA?.producedItemLps)}`
        );
      }

      // Moving item 1 to prodStageB removes it from prodStageA.itemLps and prodStageA.producedItemLps
      await moveItemsToStageCore(
        ctx,
        { orderId, targetStageId: prodStageBId, itemLps: [1] },
        userId
      );
      prodStageA = await ctx.db.get(prodStageAId);
      if (
        JSON.stringify(prodStageA?.itemLps) !== "[2]" ||
        JSON.stringify(prodStageA?.producedItemLps) !== "[2]"
      ) {
        throw new Error(
          `Expected prodStageA itemLps=[2] and producedItemLps=[2] after move, got items=${JSON.stringify(prodStageA?.itemLps)}, produced=${JSON.stringify(prodStageA?.producedItemLps)}`
        );
      }

      // Removing order item lp=1 shifts lp=2 -> 1 in both itemLps and producedItemLps
      await removeOrderItemCore(ctx, { id: orderId, lp: 1 }, userId);
      prodStageA = await ctx.db.get(prodStageAId);
      if (
        JSON.stringify(prodStageA?.itemLps) !== "[1]" ||
        JSON.stringify(prodStageA?.producedItemLps) !== "[1]"
      ) {
        throw new Error(
          `Expected prodStageA remapped itemLps=[1] and producedItemLps=[1], got items=${JSON.stringify(prodStageA?.itemLps)}, produced=${JSON.stringify(prodStageA?.producedItemLps)}`
        );
      }

      await setAllProducedCore(ctx, { id: prodStageAId, produced: false }, userId);
      prodStageA = await ctx.db.get(prodStageAId);
      if ((prodStageA?.producedItemLps?.length ?? 0) !== 0) {
        throw new Error(
          `Expected empty producedItemLps after setAllProduced(false), got ${JSON.stringify(prodStageA?.producedItemLps)}`
        );
      }

      await removeOrderProductionStageCore(ctx, { id: prodStageAId }, userId);
      await removeOrderProductionStageCore(ctx, { id: prodStageBId }, userId);

      return { ok: true, autoNamingVerified: true, producedTrackingVerified: true };
    } finally {
      const stages = await ctx.db
        .query("orderProductionStages")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const s of stages) {
        await ctx.db.delete(s._id);
      }
      const activities = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const a of activities) {
        await ctx.db.delete(a._id);
      }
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
  handler: async (
    ctx
  ): Promise<{ ok: boolean; autoNamingVerified?: boolean; producedTrackingVerified?: boolean }> => {
    const tag = `${Date.now()}`;
    return await ctx.runMutation(
      internal.testing_order_production_stages._runOrderProductionStagesTest,
      { tag }
    );
  },
});
