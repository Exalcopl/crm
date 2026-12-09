import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { query, mutation, internalMutation, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

export const orderOcrItemValidator = v.object({
  lp: v.number(),
  description: v.string(),
  quantity: v.union(v.number(), v.null()),
  unit: v.optional(v.string()),
  priceNetto: v.union(v.number(), v.null()),
  valueNetto: v.union(v.number(), v.null()),
});

export type OrderOcrNormalizedItem = {
  lp: number;
  description: string;
  quantity: number | null;
  unit?: string;
  priceNetto: number | null;
  valueNetto: number | null;
};

export const listByOrder = query({
  args: { orderId: v.id("orders") },
  handler: async (ctx, { orderId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return await ctx.db
      .query("orderOcrResults")
      .withIndex("by_order", (q) => q.eq("orderId", orderId))
      .collect();
  },
});

export async function upsertOrderOcrResultCore(
  ctx: MutationCtx,
  args: {
    orderId: Id<"orders">;
    fileItemId: string;
    fileName: string;
    items: OrderOcrNormalizedItem[];
    ocrJson: unknown;
  }
) {
  const existing = await ctx.db
    .query("orderOcrResults")
    .withIndex("by_order_file", (q) =>
      q.eq("orderId", args.orderId).eq("fileItemId", args.fileItemId)
    )
    .first();

  const now = Date.now();
  if (existing) {
    await ctx.db.patch(existing._id, {
      fileName: args.fileName,
      items: args.items,
      ocrJson: args.ocrJson,
      processedAt: now,
    });
    return existing._id;
  }

  return await ctx.db.insert("orderOcrResults", {
    orderId: args.orderId,
    fileItemId: args.fileItemId,
    fileName: args.fileName,
    items: args.items,
    ocrJson: args.ocrJson,
    processedAt: now,
  });
}

export const _saveResult = internalMutation({
  args: {
    orderId: v.id("orders"),
    fileItemId: v.string(),
    fileName: v.string(),
    items: v.array(orderOcrItemValidator),
    ocrJson: v.any(),
  },
  handler: async (ctx, args) => {
    return await upsertOrderOcrResultCore(ctx, args);
  },
});

export const deleteResult = mutation({
  args: { id: v.id("orderOcrResults") },
  handler: async (ctx, { id }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    await ctx.db.delete(id);
  },
});
