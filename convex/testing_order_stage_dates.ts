import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { updateOrderDatesCore } from "./orders";

export const _runStageDatesTest = internalMutation({
  args: { tag: v.string() },
  handler: async (ctx, { tag }) => {
    const orderId = await ctx.db.insert("orders", {
      orderNumber: `__TEST-STAGES-${tag}`,
      status: "produkcja",
      clientName: "Klient Testowy Etapów",
      valueNetto: 1000,
      valueVat: 230,
      valueBrutto: 1230,
      vatRate: 23,
      items: [],
      createdAt: Date.now(),
    });

    try {
      // 1. Zapisz wszystkie 4 etapy niezależnie
      await updateOrderDatesCore(
        ctx,
        {
          id: orderId,
          kompletacjaStartDate: "2026-12-03",
          kompletacjaEndDate: "2026-12-05",
        },
        null,
      );
      await updateOrderDatesCore(
        ctx,
        {
          id: orderId,
          productionStartDate: "2026-12-07",
          productionEndDate: "2026-12-10",
        },
        null,
      );
      await updateOrderDatesCore(
        ctx,
        {
          id: orderId,
          deliveryDate: "2026-12-11",
        },
        null,
      );
      await updateOrderDatesCore(
        ctx,
        {
          id: orderId,
          assemblyStartDate: "2026-12-14",
          assemblyEndDate: "2026-12-16",
        },
        null,
      );

      const saved = await ctx.db.get(orderId);
      if (
        !saved ||
        saved.kompletacjaStartDate !== "2026-12-03" ||
        saved.kompletacjaEndDate !== "2026-12-05" ||
        saved.productionStartDate !== "2026-12-07" ||
        saved.productionEndDate !== "2026-12-10" ||
        saved.deliveryDate !== "2026-12-11" ||
        saved.assemblyStartDate !== "2026-12-14" ||
        saved.assemblyEndDate !== "2026-12-16"
      ) {
        throw new Error(`Nieprawidłowy zapis etapów: ${JSON.stringify(saved)}`);
      }

      // 2. Wyczyść kompletację i odbiór bez naruszania produkcji i montażu
      await updateOrderDatesCore(
        ctx,
        {
          id: orderId,
          kompletacjaStartDate: null,
          kompletacjaEndDate: null,
          deliveryDate: null,
        },
        null,
      );

      const afterClear = await ctx.db.get(orderId);
      if (
        !afterClear ||
        afterClear.kompletacjaStartDate !== undefined ||
        afterClear.kompletacjaEndDate !== undefined ||
        afterClear.deliveryDate !== undefined ||
        afterClear.productionStartDate !== "2026-12-07" ||
        afterClear.assemblyStartDate !== "2026-12-14"
      ) {
        throw new Error(`Błąd przy czyszczeniu etapów: ${JSON.stringify(afterClear)}`);
      }

      return { ok: true };
    } finally {
      const activities = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      await Promise.all(activities.map((a) => ctx.db.delete(a._id)));
      await ctx.db.delete(orderId);
    }
  },
});

export const runVerification = internalAction({
  args: {},
  handler: async (ctx): Promise<{ ok: boolean; verified: { allFourStagesCrud: boolean } }> => {
    await ctx.runMutation(internal.testing_order_stage_dates._runStageDatesTest, {
      tag: String(Date.now()),
    });
    return { ok: true, verified: { allFourStagesCrud: true } };
  },
});
