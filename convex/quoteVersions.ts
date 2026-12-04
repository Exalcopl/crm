import { v } from "convex/values";
import {
  query,
  mutation,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

const ITEM_SCHEMA = v.object({
  lp: v.number(),
  description: v.string(),
  quantity: v.union(v.number(), v.null()),
  unit: v.optional(v.string()),
  priceNetto: v.union(v.number(), v.null()),
  valueNetto: v.union(v.number(), v.null()),
});

// ─── Queries ────────────────────────────────────────────────────────────────

export const listByQuote = query({
  args: { quoteId: v.id("quotes") },
  handler: async (ctx, { quoteId }) => {
    return await ctx.db
      .query("quoteVersions")
      .withIndex("by_quote", (q) => q.eq("quoteId", quoteId))
      .order("desc")
      .collect();
  },
});

export const get = query({
  args: { id: v.id("quoteVersions") },
  handler: async (ctx, { id }) => {
    return await ctx.db.get(id);
  },
});

// Returns set of fileItemIds that already have a version for this quote
export const _listFileIds = internalQuery({
  args: { quoteId: v.id("quotes") },
  handler: async (ctx, { quoteId }) => {
    const versions = await ctx.db
      .query("quoteVersions")
      .withIndex("by_quote", (q) => q.eq("quoteId", quoteId))
      .collect();
    return versions.map((v) => v.fileItemId).filter(Boolean) as string[];
  },
});

// ─── Internal helpers ────────────────────────────────────────────────────────

async function nextVersionNumber(
  ctx: any,
  quoteId: string,
) {
  const existing = await ctx.db
    .query("quoteVersions")
    .withIndex("by_quote", (q: any) => q.eq("quoteId", quoteId))
    .collect();
  return existing.length + 1;
}

// ─── Internal mutation: called from sharepoint action ────────────────────────

export async function saveOcrVersionCore(
  ctx: MutationCtx,
  args: {
    quoteId: Id<"quotes">;
    fileItemId: string;
    fileName: string;
    fileSize?: number;
    fileCreatedAt?: number | string;
    valueNetto: number;
    valueVat: number;
    valueBrutto: number;
    vatRate: number;
    items: Array<{
      lp: number;
      description: string;
      quantity: number | null;
      unit?: string;
      priceNetto: number | null;
      valueNetto: number | null;
    }>;
    additionalData?: unknown;
    createdBy?: Id<"users">;
  }
) {
  const lakiernia = (args.additionalData as Record<string, unknown> | undefined)?.lakiernia as
    | { zaplanowana?: boolean | null; szczegoly?: string | null }
    | undefined;
  if (lakiernia && typeof lakiernia.zaplanowana === "boolean") {
    const quote = await ctx.db.get(args.quoteId);
    if (quote) {
      const details =
        typeof lakiernia.szczegoly === "string" && lakiernia.szczegoly.trim()
          ? lakiernia.szczegoly.trim()
          : undefined;
      if (lakiernia.zaplanowana === true) {
        await ctx.db.patch(args.quoteId, {
          requiresPaintShop: true,
          ...(details ? { paintShopDetails: details } : {}),
        });
      } else if (quote.requiresPaintShop === undefined) {
        await ctx.db.patch(args.quoteId, {
          requiresPaintShop: false,
          ...(details ? { paintShopDetails: details } : {}),
        });
      }
    }
  }

  const wypelnienia = (args.additionalData as Record<string, unknown> | undefined)?.wypelnienia as
    | { wystepuja?: boolean | null; lista?: unknown; szczegoly?: string | null }
    | undefined;
  if (wypelnienia) {
    const parsedEntries: Array<{ description: string; itemLps: number[] }> = [];
    if (Array.isArray(wypelnienia.lista)) {
      for (const entry of wypelnienia.lista) {
        if (typeof entry === "string") {
          const trimmed = entry.trim();
          if (trimmed) parsedEntries.push({ description: trimmed, itemLps: [] });
        } else if (entry && typeof entry === "object") {
          const obj = entry as { opis?: unknown; description?: unknown; pozycje_lp?: unknown; itemLps?: unknown };
          const descRaw = typeof obj.opis === "string" ? obj.opis : typeof obj.description === "string" ? obj.description : "";
          const trimmed = descRaw.trim();
          if (!trimmed) continue;
          const rawLps = Array.isArray(obj.pozycje_lp)
            ? obj.pozycje_lp
            : Array.isArray(obj.itemLps)
              ? obj.itemLps
              : [];
          const cleanLps = Array.from(
            new Set(
              rawLps
                .map((n) => (typeof n === "number" ? n : Number(n)))
                .filter((n) => Number.isInteger(n) && n > 0)
            )
          ).sort((a, b) => a - b);
          parsedEntries.push({ description: trimmed, itemLps: cleanLps });
        }
      }
    } else if (typeof wypelnienia.szczegoly === "string" && wypelnienia.szczegoly.trim()) {
      for (const part of wypelnienia.szczegoly.split(/[;\n]+/)) {
        const trimmed = part.trim();
        if (trimmed) parsedEntries.push({ description: trimmed, itemLps: [] });
      }
    }

    // Keep every position's infill as a separate item (no deduplication across positions).
    // If an OCR entry still lists multiple pozycje_lp (e.g. [1, 2, 3]), expand it to one item per lp.
    const expandedEntries: Array<{ description: string; itemLps: number[] }> = [];
    for (const entry of parsedEntries) {
      if (entry.itemLps.length > 1) {
        for (const lp of entry.itemLps) {
          expandedEntries.push({ description: entry.description, itemLps: [lp] });
        }
      } else {
        expandedEntries.push(entry);
      }
    }

    const hasInfills = wypelnienia.wystepuja === true || expandedEntries.length > 0;

    if (hasInfills || typeof wypelnienia.wystepuja === "boolean") {
      const quote = await ctx.db.get(args.quoteId);
      if (quote) {
        if (hasInfills) {
          const items = expandedEntries.map((entry, idx) => ({
            id: `infill-${idx + 1}`,
            description: entry.description,
            ...(entry.itemLps.length > 0 ? { itemLps: entry.itemLps } : {}),
          }));
          const details =
            expandedEntries.length > 0
              ? Array.from(new Set(expandedEntries.map((e) => e.description))).join("; ")
              : typeof wypelnienia.szczegoly === "string" && wypelnienia.szczegoly.trim()
                ? wypelnienia.szczegoly.trim()
                : undefined;
          await ctx.db.patch(args.quoteId, {
            requiresInfills: true,
            ...(details ? { infillsDetails: details } : {}),
            ...(items.length > 0 ? { infillsItems: items } : {}),
          });
        } else if (quote.requiresInfills === undefined) {
          await ctx.db.patch(args.quoteId, {
            requiresInfills: false,
          });
        }
      }
    }
  }

  // Upsert: if a version with this fileItemId already exists, update it
  const existing = await ctx.db
    .query("quoteVersions")
    .withIndex("by_quote_file", (q) =>
      q.eq("quoteId", args.quoteId).eq("fileItemId", args.fileItemId),
    )
    .first();

  if (existing) {
    await ctx.db.patch(existing._id, {
      fileName: args.fileName,
      fileSize: args.fileSize,
      fileCreatedAt: args.fileCreatedAt,
      title: `Wersja z pliku: ${args.fileName}`,
      valueNetto: args.valueNetto,
      valueVat: args.valueVat,
      valueBrutto: args.valueBrutto,
      vatRate: args.vatRate,
      items: args.items,
      additionalData: args.additionalData,
      createdAt: Date.now(),
    });
    return existing._id;
  }

  const versionNumber = await nextVersionNumber(ctx, args.quoteId);
  const id = await ctx.db.insert("quoteVersions", {
    quoteId: args.quoteId,
    versionNumber,
    source: "ocr",
    fileItemId: args.fileItemId,
    fileName: args.fileName,
    fileSize: args.fileSize,
    fileCreatedAt: args.fileCreatedAt,
    title: `Wersja z pliku: ${args.fileName}`,
    valueNetto: args.valueNetto,
    valueVat: args.valueVat,
    valueBrutto: args.valueBrutto,
    vatRate: args.vatRate,
    items: args.items,
    additionalData: args.additionalData,
    notes: undefined,
    status: "draft",
    createdAt: Date.now(),
    createdBy: args.createdBy,
  });
  return id;
}

export const _saveOcrVersion = internalMutation({
  args: {
    quoteId: v.id("quotes"),
    fileItemId: v.string(),
    fileName: v.string(),
    fileSize: v.optional(v.number()),
    fileCreatedAt: v.optional(v.union(v.number(), v.string())),
    valueNetto: v.number(),
    valueVat: v.number(),
    valueBrutto: v.number(),
    vatRate: v.number(),
    items: v.array(ITEM_SCHEMA),
    additionalData: v.optional(v.any()),
    createdBy: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    return saveOcrVersionCore(ctx, args);
  },
});

// ─── Public mutations ────────────────────────────────────────────────────────

export const updateNotes = mutation({
  args: {
    id: v.id("quoteVersions"),
    notes: v.string(),
  },
  handler: async (ctx, { id, notes }) => {
    const version = await ctx.db.get(id);
    if (!version) throw new Error("Wersja nie istnieje");
    await ctx.db.patch(id, { notes });
  },
});

export const updateItems = mutation({
  args: {
    id: v.id("quoteVersions"),
    items: v.array(ITEM_SCHEMA),
    valueNetto: v.number(),
    valueVat: v.number(),
    valueBrutto: v.number(),
  },
  handler: async (ctx, { id, items, valueNetto, valueVat, valueBrutto }) => {
    const version = await ctx.db.get(id);
    if (!version) throw new Error("Wersja nie istnieje");
    if (version.status === "accepted") throw new Error("Nie można edytować zaakceptowanej wyceny");
    await ctx.db.patch(id, { items, valueNetto, valueVat, valueBrutto });
  },
});

export const acceptVersion = mutation({
  args: { id: v.id("quoteVersions") },
  handler: async (ctx, { id }) => {
    const version = await ctx.db.get(id);
    if (!version) throw new Error("Wersja nie istnieje");

    // Mark all other versions of this quote as rejected (if they were accepted)
    const allVersions = await ctx.db
      .query("quoteVersions")
      .withIndex("by_quote", (q) => q.eq("quoteId", version.quoteId))
      .collect();

    for (const v of allVersions) {
      if (v._id !== id && v.status === "accepted") {
        await ctx.db.patch(v._id, { status: "draft" });
      }
    }

    // Accept this version
    await ctx.db.patch(id, { status: "accepted" });

    // Update the main quote value, items and vatRate from the accepted version
    await ctx.db.patch(version.quoteId, {
      value: version.valueNetto,
      items: version.items,
      vatRate: version.vatRate,
    });
  },
});

export const rejectVersion = mutation({
  args: { id: v.id("quoteVersions") },
  handler: async (ctx, { id }) => {
    const version = await ctx.db.get(id);
    if (!version) throw new Error("Wersja nie istnieje");
    await ctx.db.patch(id, { status: "draft" });

    // If this was the accepted version, also clear the quote value and items
    if (version.status === "accepted") {
      await ctx.db.patch(version.quoteId, { value: null, items: [] });
    }
  },
});

export const deleteVersion = mutation({
  args: { id: v.id("quoteVersions") },
  handler: async (ctx, { id }) => {
    const version = await ctx.db.get(id);
    if (!version) throw new Error("Wersja nie istnieje");
    if (version.status === "accepted") {
      throw new Error("Nie można usunąć zaakceptowanej wyceny. Najpierw cofnij jej akceptację.");
    }
    await ctx.db.delete(id);
  },
});
