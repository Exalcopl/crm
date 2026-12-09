import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { query, mutation, internalMutation, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  OFFER_ITEM_VALIDATOR,
  drawingBboxValidator,
  type OfferItemData,
  type DrawingBbox,
} from "./_lib/itemSchema";

export const orderOcrItemValidator = OFFER_ITEM_VALIDATOR;

export type OrderOcrNormalizedItem = OfferItemData;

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

export const attachDrawingsToResult = mutation({
  args: {
    orderId: v.id("orders"),
    fileItemId: v.string(),
    drawings: v.array(
      v.object({
        lp: v.number(),
        drawingStorageId: v.optional(v.id("_storage")),
        drawingPage: v.optional(v.number()),
        drawingBbox: v.optional(drawingBboxValidator),
      })
    ),
  },
  handler: async (ctx, { orderId, fileItemId, drawings }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    const existing = await ctx.db
      .query("orderOcrResults")
      .withIndex("by_order_file", (q) =>
        q.eq("orderId", orderId).eq("fileItemId", fileItemId)
      )
      .first();
    if (!existing) return;

    const map = new Map<
      number,
      {
        drawingStorageId?: Id<"_storage">;
        drawingPage?: number;
        drawingBbox?: DrawingBbox;
      }
    >();
    for (const d of drawings) {
      map.set(d.lp, d);
    }

    const nextItems = existing.items.map((item) => {
      const match = map.get(item.lp);
      if (!match) return item;
      return {
        ...item,
        drawingFileItemId: fileItemId,
        ...(match.drawingStorageId !== undefined ? { drawingStorageId: match.drawingStorageId } : {}),
        ...(match.drawingPage !== undefined ? { drawingPage: match.drawingPage } : {}),
        ...(match.drawingBbox !== undefined ? { drawingBbox: match.drawingBbox } : {}),
      };
    });

    await ctx.db.patch(existing._id, { items: nextItems });
  },
});
