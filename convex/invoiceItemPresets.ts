import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

export const ALLOWED_VAT_RATES = ["23", "8", "5", "0", "zw", "np", "oo"] as const;
export type InvoiceVatRate = (typeof ALLOWED_VAT_RATES)[number];

function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

function normalizeVatRate(vatRate: string): string {
  const clean = vatRate.trim().toLowerCase().replace(/%$/, "");
  if (!(ALLOWED_VAT_RATES as readonly string[]).includes(clean)) {
    throw new Error(
      `Nieprawidłowa stawka VAT „${vatRate}”. Dozwolone wartości: ${ALLOWED_VAT_RATES.join(", ")}.`
    );
  }
  return clean;
}

export async function listInvoiceItemPresetsCore(
  ctx: QueryCtx,
  onlyActive?: boolean
) {
  const items = await ctx.db
    .query("invoiceItemPresets")
    .withIndex("by_name")
    .collect();

  if (onlyActive) {
    return items.filter((item) => item.isActive);
  }
  return items;
}

export async function createInvoiceItemPresetCore(
  ctx: MutationCtx,
  args: {
    name: string;
    vatRate: string;
    unit?: string;
    isActive?: boolean;
    createdBy?: Id<"users">;
  }
): Promise<Id<"invoiceItemPresets">> {
  const cleanName = args.name.trim().replace(/\s+/g, " ");
  if (!cleanName) {
    throw new Error("Podaj nazwę pozycji na fakturze.");
  }

  const nameNormalized = normalizeName(cleanName);
  const existing = await ctx.db
    .query("invoiceItemPresets")
    .withIndex("by_name_normalized", (q) => q.eq("nameNormalized", nameNormalized))
    .first();

  if (existing) {
    throw new Error(`Pozycja „${cleanName}” już istnieje na liście.`);
  }

  const vatRate = normalizeVatRate(args.vatRate);
  const cleanUnit = args.unit?.trim() || undefined;
  const now = Date.now();

  return await ctx.db.insert("invoiceItemPresets", {
    name: cleanName,
    nameNormalized,
    vatRate,
    unit: cleanUnit,
    isActive: args.isActive ?? true,
    createdBy: args.createdBy,
    createdAt: now,
    updatedAt: now,
  });
}

export async function updateInvoiceItemPresetCore(
  ctx: MutationCtx,
  args: {
    id: Id<"invoiceItemPresets">;
    name?: string;
    vatRate?: string;
    unit?: string | null;
    isActive?: boolean;
  }
): Promise<Id<"invoiceItemPresets">> {
  const existing = await ctx.db.get(args.id);
  if (!existing) {
    throw new Error("Pozycja faktury nie istnieje.");
  }

  const patch: Record<string, unknown> = { updatedAt: Date.now() };

  if (args.name !== undefined) {
    const cleanName = args.name.trim().replace(/\s+/g, " ");
    if (!cleanName) {
      throw new Error("Nazwa pozycji na fakturze nie może być pusta.");
    }
    const nameNormalized = normalizeName(cleanName);
    if (nameNormalized !== existing.nameNormalized) {
      const dup = await ctx.db
        .query("invoiceItemPresets")
        .withIndex("by_name_normalized", (q) => q.eq("nameNormalized", nameNormalized))
        .first();
      if (dup) {
        throw new Error(`Pozycja „${cleanName}” już istnieje na liście.`);
      }
    }
    patch.name = cleanName;
    patch.nameNormalized = nameNormalized;
  }

  if (args.vatRate !== undefined) {
    patch.vatRate = normalizeVatRate(args.vatRate);
  }

  if (args.unit !== undefined) {
    patch.unit = args.unit ? args.unit.trim() || undefined : undefined;
  }

  if (args.isActive !== undefined) {
    patch.isActive = args.isActive;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await ctx.db.patch(args.id, patch as any);
  return args.id;
}

export async function removeInvoiceItemPresetCore(
  ctx: MutationCtx,
  id: Id<"invoiceItemPresets">
): Promise<{ deleted: true }> {
  const existing = await ctx.db.get(id);
  if (!existing) {
    throw new Error("Pozycja faktury nie istnieje.");
  }
  await ctx.db.delete(id);
  return { deleted: true };
}

export const list = query({
  args: {
    onlyActive: v.optional(v.boolean()),
  },
  handler: async (ctx, { onlyActive }) => {
    await getAuthUserId(ctx);
    return await listInvoiceItemPresetsCore(ctx, onlyActive);
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    vatRate: v.string(),
    unit: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Brak autoryzacji");
    return await createInvoiceItemPresetCore(ctx, {
      ...args,
      createdBy: userId,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("invoiceItemPresets"),
    name: v.optional(v.string()),
    vatRate: v.optional(v.string()),
    unit: v.optional(v.union(v.string(), v.null())),
    isActive: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Brak autoryzacji");
    return await updateInvoiceItemPresetCore(ctx, args);
  },
});

export const remove = mutation({
  args: {
    id: v.id("invoiceItemPresets"),
  },
  handler: async (ctx, { id }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Brak autoryzacji");
    return await removeInvoiceItemPresetCore(ctx, id);
  },
});
