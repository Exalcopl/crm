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
import {
  OFFER_ITEM_VALIDATOR,
  drawingBboxValidator,
  type OfferItemData,
  type DrawingBbox,
} from "./_lib/itemSchema";

const ITEM_SCHEMA = OFFER_ITEM_VALIDATOR;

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
    items: OfferItemData[];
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

export const attachDrawingsToOcrVersion = mutation({
  args: {
    quoteId: v.id("quotes"),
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
  handler: async (ctx, { quoteId, fileItemId, drawings }) => {
    const callerId = await getAuthUserId(ctx);
    if (!callerId) throw new Error("Brak autoryzacji");

    const version = await ctx.db
      .query("quoteVersions")
      .withIndex("by_quote_file", (q) =>
        q.eq("quoteId", quoteId).eq("fileItemId", fileItemId)
      )
      .first();
    if (!version) return;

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

    const nextItems = version.items.map((item) => {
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

    await ctx.db.patch(version._id, { items: nextItems });
    if (version.status === "accepted") {
      await ctx.db.patch(quoteId, { items: nextItems });
    }
  },
});
