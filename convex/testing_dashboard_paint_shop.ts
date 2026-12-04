import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { updatePaintShopScheduleCore } from "./orders";

export const _runDashboardPaintShopTest = internalMutation({
  args: { tag: v.string() },
  handler: async (ctx, { tag }) => {
    const orderId = await ctx.db.insert("orders", {
      orderNumber: `__TEST-PS-${tag}`,
      status: "produkcja",
      clientName: "Klient Testowy Lakiernia Dashboard",
      valueNetto: 1500,
      valueVat: 345,
      valueBrutto: 1845,
      vatRate: 23,
      items: [
        {
          lp: 1,
          description: "Okno RAL 7016",
          quantity: 1,
          unit: "szt.",
          priceNetto: 1500,
          valueNetto: 1500,
        },
      ],
      requiresPaintShop: true,
      paintShopDetails: "RAL 7016 MATT",
      createdAt: Date.now(),
    });

    try {
      // 1. Set paint shop dates
      await updatePaintShopScheduleCore(
        ctx,
        {
          id: orderId,
          paintShopStartDate: "2026-12-10",
          paintShopPickupDate: "2026-12-14",
        },
        null
      );

      let order = await ctx.db.get(orderId);
      if (
        order?.paintShopStartDate !== "2026-12-10" ||
        order?.paintShopPickupDate !== "2026-12-14"
      ) {
        throw new Error("Terminy lakierni nie zostały zapisane.");
      }

      // 2. Confirm pickup from paint shop
      await updatePaintShopScheduleCore(
        ctx,
        {
          id: orderId,
          paintShopPickedUp: true,
        },
        null
      );

      order = await ctx.db.get(orderId);
      if (order?.paintShopPickedUp !== true || typeof order.paintShopPickedUpAt !== "number") {
        throw new Error("Potwierdzenie odbioru z lakierni nie zostało zapisane.");
      }

      // 3. Undo pickup
      await updatePaintShopScheduleCore(
        ctx,
        {
          id: orderId,
          paintShopPickedUp: false,
        },
        null
      );

      order = await ctx.db.get(orderId);
      if (order?.paintShopPickedUp !== false || order.paintShopPickedUpAt !== undefined) {
        throw new Error("Cofnięcie odbioru z lakierni nie wyczyściło flagi.");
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
      internal.testing_dashboard_paint_shop._runDashboardPaintShopTest,
      { tag }
    );
  },
});
