import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { removeOrderItemCore, updateOrderItemsCore } from "./orders";

export const _runSuperAdminOrderItemsTest = internalMutation({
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

    const regularRoleId = await ctx.db.insert("roles", {
      name: `__test_regular_${tag}`,
      displayName: "Handlowiec Test",
      isSystem: false,
    });

    const superUserId = await ctx.db.insert("users", {
      name: "Test Super Admin",
      email: `super-${tag}@example.com`,
      roleId: superRole!._id,
      isActive: true,
    });

    const regularUserId = await ctx.db.insert("users", {
      name: "Test Regular User",
      email: `regular-${tag}@example.com`,
      roleId: regularRoleId,
      isActive: true,
    });

    const orderId = await ctx.db.insert("orders", {
      orderNumber: `__TEST-SA-ITEMS-${tag}`,
      status: "nowe",
      clientName: "Klient Testowy SA",
      valueNetto: 3000,
      valueVat: 690,
      valueBrutto: 3690,
      vatRate: 23,
      items: [
        { lp: 1, description: "Pozycja A", quantity: 1, unit: "szt.", priceNetto: 1000, valueNetto: 1000 },
        { lp: 2, description: "Pozycja B", quantity: 2, unit: "szt.", priceNetto: 1000, valueNetto: 2000 },
      ],
      createdAt: now,
    });

    try {
      // 1. Regular user must NOT be able to remove an item via removeOrderItemCore
      let regularBlockedRemove = false;
      try {
        await removeOrderItemCore(ctx, { id: orderId, lp: 1 }, regularUserId);
      } catch {
        regularBlockedRemove = true;
      }
      if (!regularBlockedRemove) {
        throw new Error("Zwykły użytkownik mógł usunąć pozycję przez removeOrderItemCore.");
      }

      // 2. Regular user must NOT be able to shrink items via updateOrderItemsCore
      let regularBlockedShrink = false;
      try {
        await updateOrderItemsCore(
          ctx,
          {
            id: orderId,
            items: [{ lp: 1, description: "Pozycja B", quantity: 2, unit: "szt.", priceNetto: 1000, valueNetto: 2000 }],
          },
          regularUserId,
        );
      } catch {
        regularBlockedShrink = true;
      }
      if (!regularBlockedShrink) {
        throw new Error("Zwykły użytkownik mógł usunąć pozycję przez updateOrderItemsCore.");
      }

      // 3. Super admin CAN remove an item and totals/lp update properly
      const res = await removeOrderItemCore(ctx, { id: orderId, lp: 1 }, superUserId);
      const updated = await ctx.db.get(orderId);
      if (
        !updated ||
        res.itemsCount !== 1 ||
        updated.items?.length !== 1 ||
        updated.items[0].lp !== 1 ||
        updated.items[0].description !== "Pozycja B" ||
        updated.valueNetto !== 2000 ||
        updated.valueVat !== 460 ||
        updated.valueBrutto !== 2460
      ) {
        throw new Error(`Nieprawidłowy stan zlecenia po usunięciu pozycji: ${JSON.stringify(updated)}`);
      }

      return { ok: true };
    } finally {
      const activities = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      await Promise.all(activities.map((a) => ctx.db.delete(a._id)));
      await ctx.db.delete(orderId);
      await ctx.db.delete(superUserId);
      await ctx.db.delete(regularUserId);
      await ctx.db.delete(regularRoleId);
      if (createdSuperRoleId) {
        await ctx.db.delete(createdSuperRoleId);
      }
    }
  },
});

export const runVerification = internalAction({
  args: {},
  handler: async (ctx): Promise<{ ok: boolean; verified: { superAdminRemoveOrderItem: boolean } }> => {
    await ctx.runMutation(internal.testing_super_admin_order_items._runSuperAdminOrderItemsTest, {
      tag: String(Date.now()),
    });
    return { ok: true, verified: { superAdminRemoveOrderItem: true } };
  },
});
