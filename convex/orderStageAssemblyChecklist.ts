import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

export const listByStage = query({
  args: { stageId: v.id("orderProductionStages") },
  handler: async (ctx, args) => {
    const items = await ctx.db
      .query("orderStageAssemblyChecklistItems")
      .withIndex("by_stage", (q) => q.eq("stageId", args.stageId))
      .collect();
    return items.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  },
});

export const listSummaryForGantt = query({
  args: {},
  handler: async (ctx) => {
    const items = await ctx.db.query("orderStageAssemblyChecklistItems").collect();
    const summary: Record<string, { total: number; checked: number }> = {};
    for (const item of items) {
      const key = item.stageId;
      if (!summary[key]) {
        summary[key] = { total: 0, checked: 0 };
      }
      summary[key].total += 1;
      if (item.checked) {
        summary[key].checked += 1;
      }
    }
    return summary;
  },
});

export async function addStageAssemblyChecklistItemCore(
  ctx: MutationCtx,
  args: {
    orderId: Id<"orders">;
    stageId: Id<"orderProductionStages">;
    label: string;
    quantity?: number;
    unit?: string;
    notes?: string;
  }
) {
  const stage = await ctx.db.get(args.stageId);
  if (!stage || stage.orderId !== args.orderId) {
    throw new Error("Etap produkcji nie istnieje lub należy do innego zlecenia.");
  }

  const trimmed = args.label.trim();
  if (!trimmed) {
    throw new Error("Nazwa pozycji checklisty nie może być pusta.");
  }

  const existing = await ctx.db
    .query("orderStageAssemblyChecklistItems")
    .withIndex("by_stage", (q) => q.eq("stageId", args.stageId))
    .collect();
  const maxOrder = existing.reduce((max, item) => Math.max(max, item.order), -1);

  return await ctx.db.insert("orderStageAssemblyChecklistItems", {
    orderId: args.orderId,
    stageId: args.stageId,
    label: trimmed,
    quantity: args.quantity,
    unit: args.unit?.trim() || undefined,
    checked: false,
    notes: args.notes?.trim() || undefined,
    order: maxOrder + 1,
    createdAt: Date.now(),
  });
}

export async function addBatchStageAssemblyChecklistCore(
  ctx: MutationCtx,
  args: {
    orderId: Id<"orders">;
    stageId: Id<"orderProductionStages">;
    labels: string[];
  }
) {
  const stage = await ctx.db.get(args.stageId);
  if (!stage || stage.orderId !== args.orderId) {
    throw new Error("Etap produkcji nie istnieje lub należy do innego zlecenia.");
  }

  const existing = await ctx.db
    .query("orderStageAssemblyChecklistItems")
    .withIndex("by_stage", (q) => q.eq("stageId", args.stageId))
    .collect();
  const existingLabels = new Set(existing.map((it) => it.label.trim().toLowerCase()));
  let nextOrder = existing.reduce((max, item) => Math.max(max, item.order), -1) + 1;

  const insertedIds: Id<"orderStageAssemblyChecklistItems">[] = [];
  for (const raw of args.labels) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (existingLabels.has(key)) continue;
    existingLabels.add(key);

    const id = await ctx.db.insert("orderStageAssemblyChecklistItems", {
      orderId: args.orderId,
      stageId: args.stageId,
      label: trimmed,
      checked: false,
      order: nextOrder,
      createdAt: Date.now(),
    });
    insertedIds.push(id);
    nextOrder += 1;
  }

  return insertedIds;
}

export async function updateStageAssemblyChecklistItemCore(
  ctx: MutationCtx,
  args: {
    id: Id<"orderStageAssemblyChecklistItems">;
    label?: string;
    quantity?: number | null;
    unit?: string | null;
    checked?: boolean;
    notes?: string | null;
  }
) {
  const item = await ctx.db.get(args.id);
  if (!item) throw new Error("Pozycja checklisty nie istnieje.");

  const patch: {
    label?: string;
    quantity?: number;
    unit?: string;
    checked?: boolean;
    notes?: string;
    updatedAt: number;
  } = { updatedAt: Date.now() };

  if (args.label !== undefined) {
    const trimmed = args.label.trim();
    if (!trimmed) throw new Error("Nazwa pozycji checklisty nie może być pusta.");
    patch.label = trimmed;
  }
  if (args.quantity !== undefined) {
    patch.quantity = args.quantity === null ? undefined : args.quantity;
  }
  if (args.unit !== undefined) {
    patch.unit = args.unit === null ? undefined : args.unit.trim() || undefined;
  }
  if (args.checked !== undefined) {
    patch.checked = args.checked;
  }
  if (args.notes !== undefined) {
    patch.notes = args.notes === null ? undefined : args.notes.trim() || undefined;
  }

  await ctx.db.patch(args.id, patch);
}

export async function removeStageAssemblyChecklistItemCore(
  ctx: MutationCtx,
  args: { id: Id<"orderStageAssemblyChecklistItems"> }
) {
  const item = await ctx.db.get(args.id);
  if (!item) throw new Error("Pozycja checklisty nie istnieje.");
  await ctx.db.delete(args.id);
}

export const add = mutation({
  args: {
    orderId: v.id("orders"),
    stageId: v.id("orderProductionStages"),
    label: v.string(),
    quantity: v.optional(v.number()),
    unit: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return addStageAssemblyChecklistItemCore(ctx, args);
  },
});

export const addBatch = mutation({
  args: {
    orderId: v.id("orders"),
    stageId: v.id("orderProductionStages"),
    labels: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return addBatchStageAssemblyChecklistCore(ctx, args);
  },
});

export const update = mutation({
  args: {
    id: v.id("orderStageAssemblyChecklistItems"),
    label: v.optional(v.string()),
    quantity: v.optional(v.union(v.number(), v.null())),
    unit: v.optional(v.union(v.string(), v.null())),
    checked: v.optional(v.boolean()),
    notes: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return updateStageAssemblyChecklistItemCore(ctx, args);
  },
});

export const remove = mutation({
  args: { id: v.id("orderStageAssemblyChecklistItems") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return removeStageAssemblyChecklistItemCore(ctx, args);
  },
});
