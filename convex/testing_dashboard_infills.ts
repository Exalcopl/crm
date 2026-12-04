import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  resolveInfillItemStages,
  sortInfillsByStageOrder,
  updateInfillItemScheduleCore,
} from "./orders";

export const _runDashboardInfillsTest = internalMutation({
  args: { tag: v.string() },
  handler: async (ctx, { tag }) => {
    const orderItems = [
      {
        lp: 1,
        description: "Witryna z pakietem 44.2/16Ar/4T",
        quantity: 1,
        unit: "szt.",
        priceNetto: 1500,
        valueNetto: 1500,
      },
      {
        lp: 2,
        description: "Drzwi z panelem aluminiowym 40mm RAL 7016",
        quantity: 1,
        unit: "szt.",
        priceNetto: 1000,
        valueNetto: 1000,
      },
      {
        lp: 3,
        description: "Naświetle ze szkłem ESG 8mm mleczne",
        quantity: 1,
        unit: "szt.",
        priceNetto: 500,
        valueNetto: 500,
      },
    ];

    const orderId = await ctx.db.insert("orders", {
      orderNumber: `__TEST-INF-${tag}`,
      status: "produkcja",
      clientName: "Klient Testowy Wypełnienia Dashboard",
      valueNetto: 3000,
      valueVat: 690,
      valueBrutto: 3690,
      vatRate: 23,
      items: orderItems,
      requiresInfills: true,
      infillsDetails: "44.2/16Ar/4T Ug=1.1; Panel aluminiowy 40mm RAL 7016; Szkło ESG 8mm mleczne",
      infillsItems: [
        { id: "infill-1", description: "44.2/16Ar/4T Ug=1.1", itemLps: [1] },
        { id: "infill-2", description: "Panel aluminiowy 40mm RAL 7016", itemLps: [2] },
        { id: "infill-3", description: "Szkło ESG 8mm mleczne", itemLps: [3] },
      ],
      createdAt: Date.now(),
    });

    const createdStageIds: Id<"orderProductionStages">[] = [];

    try {
      // 1. Create production stages (Etap 1 -> lp 1, Etap 2 -> lp 2, lp 3 stays in backlog)
      const stage1Id = await ctx.db.insert("orderProductionStages", {
        orderId,
        name: "Etap 1",
        color: "#0ea5e9",
        order: 0,
        itemLps: [1],
        productionStartDate: "2026-12-20",
        createdAt: Date.now(),
      });
      createdStageIds.push(stage1Id);

      const stage2Id = await ctx.db.insert("orderProductionStages", {
        orderId,
        name: "Etap 2",
        color: "#10b981",
        order: 1,
        itemLps: [2],
        createdAt: Date.now(),
      });
      createdStageIds.push(stage2Id);

      const stages = (
        await ctx.db
          .query("orderProductionStages")
          .withIndex("by_order_sort", (q) => q.eq("orderId", orderId))
          .collect()
      ).map((s) => ({
        _id: String(s._id),
        name: s.name,
        color: s.color,
        itemLps: s.itemLps,
        productionStartDate: s.productionStartDate || s.startDate || undefined,
      }));

      // Verify stage badge resolution for all 3 infills
      const res1 = resolveInfillItemStages(
        { description: "44.2/16Ar/4T Ug=1.1", itemLps: [1] },
        orderItems,
        stages
      );
      const res2 = resolveInfillItemStages(
        { description: "Panel aluminiowy 40mm RAL 7016", itemLps: [2] },
        orderItems,
        stages
      );
      const res3 = resolveInfillItemStages(
        { description: "Szkło ESG 8mm mleczne", itemLps: [3] },
        orderItems,
        stages
      );

      if (
        res1.stages.length !== 1 ||
        res1.stages[0].name !== "Etap 1" ||
        res1.stages[0].productionStartDate !== "2026-12-20" ||
        res1.inBacklog !== false
      ) {
        throw new Error("Wypełnienie #1 powinno zostać przypisane do Etap 1 z productionStartDate=2026-12-20.");
      }
      if (
        res2.stages.length !== 1 ||
        res2.stages[0].name !== "Etap 2" ||
        res2.inBacklog !== false
      ) {
        throw new Error("Wypełnienie #2 powinno zostać przypisane do Etap 2.");
      }
      if (res3.stages.length !== 0 || res3.inBacklog !== true) {
        throw new Error("Wypełnienie #3 (lp 3) powinno zostać oznaczone jako inBacklog=true.");
      }

      // Verify sorting by stage order: Etap 1 (lp 1, lp 6) -> Etap 2 (lp 2) -> Backlog (lp 3)
      const stageOrderById = new Map<string, number>(stages.map((s, idx) => [s._id, idx]));
      const sortedCheck = sortInfillsByStageOrder(
        [
          { id: "b", itemLps: [3], stages: res3.stages },
          { id: "e2", itemLps: [2], stages: res2.stages },
          { id: "e1-high", itemLps: [6], stages: res1.stages },
          { id: "e1-low", itemLps: [1], stages: res1.stages },
        ],
        stageOrderById
      );
      if (
        sortedCheck.map((x) => x.id).join(",") !== "e1-low,e1-high,e2,b"
      ) {
        throw new Error(
          `Sortowanie po etapach zwróciło złą kolejność: ${sortedCheck.map((x) => x.id).join(",")}`
        );
      }

      // 2. Verify index by_requires_infills returns our order
      const indexed = await ctx.db
        .query("orders")
        .withIndex("by_requires_infills", (q) => q.eq("requiresInfills", true))
        .collect();
      if (!indexed.some((o) => o._id === orderId)) {
        throw new Error("Indeks by_requires_infills nie zwrócił zlecenia testowego.");
      }

      // 3. Set order & pickup dates on item #1 only
      await updateInfillItemScheduleCore(
        ctx,
        {
          id: orderId,
          itemId: "infill-1",
          orderDate: "2026-12-08",
          pickupDate: "2026-12-16",
        },
        null
      );

      let order = await ctx.db.get(orderId);
      const item1 = order?.infillsItems?.find((i) => i.id === "infill-1");
      const item2 = order?.infillsItems?.find((i) => i.id === "infill-2");
      if (
        item1?.orderDate !== "2026-12-08" ||
        item1?.pickupDate !== "2026-12-16" ||
        item2?.orderDate !== undefined
      ) {
        throw new Error("Daty zamówienia i odbioru na wypełnieniu #1 nie zostały poprawnie zapisane.");
      }

      // 4. Reject invalid dates (orderDate > pickupDate)
      let rejectedInvalid = false;
      try {
        await updateInfillItemScheduleCore(
          ctx,
          {
            id: orderId,
            itemId: "infill-1",
            orderDate: "2026-12-20",
            pickupDate: "2026-12-15",
          },
          null
        );
      } catch {
        rejectedInvalid = true;
      }
      if (!rejectedInvalid) {
        throw new Error("Walidacja dat powinna odrzucić datę zamówienia późniejszą niż termin odbioru.");
      }

      // 5. Confirm pickup of items #1, #2, #3 -> order-level infillsPickedUp becomes true only when all are picked up
      await updateInfillItemScheduleCore(ctx, { id: orderId, itemId: "infill-1", pickedUp: true }, null);
      order = await ctx.db.get(orderId);
      if (order?.infillsPickedUp !== false) {
        throw new Error("Po odbiorze 1 z 3 wypełnień zbiorczy status powinien być false.");
      }

      await updateInfillItemScheduleCore(ctx, { id: orderId, itemId: "infill-2", pickedUp: true }, null);
      await updateInfillItemScheduleCore(ctx, { id: orderId, itemId: "infill-3", pickedUp: true }, null);
      order = await ctx.db.get(orderId);
      if (order?.infillsPickedUp !== true) {
        throw new Error("Po odbiorze wszystkich wypełnień zbiorczy status infillsPickedUp powinien być true.");
      }

      // 6. Undo pickup on item #1 -> order-level infillsPickedUp becomes false
      await updateInfillItemScheduleCore(ctx, { id: orderId, itemId: "infill-1", pickedUp: false }, null);
      order = await ctx.db.get(orderId);
      const item1Undone = order?.infillsItems?.find((i) => i.id === "infill-1");
      if (
        item1Undone?.pickedUp !== false ||
        item1Undone?.pickedUpAt !== undefined ||
        order?.infillsPickedUp !== false
      ) {
        throw new Error("Cofnięcie odbioru wypełnienia #1 nie wyczyściło flagi.");
      }

      return { ok: true };
    } finally {
      for (const sId of createdStageIds) {
        await ctx.db.delete(sId);
      }
      const activities = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const a of activities) await ctx.db.delete(a._id);
      await ctx.db.delete(orderId);
    }
  },
});

export const runVerification = internalAction({
  args: {},
  handler: async (ctx): Promise<{ ok: boolean }> => {
    const tag = `${Date.now()}`;
    return await ctx.runMutation(
      internal.testing_dashboard_infills._runDashboardInfillsTest,
      { tag }
    );
  },
});
