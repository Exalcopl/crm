import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

export type KompletacjaStatus = "todo" | "ordered" | "ready";

const DEFAULT_KOMPLETACJA_PRESET = [
  { name: "Profile aluminiowe", unit: "kpl." },
  { name: "Okucia", unit: "kpl." },
  { name: "Szyby / Wypełnienia", unit: "szt." },
  { name: "Akcesoria i uszczelki", unit: "kpl." },
];

export const listByStage = query({
  args: { stageId: v.id("orderProductionStages") },
  handler: async (ctx, args) => {
    const items = await ctx.db
      .query("orderStageKompletacjaItems")
      .withIndex("by_stage", (q) => q.eq("stageId", args.stageId))
      .collect();
    return items.sort(
      (a, b) => a.itemLp - b.itemLp || a.order - b.order || a.createdAt - b.createdAt
    );
  },
});

export const listSummaryForGantt = query({
  args: {},
  handler: async (ctx) => {
    const items = await ctx.db.query("orderStageKompletacjaItems").collect();
    const summary: Record<string, { total: number; ready: number }> = {};
    for (const item of items) {
      const key = item.stageId;
      if (!summary[key]) {
        summary[key] = { total: 0, ready: 0 };
      }
      summary[key].total += 1;
      if (item.status === "ready") {
        summary[key].ready += 1;
      }
    }
    return summary;
  },
});

export async function addStageKompletacjaItemCore(
  ctx: MutationCtx,
  args: {
    orderId: Id<"orders">;
    stageId: Id<"orderProductionStages">;
    itemLp: number;
    name: string;
    quantity?: number;
    unit?: string;
    status?: KompletacjaStatus;
    notes?: string;
  },
  _userId: Id<"users">
) {
  const stage = await ctx.db.get(args.stageId);
  if (!stage || stage.orderId !== args.orderId) {
    throw new Error("Etap produkcji nie istnieje lub należy do innego zlecenia.");
  }

  const trimmed = args.name.trim();
  if (!trimmed) {
    throw new Error("Nazwa elementu kompletacji nie może być pusta.");
  }

  const existing = await ctx.db
    .query("orderStageKompletacjaItems")
    .withIndex("by_stage_item", (q) =>
      q.eq("stageId", args.stageId).eq("itemLp", args.itemLp)
    )
    .collect();
  const maxOrder = existing.reduce((max, item) => Math.max(max, item.order), -1);

  return await ctx.db.insert("orderStageKompletacjaItems", {
    orderId: args.orderId,
    stageId: args.stageId,
    itemLp: args.itemLp,
    name: trimmed,
    quantity: args.quantity,
    unit: args.unit?.trim() || undefined,
    status: args.status ?? "todo",
    notes: args.notes?.trim() || undefined,
    order: maxOrder + 1,
    createdAt: Date.now(),
  });
}

export async function addDefaultPresetKompletacjaCore(
  ctx: MutationCtx,
  args: {
    orderId: Id<"orders">;
    stageId: Id<"orderProductionStages">;
    itemLp: number;
  },
  _userId: Id<"users">
) {
  const stage = await ctx.db.get(args.stageId);
  if (!stage || stage.orderId !== args.orderId) {
    throw new Error("Etap produkcji nie istnieje lub należy do innego zlecenia.");
  }

  const existing = await ctx.db
    .query("orderStageKompletacjaItems")
    .withIndex("by_stage_item", (q) =>
      q.eq("stageId", args.stageId).eq("itemLp", args.itemLp)
    )
    .collect();
  let nextOrder = existing.reduce((max, item) => Math.max(max, item.order), -1) + 1;

  const insertedIds: Id<"orderStageKompletacjaItems">[] = [];
  const now = Date.now();
  for (const preset of DEFAULT_KOMPLETACJA_PRESET) {
    const id = await ctx.db.insert("orderStageKompletacjaItems", {
      orderId: args.orderId,
      stageId: args.stageId,
      itemLp: args.itemLp,
      name: preset.name,
      quantity: 1,
      unit: preset.unit,
      status: "todo",
      order: nextOrder++,
      createdAt: now,
    });
    insertedIds.push(id);
  }
  return insertedIds;
}

export async function updateStageKompletacjaItemCore(
  ctx: MutationCtx,
  args: {
    id: Id<"orderStageKompletacjaItems">;
    name?: string;
    quantity?: number | null;
    unit?: string | null;
    status?: KompletacjaStatus;
    notes?: string | null;
  },
  _userId: Id<"users">
) {
  const item = await ctx.db.get(args.id);
  if (!item) throw new Error("Element kompletacji nie istnieje.");

  const patch: {
    name?: string;
    quantity?: number;
    unit?: string;
    status?: KompletacjaStatus;
    notes?: string;
    updatedAt: number;
  } = { updatedAt: Date.now() };

  if (args.name !== undefined) {
    const trimmed = args.name.trim();
    if (!trimmed) throw new Error("Nazwa elementu nie może być pusta.");
    patch.name = trimmed;
  }
  if (args.quantity !== undefined) {
    patch.quantity = args.quantity === null ? undefined : args.quantity;
  }
  if (args.unit !== undefined) {
    patch.unit = args.unit === null ? undefined : args.unit.trim() || undefined;
  }
  if (args.status !== undefined) {
    patch.status = args.status;
  }
  if (args.notes !== undefined) {
    patch.notes = args.notes === null ? undefined : args.notes.trim() || undefined;
  }

  await ctx.db.patch(args.id, patch);
}

export async function removeStageKompletacjaItemCore(
  ctx: MutationCtx,
  args: { id: Id<"orderStageKompletacjaItems"> },
  _userId: Id<"users">
) {
  const item = await ctx.db.get(args.id);
  if (!item) throw new Error("Element kompletacji nie istnieje.");
  await ctx.db.delete(args.id);
}

export const add = mutation({
  args: {
    orderId: v.id("orders"),
    stageId: v.id("orderProductionStages"),
    itemLp: v.number(),
    name: v.string(),
    quantity: v.optional(v.number()),
    unit: v.optional(v.string()),
    status: v.optional(
      v.union(v.literal("todo"), v.literal("ordered"), v.literal("ready"))
    ),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return addStageKompletacjaItemCore(ctx, args, userId);
  },
});

export const addDefaultPreset = mutation({
  args: {
    orderId: v.id("orders"),
    stageId: v.id("orderProductionStages"),
    itemLp: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return addDefaultPresetKompletacjaCore(ctx, args, userId);
  },
});

export const update = mutation({
  args: {
    id: v.id("orderStageKompletacjaItems"),
    name: v.optional(v.string()),
    quantity: v.optional(v.union(v.number(), v.null())),
    unit: v.optional(v.union(v.string(), v.null())),
    status: v.optional(
      v.union(v.literal("todo"), v.literal("ordered"), v.literal("ready"))
    ),
    notes: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return updateStageKompletacjaItemCore(ctx, args, userId);
  },
});

export const remove = mutation({
  args: {
    id: v.id("orderStageKompletacjaItems"),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return removeStageKompletacjaItemCore(ctx, args, userId);
  },
});
