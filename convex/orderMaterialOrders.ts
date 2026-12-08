import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

export const materialOrderItemValidator = v.object({
  lp: v.number(),
  description: v.optional(v.string()),
  unit: v.optional(v.string()),
  widthMm: v.optional(v.number()),
  heightMm: v.optional(v.number()),
  quantity: v.number(),
  areaUnitM2: v.optional(v.number()),
  areaTotalM2: v.optional(v.number()),
  weightTotalKg: v.optional(v.number()),
  pricePerM2: v.optional(v.number()),
  pricePerUnit: v.optional(v.number()),
  priceTotal: v.number(),
  glassPosition: v.optional(v.string()),
});

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export const listByOrder = query({
  args: { orderId: v.id("orders") },
  handler: async (ctx, { orderId }) => {
    const docs = await ctx.db
      .query("orderMaterialOrders")
      .withIndex("by_order", (q) => q.eq("orderId", orderId))
      .collect();
    return docs.sort((a, b) => b.createdAt - a.createdAt);
  },
});

export interface UpsertFromOcrArgs {
  orderId: Id<"orders">;
  fileItemId?: string;
  fileName?: string;
  orderNumber: string;
  documentDate?: string;
  supplierName: string;
  supplierPhone?: string;
  supplierEmail?: string;
  recipientName?: string;
  recipientAddress?: string;
  materialName: string;
  materialVariant?: string;
  thicknessLabel?: string;
  items: Array<{
    lp: number;
    widthMm?: number;
    heightMm?: number;
    quantity: number;
    areaUnitM2?: number;
    areaTotalM2?: number;
    weightTotalKg?: number;
    pricePerM2?: number;
    pricePerUnit?: number;
    priceTotal: number;
    glassPosition?: string;
  }>;
  totals?: {
    quantity?: number;
    areaTotalM2?: number;
    weightTotalKg?: number;
    priceTotal?: number;
    positionsCount?: number;
  };
}

export async function upsertFromOcrCore(ctx: MutationCtx, args: UpsertFromOcrArgs) {
  const now = Date.now();

  const existing = args.fileItemId
    ? await ctx.db
        .query("orderMaterialOrders")
        .withIndex("by_order_file", (q) =>
          q.eq("orderId", args.orderId).eq("fileItemId", args.fileItemId)
        )
        .first()
    : null;

  const existingPickedByLp = new Map<number, { pickedUp: boolean; pickedUpAt?: number }>();
  if (existing) {
    for (const it of existing.items) {
      existingPickedByLp.set(it.lp, { pickedUp: it.pickedUp, pickedUpAt: it.pickedUpAt });
    }
  }

  const normalizedItems = args.items.map((it, idx) => {
    const lp = Number.isFinite(it.lp) && it.lp > 0 ? Math.round(it.lp) : idx + 1;
    const prev = existingPickedByLp.get(lp);
    return {
      lp,
      ...(it.widthMm !== undefined ? { widthMm: it.widthMm } : {}),
      ...(it.heightMm !== undefined ? { heightMm: it.heightMm } : {}),
      quantity: Number.isFinite(it.quantity) && it.quantity > 0 ? it.quantity : 1,
      ...(it.areaUnitM2 !== undefined ? { areaUnitM2: round2(it.areaUnitM2) } : {}),
      ...(it.areaTotalM2 !== undefined ? { areaTotalM2: round2(it.areaTotalM2) } : {}),
      ...(it.weightTotalKg !== undefined ? { weightTotalKg: round2(it.weightTotalKg) } : {}),
      ...(it.pricePerM2 !== undefined ? { pricePerM2: round2(it.pricePerM2) } : {}),
      ...(it.pricePerUnit !== undefined ? { pricePerUnit: round2(it.pricePerUnit) } : {}),
      priceTotal: round2(Number.isFinite(it.priceTotal) ? it.priceTotal : 0),
      ...(it.glassPosition ? { glassPosition: it.glassPosition.trim() } : {}),
      pickedUp: prev?.pickedUp ?? false,
      ...(prev?.pickedUpAt !== undefined ? { pickedUpAt: prev.pickedUpAt } : {}),
    };
  });

  const computedQty = normalizedItems.reduce((acc, it) => acc + it.quantity, 0);
  const computedArea = round2(normalizedItems.reduce((acc, it) => acc + (it.areaTotalM2 ?? 0), 0));
  const computedWeight = round2(
    normalizedItems.reduce((acc, it) => acc + (it.weightTotalKg ?? 0), 0)
  );
  const computedPrice = round2(normalizedItems.reduce((acc, it) => acc + it.priceTotal, 0));

  const totals = {
    quantity:
      args.totals?.quantity !== undefined && Number.isFinite(args.totals.quantity)
        ? args.totals.quantity
        : computedQty,
    areaTotalM2:
      args.totals?.areaTotalM2 !== undefined && Number.isFinite(args.totals.areaTotalM2)
        ? round2(args.totals.areaTotalM2)
        : computedArea,
    weightTotalKg:
      args.totals?.weightTotalKg !== undefined && Number.isFinite(args.totals.weightTotalKg)
        ? round2(args.totals.weightTotalKg)
        : computedWeight,
    priceTotal:
      args.totals?.priceTotal !== undefined && Number.isFinite(args.totals.priceTotal)
        ? round2(args.totals.priceTotal)
        : computedPrice,
    positionsCount:
      args.totals?.positionsCount !== undefined && Number.isFinite(args.totals.positionsCount)
        ? args.totals.positionsCount
        : normalizedItems.length,
  };

  const allPickedUp =
    normalizedItems.length > 0 && normalizedItems.every((it) => it.pickedUp === true);

  const payload = {
    orderId: args.orderId,
    sourceType: "ocr" as const,
    ...(args.fileItemId ? { fileItemId: args.fileItemId } : {}),
    ...(args.fileName ? { fileName: args.fileName } : {}),
    orderNumber: args.orderNumber.trim() || args.fileName || "Zamówienie",
    ...(args.documentDate ? { documentDate: args.documentDate.trim() } : {}),
    supplierName: args.supplierName.trim() || "Nieznany dostawca",
    ...(args.supplierPhone ? { supplierPhone: args.supplierPhone.trim() } : {}),
    ...(args.supplierEmail ? { supplierEmail: args.supplierEmail.trim() } : {}),
    ...(args.recipientName ? { recipientName: args.recipientName.trim() } : {}),
    ...(args.recipientAddress ? { recipientAddress: args.recipientAddress.trim() } : {}),
    materialName: args.materialName.trim() || "Materiał",
    ...(args.materialVariant ? { materialVariant: args.materialVariant.trim() } : {}),
    ...(args.thicknessLabel ? { thicknessLabel: args.thicknessLabel.trim() } : {}),
    pickedUp: allPickedUp,
    ...(allPickedUp ? { pickedUpAt: existing?.pickedUpAt ?? now } : {}),
    items: normalizedItems,
    totals,
    updatedAt: now,
  };

  let id: Id<"orderMaterialOrders">;
  if (existing) {
    await ctx.db.patch(existing._id, payload);
    id = existing._id;
  } else {
    id = await ctx.db.insert("orderMaterialOrders", {
      ...payload,
      createdAt: now,
    });
  }

  await ctx.db.insert("orderActivity", {
    orderId: args.orderId,
    type: "material_order_imported",
    title: existing ? "Zaktualizowano zamówienie przez OCR" : "Wczytano zamówienie przez OCR",
    detail: `${payload.orderNumber} (${payload.supplierName}) · ${totals.positionsCount} poz. · ${totals.priceTotal.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`,
    authorId: null,
    authorName: "OCR SharePoint",
    createdAt: now,
  });

  return {
    id,
    orderNumber: payload.orderNumber,
    supplierName: payload.supplierName,
    materialName: payload.materialName,
    positionsCount: totals.positionsCount,
    priceTotal: totals.priceTotal,
    updated: Boolean(existing),
  };
}

export const _upsertFromOcr = internalMutation({
  args: {
    orderId: v.id("orders"),
    fileItemId: v.optional(v.string()),
    fileName: v.optional(v.string()),
    orderNumber: v.string(),
    documentDate: v.optional(v.string()),
    supplierName: v.string(),
    supplierPhone: v.optional(v.string()),
    supplierEmail: v.optional(v.string()),
    recipientName: v.optional(v.string()),
    recipientAddress: v.optional(v.string()),
    materialName: v.string(),
    materialVariant: v.optional(v.string()),
    thicknessLabel: v.optional(v.string()),
    items: v.array(materialOrderItemValidator),
    totals: v.optional(
      v.object({
        quantity: v.optional(v.number()),
        areaTotalM2: v.optional(v.number()),
        weightTotalKg: v.optional(v.number()),
        priceTotal: v.optional(v.number()),
        positionsCount: v.optional(v.number()),
      })
    ),
  },
  handler: async (ctx, args) => {
    return upsertFromOcrCore(ctx, args);
  },
});

export async function toggleOrderPickedUpCore(
  ctx: MutationCtx,
  args: { id: Id<"orderMaterialOrders">; pickedUp: boolean }
) {
  const doc = await ctx.db.get(args.id);
  if (!doc) throw new Error("Zamówienie nie istnieje.");

  const now = Date.now();
  const nextItems = doc.items.map((it) => ({
    ...it,
    pickedUp: args.pickedUp,
    pickedUpAt: args.pickedUp ? (it.pickedUpAt ?? now) : undefined,
  }));

  await ctx.db.patch(args.id, {
    pickedUp: args.pickedUp,
    pickedUpAt: args.pickedUp ? now : undefined,
    items: nextItems,
    updatedAt: now,
  });
}

export const toggleOrderPickedUp = mutation({
  args: {
    id: v.id("orderMaterialOrders"),
    pickedUp: v.boolean(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return toggleOrderPickedUpCore(ctx, args);
  },
});

export async function toggleItemPickedUpCore(
  ctx: MutationCtx,
  args: { id: Id<"orderMaterialOrders">; lp: number }
) {
  const doc = await ctx.db.get(args.id);
  if (!doc) throw new Error("Zamówienie nie istnieje.");

  const now = Date.now();
  let found = false;
  const nextItems = doc.items.map((it) => {
    if (it.lp !== args.lp) return it;
    found = true;
    const nextVal = !it.pickedUp;
    return {
      ...it,
      pickedUp: nextVal,
      pickedUpAt: nextVal ? now : undefined,
    };
  });

  if (!found) throw new Error("Nie znaleziono wskazanej pozycji.");

  const allPicked = nextItems.length > 0 && nextItems.every((it) => it.pickedUp);

  await ctx.db.patch(args.id, {
    pickedUp: allPicked,
    pickedUpAt: allPicked ? (doc.pickedUpAt ?? now) : undefined,
    items: nextItems,
    updatedAt: now,
  });
}

export const toggleItemPickedUp = mutation({
  args: {
    id: v.id("orderMaterialOrders"),
    lp: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return toggleItemPickedUpCore(ctx, args);
  },
});

export async function removeCore(ctx: MutationCtx, args: { id: Id<"orderMaterialOrders"> }) {
  const doc = await ctx.db.get(args.id);
  if (!doc) return;
  await ctx.db.delete(args.id);
}

export const remove = mutation({
  args: { id: v.id("orderMaterialOrders") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return removeCore(ctx, args);
  },
});

function recalculateTotals(
  items: Array<{
    quantity: number;
    areaTotalM2?: number;
    weightTotalKg?: number;
    priceTotal: number;
  }>
) {
  return {
    quantity: items.reduce((acc, it) => acc + it.quantity, 0),
    areaTotalM2: round2(items.reduce((acc, it) => acc + (it.areaTotalM2 ?? 0), 0)),
    weightTotalKg: round2(items.reduce((acc, it) => acc + (it.weightTotalKg ?? 0), 0)),
    priceTotal: round2(items.reduce((acc, it) => acc + it.priceTotal, 0)),
    positionsCount: items.length,
  };
}

export async function createManualCore(
  ctx: MutationCtx,
  args: {
    orderId: Id<"orders">;
    materialName: string;
    supplierName: string;
    orderNumber?: string;
    thicknessLabel?: string;
    documentDate?: string;
  },
  authorId: Id<"users"> | null
) {
  const materialName = args.materialName.trim();
  const supplierName = args.supplierName.trim();
  if (!materialName) throw new Error("Podaj nazwę materiału.");
  if (!supplierName) throw new Error("Podaj nazwę dostawcy.");

  const now = Date.now();
  const d = new Date(now);
  const defaultDate = `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
  const orderNumber = args.orderNumber?.trim() || `RĘCZNE / ${supplierName}`;

  const id = await ctx.db.insert("orderMaterialOrders", {
    orderId: args.orderId,
    sourceType: "manual",
    orderNumber,
    documentDate: args.documentDate?.trim() || defaultDate,
    supplierName,
    materialName,
    ...(args.thicknessLabel?.trim() ? { thicknessLabel: args.thicknessLabel.trim() } : {}),
    pickedUp: false,
    items: [],
    totals: {
      quantity: 0,
      areaTotalM2: 0,
      weightTotalKg: 0,
      priceTotal: 0,
      positionsCount: 0,
    },
    createdAt: now,
    updatedAt: now,
  });

  const user = authorId ? await ctx.db.get(authorId) : null;
  await ctx.db.insert("orderActivity", {
    orderId: args.orderId,
    type: "material_order_created",
    title: "Dodano zamówienie ręczne",
    detail: `${materialName} (${supplierName})`,
    authorId,
    authorName: user?.name || user?.email || "System",
    createdAt: now,
  });

  return id;
}

export const createManual = mutation({
  args: {
    orderId: v.id("orders"),
    materialName: v.string(),
    supplierName: v.string(),
    orderNumber: v.optional(v.string()),
    thicknessLabel: v.optional(v.string()),
    documentDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return createManualCore(ctx, args, userId);
  },
});

export async function addItemCore(
  ctx: MutationCtx,
  args: {
    id: Id<"orderMaterialOrders">;
    description?: string;
    unit?: string;
    widthMm?: number;
    heightMm?: number;
    quantity: number;
    areaUnitM2?: number;
    areaTotalM2?: number;
    weightTotalKg?: number;
    pricePerM2?: number;
    pricePerUnit?: number;
    priceTotal: number;
    glassPosition?: string;
  }
) {
  const doc = await ctx.db.get(args.id);
  if (!doc) throw new Error("Zamówienie nie istnieje.");

  const nextLp = doc.items.reduce((max, it) => Math.max(max, it.lp), 0) + 1;
  const qty = Number.isFinite(args.quantity) && args.quantity > 0 ? args.quantity : 1;

  const computedAreaUnit =
    args.areaUnitM2 !== undefined
      ? round2(args.areaUnitM2)
      : args.widthMm !== undefined && args.heightMm !== undefined
        ? round2((args.widthMm * args.heightMm) / 1_000_000)
        : undefined;

  const computedAreaTotal =
    args.areaTotalM2 !== undefined
      ? round2(args.areaTotalM2)
      : computedAreaUnit !== undefined
        ? round2(computedAreaUnit * qty)
        : undefined;

  const newItem = {
    lp: nextLp,
    ...(args.description?.trim() ? { description: args.description.trim() } : {}),
    ...(args.unit?.trim() ? { unit: args.unit.trim() } : {}),
    ...(args.widthMm !== undefined ? { widthMm: Math.round(args.widthMm) } : {}),
    ...(args.heightMm !== undefined ? { heightMm: Math.round(args.heightMm) } : {}),
    quantity: qty,
    ...(computedAreaUnit !== undefined ? { areaUnitM2: computedAreaUnit } : {}),
    ...(computedAreaTotal !== undefined ? { areaTotalM2: computedAreaTotal } : {}),
    ...(args.weightTotalKg !== undefined ? { weightTotalKg: round2(args.weightTotalKg) } : {}),
    ...(args.pricePerM2 !== undefined ? { pricePerM2: round2(args.pricePerM2) } : {}),
    ...(args.pricePerUnit !== undefined ? { pricePerUnit: round2(args.pricePerUnit) } : {}),
    priceTotal: round2(Number.isFinite(args.priceTotal) ? args.priceTotal : 0),
    ...(args.glassPosition?.trim() ? { glassPosition: args.glassPosition.trim() } : {}),
    pickedUp: false,
  };

  const nextItems = [...doc.items, newItem];
  const totals = recalculateTotals(nextItems);

  await ctx.db.patch(args.id, {
    items: nextItems,
    totals,
    pickedUp: false,
    pickedUpAt: undefined,
    updatedAt: Date.now(),
  });

  return nextLp;
}

export const addItem = mutation({
  args: {
    id: v.id("orderMaterialOrders"),
    description: v.optional(v.string()),
    unit: v.optional(v.string()),
    widthMm: v.optional(v.number()),
    heightMm: v.optional(v.number()),
    quantity: v.number(),
    areaUnitM2: v.optional(v.number()),
    areaTotalM2: v.optional(v.number()),
    weightTotalKg: v.optional(v.number()),
    pricePerM2: v.optional(v.number()),
    pricePerUnit: v.optional(v.number()),
    priceTotal: v.number(),
    glassPosition: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return addItemCore(ctx, args);
  },
});

export async function removeItemCore(
  ctx: MutationCtx,
  args: { id: Id<"orderMaterialOrders">; lp: number }
) {
  const doc = await ctx.db.get(args.id);
  if (!doc) throw new Error("Zamówienie nie istnieje.");

  const nextItems = doc.items.filter((it) => it.lp !== args.lp);
  if (nextItems.length === doc.items.length) {
    throw new Error("Nie znaleziono wskazanej pozycji.");
  }

  const totals = recalculateTotals(nextItems);
  const allPicked = nextItems.length > 0 && nextItems.every((it) => it.pickedUp);

  await ctx.db.patch(args.id, {
    items: nextItems,
    totals,
    pickedUp: allPicked,
    pickedUpAt: allPicked ? (doc.pickedUpAt ?? Date.now()) : undefined,
    updatedAt: Date.now(),
  });
}

export const removeItem = mutation({
  args: {
    id: v.id("orderMaterialOrders"),
    lp: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return removeItemCore(ctx, args);
  },
});
