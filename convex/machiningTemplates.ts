import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

async function requireAuth(ctx: QueryCtx | MutationCtx): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new Error("Niezalogowany użytkownik.");
  return userId;
}

export async function listTemplatesCore(ctx: QueryCtx) {
  const rows = await ctx.db
    .query("machiningTemplates")
    .withIndex("by_updatedAt")
    .order("desc")
    .collect();

  return await Promise.all(
    rows.map(async (row) => ({
      ...row,
      drawingUrl: row.drawingStorageId
        ? await ctx.storage.getUrl(row.drawingStorageId)
        : null,
    }))
  );
}

export async function createTemplateCore(
  ctx: MutationCtx,
  args: {
    name: string;
    materialThickness?: string;
    colorCode?: string;
    notes?: string;
    drawingStorageId?: Id<"_storage">;
    cadDataJson?: string;
    createdBy?: Id<"users">;
  }
) {
  const name = args.name.trim();
  if (!name) throw new Error("Nazwa szablonu jest wymagana.");

  const now = Date.now();
  return await ctx.db.insert("machiningTemplates", {
    name,
    materialThickness: args.materialThickness?.trim() || undefined,
    colorCode: args.colorCode?.trim() || undefined,
    notes: args.notes?.trim() || undefined,
    drawingStorageId: args.drawingStorageId,
    cadDataJson: args.cadDataJson,
    createdBy: args.createdBy,
    createdAt: now,
    updatedAt: now,
  });
}

export async function updateTemplateCore(
  ctx: MutationCtx,
  args: {
    id: Id<"machiningTemplates">;
    name?: string;
    materialThickness?: string | null;
    colorCode?: string | null;
    notes?: string | null;
    drawingStorageId?: Id<"_storage"> | null;
    cadDataJson?: string | null;
  }
) {
  const existing = await ctx.db.get(args.id);
  if (!existing) throw new Error("Nie znaleziono szablonu obróbki.");

  const patch: Record<string, unknown> = { updatedAt: Date.now() };
  if (args.name !== undefined) {
    const trimmed = args.name.trim();
    if (!trimmed) throw new Error("Nazwa szablonu nie może być pusta.");
    patch.name = trimmed;
  }
  if (args.materialThickness !== undefined) {
    patch.materialThickness = args.materialThickness?.trim() || undefined;
  }
  if (args.colorCode !== undefined) {
    patch.colorCode = args.colorCode?.trim() || undefined;
  }
  if (args.notes !== undefined) {
    patch.notes = args.notes?.trim() || undefined;
  }
  if (args.drawingStorageId !== undefined) {
    patch.drawingStorageId =
      args.drawingStorageId === null ? undefined : args.drawingStorageId;
  }
  if (args.cadDataJson !== undefined) {
    patch.cadDataJson = args.cadDataJson === null ? undefined : args.cadDataJson;
  }

  await ctx.db.patch(args.id, patch);
  return args.id;
}

export async function removeTemplateCore(
  ctx: MutationCtx,
  id: Id<"machiningTemplates">
) {
  const existing = await ctx.db.get(id);
  if (!existing) return;
  await ctx.db.delete(id);
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireAuth(ctx);
    return await listTemplatesCore(ctx);
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAuth(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    materialThickness: v.optional(v.string()),
    colorCode: v.optional(v.string()),
    notes: v.optional(v.string()),
    drawingStorageId: v.optional(v.id("_storage")),
    cadDataJson: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    return await createTemplateCore(ctx, { ...args, createdBy: userId });
  },
});

export const update = mutation({
  args: {
    id: v.id("machiningTemplates"),
    name: v.optional(v.string()),
    materialThickness: v.optional(v.union(v.string(), v.null())),
    colorCode: v.optional(v.union(v.string(), v.null())),
    notes: v.optional(v.union(v.string(), v.null())),
    drawingStorageId: v.optional(v.union(v.id("_storage"), v.null())),
    cadDataJson: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    return await updateTemplateCore(ctx, args);
  },
});

export const remove = mutation({
  args: { id: v.id("machiningTemplates") },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    await removeTemplateCore(ctx, args.id);
  },
});
