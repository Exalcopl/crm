import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { updateInfillsScheduleCore } from "./orders";

export const _runDashboardInfillsTest = internalMutation({
  args: { tag: v.string() },
  handler: async (ctx, { tag }) => {
    const orderId = await ctx.db.insert("orders", {
      orderNumber: `__TEST-INF-${tag}`,
      status: "produkcja",
      clientName: "Klient Testowy Wypełnienia Dashboard",
      valueNetto: 2500,
      valueVat: 575,
      valueBrutto: 3075,
      vatRate: 23,
      items: [
        {
          lp: 1,
          description: "Witryna z pakietem 44.2/16Ar/4T",
          quantity: 1,
          unit: "szt.",
          priceNetto: 2500,
          valueNetto: 2500,
        },
      ],
      requiresInfills: true,
      infillsDetails: "44.2/16Ar/4T Ug=1.1",
      createdAt: Date.now(),
    });

    try {
      // 1. Verify index by_requires_infills returns our order
      const indexed = await ctx.db
        .query("orders")
        .withIndex("by_requires_infills", (q) => q.eq("requiresInfills", true))
        .collect();
      if (!indexed.some((o) => o._id === orderId)) {
        throw new Error("Indeks by_requires_infills nie zwrócił zlecenia testowego.");
      }

      // 2. Set infills order & pickup dates
      await updateInfillsScheduleCore(
        ctx,
        {
          id: orderId,
          infillsOrderDate: "2026-12-08",
          infillsPickupDate: "2026-12-16",
        },
        null
      );

      let order = await ctx.db.get(orderId);
      if (
        order?.infillsOrderDate !== "2026-12-08" ||
        order?.infillsPickupDate !== "2026-12-16"
      ) {
        throw new Error("Daty zamówienia i odbioru wypełnień nie zostały zapisane.");
      }

      // 3. Reject invalid dates (order date after pickup date)
      let rejectedInvalid = false;
      try {
        await updateInfillsScheduleCore(
          ctx,
          {
            id: orderId,
            infillsOrderDate: "2026-12-20",
            infillsPickupDate: "2026-12-15",
          },
          null
        );
      } catch {
        rejectedInvalid = true;
      }
      if (!rejectedInvalid) {
        throw new Error("Walidacja dat powinna odrzucić datę zamówienia późniejszą niż termin odbioru.");
      }

      // 4. Confirm pickup of infills
      await updateInfillsScheduleCore(
        ctx,
        {
          id: orderId,
          infillsPickedUp: true,
        },
        null
      );

      order = await ctx.db.get(orderId);
      if (order?.infillsPickedUp !== true || typeof order.infillsPickedUpAt !== "number") {
        throw new Error("Potwierdzenie odbioru wypełnień nie zostało zapisane.");
      }

      // 5. Undo pickup
      await updateInfillsScheduleCore(
        ctx,
        {
          id: orderId,
          infillsPickedUp: false,
        },
        null
      );

      order = await ctx.db.get(orderId);
      if (order?.infillsPickedUp !== false || order.infillsPickedUpAt !== undefined) {
        throw new Error("Cofnięcie odbioru wypełnień nie wyczyściło flagi.");
      }

      return { ok: true };
    } finally {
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
