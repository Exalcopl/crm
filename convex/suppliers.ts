import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { action, mutation, query } from "./_generated/server";
import { lookupCompanyByNip } from "./_lib/companyLookup";

// ─── Helpers ────────────────────────────────────────────────────────────────

function normalizeNip(nip: string): string {
  return nip.replace(/\D/g, "");
}

/** Walidacja NIP: 10 cyfr + suma kontrolna */
function validateNip(nip: string): boolean {
  const digits = normalizeNip(nip);
  if (digits.length !== 10) return false;
  const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  const sum = weights.reduce(
    (acc, w, i) => acc + w * parseInt(digits[i]!, 10),
    0
  );
  return sum % 11 === parseInt(digits[9]!, 10);
}

// ─── Queries ─────────────────────────────────────────────────────────────────

export const list = query({
  args: {
    search: v.optional(v.string()),
    onlyActive: v.optional(v.boolean()),
    orderCategoryId: v.optional(v.id("orderCategories")),
  },
  handler: async (ctx, { search, onlyActive, orderCategoryId }) => {
    await getAuthUserId(ctx);

    const [allSuppliers, allCategories] = await Promise.all([
      ctx.db.query("suppliers").withIndex("by_name").collect(),
      ctx.db.query("orderCategories").collect(),
    ]);

    const categoryMap = new Map(allCategories.map((c) => [c._id, c]));

    let suppliers = allSuppliers.map((s) => {
      const orderCategories = (s.orderCategoryIds ?? [])
        .map((cid) => categoryMap.get(cid))
        .filter((c): c is NonNullable<typeof c> => Boolean(c))
        .map((c) => ({ _id: c._id, name: c.name, color: c.color }));
      return {
        ...s,
        orderCategories,
      };
    });

    if (onlyActive) {
      suppliers = suppliers.filter((s) => s.isActive);
    }

    if (orderCategoryId) {
      suppliers = suppliers.filter((s) =>
        (s.orderCategoryIds ?? []).includes(orderCategoryId)
      );
    }

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      suppliers = suppliers.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.nip.includes(q) ||
          (s.city ?? "").toLowerCase().includes(q) ||
          (s.email ?? "").toLowerCase().includes(q) ||
          (s.orderEmail ?? "").toLowerCase().includes(q) ||
          (s.category ?? "").toLowerCase().includes(q) ||
          s.orderCategories.some((c) => c.name.toLowerCase().includes(q))
      );
    }

    return suppliers;
  },
});

export const get = query({
  args: { id: v.id("suppliers") },
  handler: async (ctx, { id }) => {
    await getAuthUserId(ctx);
    const supplier = await ctx.db.get(id);
    if (!supplier) return null;

    const categoryDocs = await Promise.all(
      (supplier.orderCategoryIds ?? []).map((cid) => ctx.db.get(cid))
    );
    const orderCategories = categoryDocs
      .filter((c): c is NonNullable<typeof c> => Boolean(c))
      .map((c) => ({ _id: c._id, name: c.name, color: c.color }));

    return {
      ...supplier,
      orderCategories,
    };
  },
});

export const getByNip = query({
  args: { nip: v.string() },
  handler: async (ctx, { nip }) => {
    await getAuthUserId(ctx);
    const norm = normalizeNip(nip);
    return await ctx.db
      .query("suppliers")
      .withIndex("by_nip", (q) => q.eq("nipNormalized", norm))
      .first();
  },
});

// ─── Mutations ───────────────────────────────────────────────────────────────

export const create = mutation({
  args: {
    nip: v.string(),
    name: v.string(),
    street: v.optional(v.string()),
    city: v.optional(v.string()),
    postalCode: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    orderEmail: v.optional(v.string()),
    iban: v.optional(v.string()),
    paymentDays: v.optional(v.number()),
    category: v.optional(v.string()),
    orderCategoryIds: v.optional(v.array(v.id("orderCategories"))),
    notes: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
    clientId: v.optional(v.id("clients")),
  },
  handler: async (ctx, args) => {
    await getAuthUserId(ctx);

    const nipNorm = normalizeNip(args.nip);

    if (!validateNip(args.nip)) {
      throw new Error("Nieprawidłowy NIP — suma kontrolna nie zgadza się.");
    }

    // Sprawdź unikalność NIP
    const existing = await ctx.db
      .query("suppliers")
      .withIndex("by_nip", (q) => q.eq("nipNormalized", nipNorm))
      .first();
    if (existing) {
      throw new Error(`Dostawca z NIP ${args.nip} już istnieje.`);
    }

    const uniqueCategoryIds = args.orderCategoryIds
      ? Array.from(new Set(args.orderCategoryIds))
      : undefined;

    const now = Date.now();
    return await ctx.db.insert("suppliers", {
      nip: args.nip,
      nipNormalized: nipNorm,
      name: args.name,
      street: args.street,
      city: args.city,
      postalCode: args.postalCode,
      phone: args.phone,
      email: args.email,
      orderEmail: args.orderEmail?.trim() || undefined,
      iban: args.iban,
      paymentDays: args.paymentDays,
      category: args.category,
      orderCategoryIds: uniqueCategoryIds,
      notes: args.notes,
      isActive: args.isActive ?? true,
      clientId: args.clientId,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: {
    id: v.id("suppliers"),
    name: v.optional(v.string()),
    nip: v.optional(v.string()),
    street: v.optional(v.string()),
    city: v.optional(v.string()),
    postalCode: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    orderEmail: v.optional(v.string()),
    iban: v.optional(v.string()),
    paymentDays: v.optional(v.number()),
    category: v.optional(v.string()),
    orderCategoryIds: v.optional(v.array(v.id("orderCategories"))),
    notes: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
    clientId: v.optional(v.id("clients")),
  },
  handler: async (ctx, { id, nip, orderCategoryIds, orderEmail, ...fields }) => {
    await getAuthUserId(ctx);

    const existing = await ctx.db.get(id);
    if (!existing) throw new Error("Dostawca nie istnieje.");

    const patch: Record<string, unknown> = { ...fields, updatedAt: Date.now() };
    if (orderEmail !== undefined) {
      patch.orderEmail = orderEmail.trim() || undefined;
    }
    if (orderCategoryIds !== undefined) {
      patch.orderCategoryIds = Array.from(new Set(orderCategoryIds));
    }

    if (nip !== undefined) {
      const nipNorm = normalizeNip(nip);
      if (!validateNip(nip)) {
        throw new Error("Nieprawidłowy NIP — suma kontrolna nie zgadza się.");
      }
      // Sprawdź unikalność tylko jeśli NIP się zmienił
      if (nipNorm !== existing.nipNormalized) {
        const dup = await ctx.db
          .query("suppliers")
          .withIndex("by_nip", (q) => q.eq("nipNormalized", nipNorm))
          .first();
        if (dup) throw new Error(`Dostawca z NIP ${nip} już istnieje.`);
      }
      patch.nip = nip;
      patch.nipNormalized = nipNorm;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await ctx.db.patch(id, patch as any);
    return id;
  },
});

export const remove = mutation({
  args: { id: v.id("suppliers") },
  handler: async (ctx, { id }) => {
    await getAuthUserId(ctx);
    const existing = await ctx.db.get(id);
    if (!existing) throw new Error("Dostawca nie istnieje.");
    await ctx.db.delete(id);
  },
});

// ─── GUS / REGON Action ──────────────────────────────────────────────────────

/**
 * Pobiera dane firmy po NIP (GUS BIR1 -> Biała Lista VAT MF -> CEIDG).
 * Zwraca dane adresowe lub null jeśli nie znaleziono.
 */
export const fetchFromGus = action({
  args: { nip: v.string() },
  handler: async (_ctx, { nip }) => {
    const nipNorm = nip.replace(/\D/g, "");

    // Walidacja NIP po stronie akcji
    if (nipNorm.length !== 10) {
      throw new Error("NIP musi mieć dokładnie 10 cyfr.");
    }

    const outcome = await lookupCompanyByNip(nipNorm);
    if (!outcome.found) {
      if (
        outcome.errors.length > 0 &&
        outcome.errors.length === outcome.checkedSources.length
      ) {
        throw new Error(
          "Nie można połączyć z bazami firm (MF / GUS BIR1). Spróbuj ponownie."
        );
      }
      return null;
    }

    return {
      name: outcome.data.name,
      nip: outcome.data.nip,
      street: outcome.data.street || undefined,
      postalCode: outcome.data.postalCode || undefined,
      city: outcome.data.city || undefined,
      source: outcome.data.source,
    };
  },
});
