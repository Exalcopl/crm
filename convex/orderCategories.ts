import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

export const DEFAULT_CATEGORY_COLORS = [
  "#38bdf8", // sky
  "#a78bfa", // violet
  "#34d399", // emerald
  "#f59e0b", // amber
  "#f472b6", // pink
  "#fb7185", // rose
  "#60a5fa", // blue
  "#2dd4bf", // teal
];

function normalizeCategoryName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export async function createOrderCategoryCore(
  ctx: MutationCtx,
  args: {
    name: string;
    color?: string;
    description?: string;
  }
): Promise<Id<"orderCategories">> {
  const cleanName = args.name.trim().replace(/\s+/g, " ");
  if (!cleanName) {
    throw new Error("Podaj nazwę kategorii zamówienia.");
  }

  const nameNormalized = normalizeCategoryName(cleanName);
  const existing = await ctx.db
    .query("orderCategories")
    .withIndex("by_name_normalized", (q) => q.eq("nameNormalized", nameNormalized))
    .first();

  if (existing) {
    throw new Error(`Kategoria „${cleanName}” już istnieje.`);
  }

  const now = Date.now();
  return await ctx.db.insert("orderCategories", {
    name: cleanName,
    nameNormalized,
    color: args.color?.trim() || DEFAULT_CATEGORY_COLORS[0],
    description: args.description?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  });
}

export async function updateOrderCategoryCore(
  ctx: MutationCtx,
  args: {
    id: Id<"orderCategories">;
    name?: string;
    color?: string;
    description?: string;
  }
): Promise<Id<"orderCategories">> {
  const existing = await ctx.db.get(args.id);
  if (!existing) {
    throw new Error("Kategoria zamówienia nie istnieje.");
  }

  const patch: Record<string, unknown> = { updatedAt: Date.now() };

  if (args.name !== undefined) {
    const cleanName = args.name.trim().replace(/\s+/g, " ");
    if (!cleanName) {
      throw new Error("Nazwa kategorii nie może być pusta.");
    }
    const nameNormalized = normalizeCategoryName(cleanName);
    if (nameNormalized !== existing.nameNormalized) {
      const dup = await ctx.db
        .query("orderCategories")
        .withIndex("by_name_normalized", (q) => q.eq("nameNormalized", nameNormalized))
        .first();
      if (dup) {
        throw new Error(`Kategoria „${cleanName}” już istnieje.`);
      }
    }
    patch.name = cleanName;
    patch.nameNormalized = nameNormalized;
  }

  if (args.color !== undefined) {
    patch.color = args.color.trim() || DEFAULT_CATEGORY_COLORS[0];
  }

  if (args.description !== undefined) {
    patch.description = args.description.trim() || undefined;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await ctx.db.patch(args.id, patch as any);
  return args.id;
}

export async function removeOrderCategoryCore(
  ctx: MutationCtx,
  id: Id<"orderCategories">
): Promise<{ unlinkedSuppliers: number }> {
  const existing = await ctx.db.get(id);
  if (!existing) {
    throw new Error("Kategoria zamówienia nie istnieje.");
  }

  // Automatycznie odepnij kategorię od wszystkich dostawców
  const suppliers = await ctx.db.query("suppliers").collect();
  let unlinkedSuppliers = 0;
  const now = Date.now();
  for (const s of suppliers) {
    if (s.orderCategoryIds && s.orderCategoryIds.includes(id)) {
      const nextIds = s.orderCategoryIds.filter((cid) => cid !== id);
      await ctx.db.patch(s._id, {
        orderCategoryIds: nextIds,
        updatedAt: now,
      });
      unlinkedSuppliers++;
    }
  }

  await ctx.db.delete(id);
  return { unlinkedSuppliers };
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    await getAuthUserId(ctx);

    const [categories, suppliers] = await Promise.all([
      ctx.db.query("orderCategories").withIndex("by_name").collect(),
      ctx.db.query("suppliers").collect(),
    ]);

    const counts = new Map<Id<"orderCategories">, number>();
    for (const s of suppliers) {
      for (const cid of s.orderCategoryIds ?? []) {
        counts.set(cid, (counts.get(cid) ?? 0) + 1);
      }
    }

    return categories.map((c) => ({
      ...c,
      supplierCount: counts.get(c._id) ?? 0,
    }));
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    color: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await getAuthUserId(ctx);
    return await createOrderCategoryCore(ctx, args);
  },
});

export const update = mutation({
  args: {
    id: v.id("orderCategories"),
    name: v.optional(v.string()),
    color: v.optional(v.string()),
    description: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await getAuthUserId(ctx);
    return await updateOrderCategoryCore(ctx, args);
  },
});

export const remove = mutation({
  args: {
    id: v.id("orderCategories"),
  },
  handler: async (ctx, { id }) => {
    await getAuthUserId(ctx);
    return await removeOrderCategoryCore(ctx, id);
  },
});
