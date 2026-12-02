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
      // 1. Zapisz wszystkie 5 etapów niezależnie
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
          readyForReleaseStartDate: "2026-12-11",
          readyForReleaseEndDate: "2026-12-12",
        },
        null,
      );
      await updateOrderDatesCore(
        ctx,
        {
          id: orderId,
          deliveryDate: "2026-12-13",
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
        saved.readyForReleaseStartDate !== "2026-12-11" ||
        saved.readyForReleaseEndDate !== "2026-12-12" ||
        saved.deliveryDate !== "2026-12-13" ||
        saved.assemblyStartDate !== "2026-12-14" ||
        saved.assemblyEndDate !== "2026-12-16"
      ) {
        throw new Error(`Nieprawidłowy zapis etapów: ${JSON.stringify(saved)}`);
      }

      // 1b. Przesuń jednocześnie wybrane 3 etapy (+2 dni: kompletacja, produkcja, odbiór) bez naruszania pozostałych
      await updateOrderDatesCore(
        ctx,
        {
          id: orderId,
          kompletacjaStartDate: "2026-12-05",
          kompletacjaEndDate: "2026-12-07",
          productionStartDate: "2026-12-09",
          productionEndDate: "2026-12-12",
          deliveryDate: "2026-12-15",
        },
        null,
      );

      const afterMultiShift = await ctx.db.get(orderId);
      if (
        !afterMultiShift ||
        afterMultiShift.kompletacjaStartDate !== "2026-12-05" ||
        afterMultiShift.kompletacjaEndDate !== "2026-12-07" ||
        afterMultiShift.productionStartDate !== "2026-12-09" ||
        afterMultiShift.productionEndDate !== "2026-12-12" ||
        afterMultiShift.deliveryDate !== "2026-12-15" ||
        afterMultiShift.readyForReleaseStartDate !== "2026-12-11" ||
        afterMultiShift.readyForReleaseEndDate !== "2026-12-12" ||
        afterMultiShift.assemblyStartDate !== "2026-12-14" ||
        afterMultiShift.assemblyEndDate !== "2026-12-16"
      ) {
        throw new Error(`Błąd jednoczesnego przesunięcia wielu etapów: ${JSON.stringify(afterMultiShift)}`);
      }

      // 2. Wyczyść kompletację, gotowe do wydania i odbiór bez naruszania produkcji i montażu
      await updateOrderDatesCore(
        ctx,
        {
          id: orderId,
          kompletacjaStartDate: null,
          kompletacjaEndDate: null,
          readyForReleaseStartDate: null,
          readyForReleaseEndDate: null,
          deliveryDate: null,
        },
        null,
      );

      const afterClear = await ctx.db.get(orderId);
      if (
        !afterClear ||
        afterClear.kompletacjaStartDate !== undefined ||
        afterClear.kompletacjaEndDate !== undefined ||
        afterClear.readyForReleaseStartDate !== undefined ||
        afterClear.readyForReleaseEndDate !== undefined ||
        afterClear.deliveryDate !== undefined ||
        afterClear.productionStartDate !== "2026-12-09" ||
        afterClear.assemblyStartDate !== "2026-12-14"
      ) {
        throw new Error(`Błąd przy czyszczeniu etapów: ${JSON.stringify(afterClear)}`);
      }

      // 3. Sprawdź, że w orderActivity powstał wpis z etykietą „gotowości do wydania”
      const loggedActivities = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      const hasReadyActivity = loggedActivities.some(
        (a) => typeof a.detail === "string" && a.detail.includes("gotowości do wydania"),
      );
      if (!hasReadyActivity) {
        throw new Error(
          `Brak wpisu orderActivity dla etapu gotowości do wydania: ${JSON.stringify(loggedActivities)}`,
        );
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
  handler: async (ctx): Promise<{ ok: boolean; verified: { allFiveStagesCrud: boolean } }> => {
    await ctx.runMutation(internal.testing_order_stage_dates._runStageDatesTest, {
      tag: String(Date.now()),
    });
    return { ok: true, verified: { allFiveStagesCrud: true } };
  },
});
