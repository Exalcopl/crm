import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { detachMaterialItemsFromStages } from "./orderProductionStages";
import { isTabletTokenValid } from "./machiningOrders";

export type MaterialOrderPrePickupStatus = "oczekuje" | "zamowione" | "potwierdzone";
export type MaterialOrderPickupStatus =
  | MaterialOrderPrePickupStatus
  | "czesciowo"
  | "odebrane";
export type MaterialOrderEditableStatus = MaterialOrderPrePickupStatus | "odebrane";

export function computeMaterialOrderReceiptSummary(
  doc: Pick<Doc<"orderMaterialOrders">, "pickedUp" | "items"> & {
    orderStatus?: MaterialOrderPrePickupStatus;
  }
): {
  pickupStatus: MaterialOrderPickupStatus;
  pickedPieces: number;
  totalPieces: number;
  pickedItemsCount: number;
  totalItemsCount: number;
} {
  const prePickupStatus: MaterialOrderPrePickupStatus = doc.orderStatus ?? "oczekuje";
  const totalItemsCount = doc.items.length;
  if (totalItemsCount === 0) {
    return {
      pickupStatus: doc.pickedUp ? "odebrane" : prePickupStatus,
      pickedPieces: doc.pickedUp ? 1 : 0,
      totalPieces: 1,
      pickedItemsCount: doc.pickedUp ? 1 : 0,
      totalItemsCount: 0,
    };
  }

  let totalPieces = 0;
  let pickedPieces = 0;
  let pickedItemsCount = 0;

  for (const it of doc.items) {
    const qty = it.quantity > 0 ? it.quantity : 1;
    const itemPicked = doc.pickedUp || it.pickedUp;
    const pickedQty = itemPicked
      ? qty
      : Math.min(qty, Math.max(0, it.pickedUpQuantity ?? 0));
    totalPieces += qty;
    pickedPieces += pickedQty;
    if (itemPicked || pickedQty >= qty) {
      pickedItemsCount += 1;
    }
  }

  const isFull = doc.pickedUp || (totalPieces > 0 && pickedPieces >= totalPieces);
  const pickupStatus: MaterialOrderPickupStatus = isFull
    ? "odebrane"
    : pickedPieces > 0
      ? "czesciowo"
      : prePickupStatus;

  return {
    pickupStatus,
    pickedPieces: round2(pickedPieces),
    totalPieces: round2(totalPieces),
    pickedItemsCount,
    totalItemsCount,
  };
}

function normalizeIsoDate(raw?: string | null): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new Error("Nieprawidłowy format daty odbioru (wymagany RRRR-MM-DD).");
  }
  return trimmed;
}

export const materialOrderItemValidator = v.object({
  lp: v.number(),
  materialId: v.optional(v.id("materials")),
  materialSku: v.optional(v.string()),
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

  const existingPickedByLp = new Map<
    number,
    {
      pickedUp: boolean;
      pickedUpAt?: number;
      pickedUpQuantity?: number;
      pzReceipts?: Doc<"orderMaterialOrders">["items"][number]["pzReceipts"];
    }
  >();
  if (existing) {
    for (const it of existing.items) {
      existingPickedByLp.set(it.lp, {
        pickedUp: it.pickedUp,
        pickedUpAt: it.pickedUpAt,
        pickedUpQuantity: it.pickedUpQuantity,
        pzReceipts: it.pzReceipts,
      });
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
      ...(prev?.pickedUpQuantity !== undefined ? { pickedUpQuantity: prev.pickedUpQuantity } : {}),
      ...(prev?.pzReceipts !== undefined ? { pzReceipts: prev.pzReceipts } : {}),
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

  const resolvedSupplierName = args.supplierName.trim() || "Nieznany dostawca";
  let resolvedSupplierId: Id<"suppliers"> | undefined;
  if (resolvedSupplierName !== "Nieznany dostawca") {
    const allSuppliers = await ctx.db.query("suppliers").collect();
    const targetLower = resolvedSupplierName.toLowerCase();
    const matched = allSuppliers.find(
      (s) => s.name.trim().toLowerCase() === targetLower
    );
    if (matched) resolvedSupplierId = matched._id;
  }

  const payload = {
    orderId: args.orderId,
    sourceType: "ocr" as const,
    ...(args.fileItemId ? { fileItemId: args.fileItemId } : {}),
    ...(args.fileName ? { fileName: args.fileName } : {}),
    orderNumber: args.orderNumber.trim() || args.fileName || "Zamówienie",
    ...(args.documentDate ? { documentDate: args.documentDate.trim() } : {}),
    ...(resolvedSupplierId ? { supplierId: resolvedSupplierId } : {}),
    supplierName: resolvedSupplierName,
    ...(args.supplierPhone ? { supplierPhone: args.supplierPhone.trim() } : {}),
    ...(args.supplierEmail ? { supplierEmail: args.supplierEmail.trim() } : {}),
    ...(args.recipientName ? { recipientName: args.recipientName.trim() } : {}),
    ...(args.recipientAddress ? { recipientAddress: args.recipientAddress.trim() } : {}),
    materialName: args.materialName.trim() || "Materiał",
    ...(args.materialVariant ? { materialVariant: args.materialVariant.trim() } : {}),
    ...(args.thicknessLabel ? { thicknessLabel: args.thicknessLabel.trim() } : {}),
    ...(existing?.expectedPickupDate ? { expectedPickupDate: existing.expectedPickupDate } : {}),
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

async function cancelLinkedPaintShopOrdersForBlachy(
  ctx: MutationCtx,
  materialOrderId: Id<"orderMaterialOrders">,
  lp?: number
) {
  const paintOrders = await ctx.db
    .query("paintShopOrders")
    .filter((q) => q.eq(q.field("sourceMaterialOrderId"), materialOrderId))
    .collect();

  for (const po of paintOrders) {
    if (po.status === "odebrane") continue;
    if (lp === undefined) {
      const poItems = await ctx.db
        .query("paintShopOrderItems")
        .withIndex("by_paintShopOrder", (q) => q.eq("paintShopOrderId", po._id))
        .collect();
      for (const pi of poItems) await ctx.db.delete(pi._id);
      await ctx.db.delete(po._id);
      continue;
    }

    if (po.sourceMaterialLps?.includes(lp)) {
      const remainingLps = po.sourceMaterialLps.filter((x) => x !== lp);
      if (remainingLps.length === 0) {
        const poItems = await ctx.db
          .query("paintShopOrderItems")
          .withIndex("by_paintShopOrder", (q) => q.eq("paintShopOrderId", po._id))
          .collect();
        for (const pi of poItems) await ctx.db.delete(pi._id);
        await ctx.db.delete(po._id);
      } else {
        await ctx.db.patch(po._id, { sourceMaterialLps: remainingLps, updatedAt: Date.now() });
      }
    }
  }
}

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

  if (!args.pickedUp) {
    await cancelLinkedPaintShopOrdersForBlachy(ctx, args.id);
  }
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

export async function updateOrderStatusCore(
  ctx: MutationCtx,
  args: { id: Id<"orderMaterialOrders">; status: MaterialOrderEditableStatus }
) {
  const doc = await ctx.db.get(args.id);
  if (!doc) throw new Error("Zamówienie nie istnieje.");

  const now = Date.now();
  if (args.status === "odebrane") {
    const nextItems = doc.items.map((it) => ({
      ...it,
      pickedUp: true,
      pickedUpAt: it.pickedUpAt ?? now,
    }));
    await ctx.db.patch(args.id, {
      pickedUp: true,
      pickedUpAt: doc.pickedUpAt ?? now,
      items: nextItems,
      updatedAt: now,
    });
    return;
  }

  const nextItems = doc.items.map((it) => ({
    ...it,
    pickedUp: false,
    pickedUpAt: undefined,
  }));
  await ctx.db.patch(args.id, {
    orderStatus: args.status,
    pickedUp: false,
    pickedUpAt: undefined,
    items: nextItems,
    updatedAt: now,
  });
  await cancelLinkedPaintShopOrdersForBlachy(ctx, args.id);
}

export const updateStatus = mutation({
  args: {
    id: v.id("orderMaterialOrders"),
    status: v.union(
      v.literal("oczekuje"),
      v.literal("zamowione"),
      v.literal("potwierdzone"),
      v.literal("odebrane")
    ),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return updateOrderStatusCore(ctx, args);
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

  const toggledItem = nextItems.find((it) => it.lp === args.lp);
  if (toggledItem && !toggledItem.pickedUp) {
    await cancelLinkedPaintShopOrdersForBlachy(ctx, args.id, args.lp);
  }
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
  const emails = await ctx.db
    .query("materialOrderEmails")
    .withIndex("by_materialOrder", (q) => q.eq("materialOrderId", args.id))
    .collect();
  for (const em of emails) {
    for (const att of em.attachments ?? []) {
      if (att.storageId) {
        try {
          await ctx.storage.delete(att.storageId);
        } catch {
          // ignore already deleted storage
        }
      }
    }
    await ctx.db.delete(em._id);
  }
  await ctx.db.delete(args.id);
  await detachMaterialItemsFromStages(
    ctx,
    doc.orderId,
    (r) => r.materialOrderId === args.id
  );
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
    supplierId?: Id<"suppliers">;
    supplierName: string;
    orderNumber?: string;
    thicknessLabel?: string;
    documentDate?: string;
    expectedPickupDate?: string | null;
  },
  authorId: Id<"users"> | null
) {
  const materialName = args.materialName.trim();
  const supplierName = args.supplierName.trim();
  if (!materialName) throw new Error("Podaj nazwę materiału.");
  if (!supplierName) throw new Error("Podaj nazwę dostawcy.");

  let resolvedSupplierId = args.supplierId;
  if (!resolvedSupplierId) {
    const allSuppliers = await ctx.db.query("suppliers").collect();
    const targetLower = supplierName.toLowerCase();
    const matched = allSuppliers.find(
      (s) => s.name.trim().toLowerCase() === targetLower
    );
    if (matched) resolvedSupplierId = matched._id;
  }

  const normalizedPickupDate = normalizeIsoDate(args.expectedPickupDate);

  const now = Date.now();
  const d = new Date(now);
  const defaultDate = `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
  const orderNumber = args.orderNumber?.trim() || `RĘCZNE / ${supplierName}`;

  const id = await ctx.db.insert("orderMaterialOrders", {
    orderId: args.orderId,
    sourceType: "manual",
    orderNumber,
    documentDate: args.documentDate?.trim() || defaultDate,
    ...(resolvedSupplierId ? { supplierId: resolvedSupplierId } : {}),
    supplierName,
    materialName,
    ...(args.thicknessLabel?.trim() ? { thicknessLabel: args.thicknessLabel.trim() } : {}),
    ...(normalizedPickupDate ? { expectedPickupDate: normalizedPickupDate } : {}),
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
    supplierId: v.optional(v.id("suppliers")),
    supplierName: v.string(),
    orderNumber: v.optional(v.string()),
    thicknessLabel: v.optional(v.string()),
    documentDate: v.optional(v.string()),
    expectedPickupDate: v.optional(v.union(v.string(), v.null())),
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
    materialId?: Id<"materials">;
    materialSku?: string;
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

  const linkedMaterial = args.materialId ? await ctx.db.get(args.materialId) : null;
  if (args.materialId && !linkedMaterial) {
    throw new Error("Wybrany indeks WMS nie istnieje.");
  }

  const nextLp = doc.items.reduce((max, it) => Math.max(max, it.lp), 0) + 1;
  const qty = Number.isFinite(args.quantity) && args.quantity > 0 ? args.quantity : 1;

  const resolvedDescription =
    args.description?.trim() || linkedMaterial?.name?.trim() || undefined;
  const resolvedUnit = args.unit?.trim() || linkedMaterial?.unit?.trim() || undefined;
  const resolvedSku =
    args.materialSku?.trim() || linkedMaterial?.sku?.trim() || undefined;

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
    ...(linkedMaterial ? { materialId: linkedMaterial._id } : {}),
    ...(resolvedSku ? { materialSku: resolvedSku } : {}),
    ...(resolvedDescription ? { description: resolvedDescription } : {}),
    ...(resolvedUnit ? { unit: resolvedUnit } : {}),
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
    materialId: v.optional(v.id("materials")),
    materialSku: v.optional(v.string()),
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

  await detachMaterialItemsFromStages(
    ctx,
    doc.orderId,
    (r) => r.materialOrderId === args.id && r.lp === args.lp
  );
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

export async function updateExpectedPickupDateCore(
  ctx: MutationCtx,
  args: { id: Id<"orderMaterialOrders">; expectedPickupDate: string | null },
  authorId: Id<"users"> | null
) {
  const doc = await ctx.db.get(args.id);
  if (!doc) throw new Error("Zamówienie nie istnieje.");

  const nextDate = normalizeIsoDate(args.expectedPickupDate);
  if (doc.expectedPickupDate === nextDate) return;

  const now = Date.now();
  await ctx.db.patch(args.id, {
    expectedPickupDate: nextDate,
    expectedPickupDateSource: nextDate ? "manual" : undefined,
    expectedPickupDateNote: undefined,
    updatedAt: now,
  });

  const user = authorId ? await ctx.db.get(authorId) : null;
  await ctx.db.insert("orderActivity", {
    orderId: doc.orderId,
    type: "material_order_pickup_date_updated",
    title: nextDate
      ? "Ustawiono przewidywaną datę odbioru zamówienia"
      : "Wyczyszczono przewidywaną datę odbioru zamówienia",
    detail: `${doc.materialName} (${doc.supplierName})${nextDate ? ` → ${nextDate}` : ""}`,
    authorId,
    authorName: user?.name || user?.email || "System",
    createdAt: now,
  });
}

export const updateExpectedPickupDate = mutation({
  args: {
    id: v.id("orderMaterialOrders"),
    expectedPickupDate: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return updateExpectedPickupDateCore(ctx, args, userId);
  },
});

export type DashboardTimingKind = "production" | "delivery";

export type DashboardStageBrief = {
  _id: Id<"orderProductionStages">;
  name: string;
  color: string;
  productionStartDate?: string;
  deliveryDate?: string;
  timingKind?: DashboardTimingKind;
};

export type DashboardLinkedStageSummary = DashboardStageBrief & {
  order: number;
  totalItemsCount: number;
  pendingItemsCount: number;
};

export type DashboardMaterialOrderItem = {
  lp: number;
  description?: string;
  glassPosition?: string;
  widthMm?: number;
  heightMm?: number;
  quantity: number;
  unit?: string;
  pickedUp: boolean;
  pickedQuantity: number;
  pickupStatus: MaterialOrderPickupStatus;
  stage?: DashboardStageBrief;
  timingDate?: string;
  timingKind?: DashboardTimingKind;
};

function resolveDashboardTimingTarget(opts: {
  productionDate?: string;
  hasAssembly: boolean;
  deliveryDate?: string;
}): { date: string; kind: DashboardTimingKind } | undefined {
  if (opts.productionDate) {
    return { date: opts.productionDate, kind: "production" };
  }
  if (!opts.hasAssembly && opts.deliveryDate) {
    return { date: opts.deliveryDate, kind: "delivery" };
  }
  return undefined;
}

function isPaintShopMaterialCategory(materialName: string): boolean {
  const norm = materialName.trim().toLowerCase();
  return norm === "lakiernia" || norm === "lakierowanie";
}

export async function listForDashboardCore(ctx: QueryCtx) {
  const allMatOrders = await ctx.db.query("orderMaterialOrders").collect();
  if (allMatOrders.length === 0) return [];

  const byOrderId = new Map<Id<"orders">, Doc<"orderMaterialOrders">[]>();
  for (const mo of allMatOrders) {
    if (isPaintShopMaterialCategory(mo.materialName)) continue;
    let list = byOrderId.get(mo.orderId);
    if (!list) {
      list = [];
      byOrderId.set(mo.orderId, list);
    }
    list.push(mo);
  }

  const groups = await Promise.all(
    Array.from(byOrderId.entries()).map(async ([orderId, matOrders]) => {
      const order = await ctx.db.get(orderId);
      if (!order || order.archived === true) return null;

      const stagesDocs = await ctx.db
        .query("orderProductionStages")
        .withIndex("by_order_sort", (q) => q.eq("orderId", orderId))
        .collect();

      const sortedStagesDocs = [...stagesDocs].sort((a, b) => a.order - b.order);

      const stages = sortedStagesDocs.map((s) => {
        const prodDate = s.productionStartDate || s.startDate || undefined;
        const deliveryDate = s.deliveryDate || undefined;
        const hasAssembly = Boolean(s.assemblyStartDate || s.assemblyEndDate);
        const target = resolveDashboardTimingTarget({
          productionDate: prodDate,
          hasAssembly,
          deliveryDate,
        });
        return {
          _id: s._id,
          name: s.name,
          color: s.color || "#0ea5e9",
          order: s.order,
          ...(prodDate ? { productionStartDate: prodDate } : {}),
          ...(deliveryDate ? { deliveryDate } : {}),
          ...(target ? { targetDate: target.date, targetKind: target.kind } : {}),
          materialOrderItems: s.materialOrderItems ?? [],
        };
      });

      const stageByItemKey = new Map<
        string,
        {
          _id: Id<"orderProductionStages">;
          name: string;
          color: string;
          order: number;
          productionStartDate?: string;
          deliveryDate?: string;
          targetDate?: string;
          targetKind?: DashboardTimingKind;
        }
      >();
      for (const s of stages) {
        for (const ref of s.materialOrderItems) {
          stageByItemKey.set(`${ref.materialOrderId}:${ref.lp}`, {
            _id: s._id,
            name: s.name,
            color: s.color,
            order: s.order,
            ...(s.productionStartDate
              ? { productionStartDate: s.productionStartDate }
              : {}),
            ...(s.deliveryDate ? { deliveryDate: s.deliveryDate } : {}),
            ...(s.targetDate && s.targetKind
              ? { targetDate: s.targetDate, targetKind: s.targetKind }
              : {}),
          });
        }
      }

      const hasAnyStageMaterialLinks = stageByItemKey.size > 0;

      const earliestStageTarget = stages
        .filter(
          (s): s is typeof s & { targetDate: string; targetKind: DashboardTimingKind } =>
            Boolean(s.targetDate && s.targetKind)
        )
        .sort((a, b) => {
          if (a.targetDate !== b.targetDate) {
            return a.targetDate.localeCompare(b.targetDate);
          }
          return a.order - b.order;
        })[0];

      const orderProductionStartDate =
        order.productionStartDate || order.productionEndDate || undefined;
      const orderFallbackTarget = resolveDashboardTimingTarget({
        productionDate: orderProductionStartDate,
        hasAssembly: Boolean(order.assemblyStartDate || order.assemblyEndDate),
        deliveryDate: order.deliveryDate || undefined,
      });

      // Gdy żadna pozycja w zleceniu nie jest jeszcze powiązana z etapami, zachowujemy dotychczasowy fallback
      const unassignedOrderFallback = hasAnyStageMaterialLinks
        ? orderFallbackTarget
        : earliestStageTarget
          ? { date: earliestStageTarget.targetDate, kind: earliestStageTarget.targetKind }
          : orderFallbackTarget;

      const enrichedOrders = matOrders
        .map((mo) => {
          const receipt = computeMaterialOrderReceiptSummary(mo);
          const isOrderDone = receipt.pickupStatus === "odebrane";

          const isItemPicked = (it: Doc<"orderMaterialOrders">["items"][number]) => {
            const qty = it.quantity > 0 ? it.quantity : 1;
            const itemPicked = mo.pickedUp || it.pickedUp;
            const pickedQty = itemPicked
              ? qty
              : Math.min(qty, Math.max(0, it.pickedUpQuantity ?? 0));
            return itemPicked || pickedQty >= qty;
          };

          const linkedStageMap = new Map<string, DashboardLinkedStageSummary>();
          for (const it of mo.items) {
            const st = stageByItemKey.get(`${mo._id}:${it.lp}`);
            if (!st) continue;
            const key = String(st._id);
            let entry = linkedStageMap.get(key);
            if (!entry) {
              entry = {
                _id: st._id,
                name: st.name,
                color: st.color,
                order: st.order,
                ...(st.productionStartDate
                  ? { productionStartDate: st.productionStartDate }
                  : {}),
                ...(st.deliveryDate ? { deliveryDate: st.deliveryDate } : {}),
                ...(st.targetKind ? { timingKind: st.targetKind } : {}),
                totalItemsCount: 0,
                pendingItemsCount: 0,
              };
              linkedStageMap.set(key, entry);
            }
            entry.totalItemsCount += 1;
            if (!isItemPicked(it)) {
              entry.pendingItemsCount += 1;
            }
          }
          const linkedStages = Array.from(linkedStageMap.values()).sort(
            (a, b) => a.order - b.order
          );

          const dashboardItems: DashboardMaterialOrderItem[] = [...mo.items]
            .sort((a, b) => {
              const stA = stageByItemKey.get(`${mo._id}:${a.lp}`);
              const stB = stageByItemKey.get(`${mo._id}:${b.lp}`);
              if (Boolean(stA) !== Boolean(stB)) return stA ? -1 : 1;
              if (stA && stB && stA.order !== stB.order) return stA.order - stB.order;
              return a.lp - b.lp;
            })
            .map((it) => {
              const qty = it.quantity > 0 ? it.quantity : 1;
              const itemPicked = mo.pickedUp || it.pickedUp;
              const pickedQty = itemPicked
                ? qty
                : Math.min(qty, Math.max(0, it.pickedUpQuantity ?? 0));
              const itemPickupStatus: MaterialOrderPickupStatus =
                itemPicked || pickedQty >= qty
                  ? "odebrane"
                  : pickedQty > 0
                    ? "czesciowo"
                    : "oczekuje";

              const assigned = stageByItemKey.get(`${mo._id}:${it.lp}`);
              const stageBrief: DashboardStageBrief | undefined = assigned
                ? {
                    _id: assigned._id,
                    name: assigned.name,
                    color: assigned.color,
                    ...(assigned.productionStartDate
                      ? { productionStartDate: assigned.productionStartDate }
                      : {}),
                    ...(assigned.deliveryDate
                      ? { deliveryDate: assigned.deliveryDate }
                      : {}),
                    ...(assigned.targetKind
                      ? { timingKind: assigned.targetKind }
                      : {}),
                  }
                : undefined;

              const timingDate = assigned
                ? assigned.targetDate
                : unassignedOrderFallback?.date;
              const timingKind = assigned
                ? assigned.targetKind
                : unassignedOrderFallback?.kind;

              return {
                lp: it.lp,
                ...(it.description ? { description: it.description } : {}),
                ...(it.glassPosition ? { glassPosition: it.glassPosition } : {}),
                ...(it.widthMm !== undefined ? { widthMm: it.widthMm } : {}),
                ...(it.heightMm !== undefined ? { heightMm: it.heightMm } : {}),
                quantity: it.quantity,
                ...(it.unit ? { unit: it.unit } : {}),
                pickedUp: itemPickupStatus === "odebrane",
                pickedQuantity: round2(pickedQty),
                pickupStatus: itemPickupStatus,
                ...(stageBrief ? { stage: stageBrief } : {}),
                ...(timingDate ? { timingDate } : {}),
                ...(timingKind ? { timingKind } : {}),
              };
            });

          const activeItems =
            mo.items.length === 0
              ? []
              : isOrderDone
                ? mo.items
                : mo.items.filter((it) => !isItemPicked(it));

          const activeAssignedStages = activeItems
            .map((it) => stageByItemKey.get(`${mo._id}:${it.lp}`))
            .filter((st): st is NonNullable<typeof st> => Boolean(st));

          let moNearestProductionStartDate: string | undefined;
          let moNearestTimingKind: DashboardTimingKind | undefined;
          let moNearestProductionStage: DashboardStageBrief | undefined;

          if (activeAssignedStages.length > 0) {
            const withDates = activeAssignedStages
              .filter(
                (st): st is typeof st & { targetDate: string; targetKind: DashboardTimingKind } =>
                  Boolean(st.targetDate && st.targetKind)
              )
              .sort((a, b) => {
                if (a.targetDate !== b.targetDate) {
                  return a.targetDate.localeCompare(b.targetDate);
                }
                return a.order - b.order;
              });

            if (withDates.length > 0) {
              const best = withDates[0]!;
              moNearestProductionStartDate = best.targetDate;
              moNearestTimingKind = best.targetKind;
              moNearestProductionStage = {
                _id: best._id,
                name: best.name,
                color: best.color,
                ...(best.productionStartDate
                  ? { productionStartDate: best.productionStartDate }
                  : {}),
                ...(best.deliveryDate ? { deliveryDate: best.deliveryDate } : {}),
                timingKind: best.targetKind,
              };
            } else {
              const firstStage = [...activeAssignedStages].sort(
                (a, b) => a.order - b.order
              )[0]!;
              moNearestProductionStartDate = undefined;
              moNearestTimingKind = undefined;
              moNearestProductionStage = {
                _id: firstStage._id,
                name: firstStage.name,
                color: firstStage.color,
              };
            }
          } else {
            moNearestProductionStartDate = unassignedOrderFallback?.date;
            moNearestTimingKind = unassignedOrderFallback?.kind;
            moNearestProductionStage = undefined;
          }

          return {
            _id: mo._id,
            orderId: mo.orderId,
            sourceType: mo.sourceType ?? (mo.fileItemId ? "ocr" : "manual"),
            orderNumber: mo.orderNumber,
            documentDate: mo.documentDate,
            supplierName: mo.supplierName,
            materialName: mo.materialName,
            materialVariant: mo.materialVariant,
            thicknessLabel: mo.thicknessLabel,
            expectedPickupDate: mo.expectedPickupDate,
            expectedPickupDateSource: mo.expectedPickupDateSource,
            expectedPickupDateNote: mo.expectedPickupDateNote,
            pickedUp: isOrderDone,
            pickedUpAt: mo.pickedUpAt,
            pickupStatus: receipt.pickupStatus,
            pickedPieces: receipt.pickedPieces,
            totalPieces: receipt.totalPieces,
            pickedItemsCount: receipt.pickedItemsCount,
            totalItemsCount: receipt.totalItemsCount,
            priceTotal: mo.totals.priceTotal,
            positionsCount: mo.totals.positionsCount,
            items: dashboardItems,
            linkedStages,
            nearestProductionStartDate: moNearestProductionStartDate,
            nearestTimingKind: moNearestTimingKind,
            nearestProductionStage: moNearestProductionStage,
            createdAt: mo.createdAt,
            updatedAt: mo.updatedAt,
          };
        })
        .sort((a, b) => {
          const aDone = a.pickupStatus === "odebrane";
          const bDone = b.pickupStatus === "odebrane";
          if (aDone !== bDone) return aDone ? 1 : -1;

          const aHasProd = Boolean(a.nearestProductionStartDate);
          const bHasProd = Boolean(b.nearestProductionStartDate);
          if (aHasProd !== bHasProd) return aHasProd ? -1 : 1;

          if (
            a.nearestProductionStartDate &&
            b.nearestProductionStartDate &&
            a.nearestProductionStartDate !== b.nearestProductionStartDate
          ) {
            return a.nearestProductionStartDate.localeCompare(
              b.nearestProductionStartDate
            );
          }

          const aHasDate = Boolean(a.expectedPickupDate);
          const bHasDate = Boolean(b.expectedPickupDate);
          if (aHasDate !== bHasDate) return aHasDate ? -1 : 1;

          if (a.expectedPickupDate && b.expectedPickupDate && a.expectedPickupDate !== b.expectedPickupDate) {
            return a.expectedPickupDate.localeCompare(b.expectedPickupDate);
          }

          return b.createdAt - a.createdAt;
        });

      const pickedOrdersCount = enrichedOrders.filter(
        (m) => m.pickupStatus === "odebrane"
      ).length;
      const earliestPendingPickupDate = enrichedOrders
        .filter((m) => m.pickupStatus !== "odebrane" && Boolean(m.expectedPickupDate))
        .map((m) => m.expectedPickupDate!)
        .sort()[0];

      const pendingEnrichedOrders = enrichedOrders.filter(
        (m) => m.pickupStatus !== "odebrane"
      );
      const relevantGroupOrders =
        pendingEnrichedOrders.length > 0 ? pendingEnrichedOrders : enrichedOrders;

      const relevantWithDates = relevantGroupOrders
        .filter(
          (m): m is typeof m & { nearestProductionStartDate: string } =>
            Boolean(m.nearestProductionStartDate)
        )
        .sort((a, b) => {
          if (a.nearestProductionStartDate !== b.nearestProductionStartDate) {
            return a.nearestProductionStartDate.localeCompare(
              b.nearestProductionStartDate
            );
          }
          const aHasStage = Boolean(a.nearestProductionStage);
          const bHasStage = Boolean(b.nearestProductionStage);
          if (aHasStage !== bHasStage) return aHasStage ? -1 : 1;
          return 0;
        });

      let nearestProductionStartDate: string | undefined;
      let nearestTimingKind: DashboardTimingKind | undefined;
      let nearestProductionStage: DashboardStageBrief | undefined;

      if (relevantWithDates.length > 0) {
        nearestProductionStartDate = relevantWithDates[0]!.nearestProductionStartDate;
        nearestTimingKind = relevantWithDates[0]!.nearestTimingKind;
        nearestProductionStage = relevantWithDates[0]!.nearestProductionStage;
      } else {
        nearestProductionStartDate = undefined;
        nearestTimingKind = undefined;
        nearestProductionStage = relevantGroupOrders.find((m) => m.nearestProductionStage)
          ?.nearestProductionStage;
      }

      return {
        _id: order._id,
        orderNumber: order.orderNumber,
        clientName: order.clientName,
        customLabel: order.customLabel,
        orderStatus: order.status,
        orderCreatedAt: order.createdAt,
        hasStages: stages.length > 0,
        nearestProductionStartDate,
        nearestTimingKind,
        nearestProductionStage,
        earliestPendingPickupDate,
        pickedOrdersCount,
        totalOrdersCount: enrichedOrders.length,
        materialOrders: enrichedOrders,
      };
    })
  );

  return groups
    .filter((g): g is NonNullable<typeof g> => g !== null)
    .sort((a, b) => {
      const aAllPicked = a.pickedOrdersCount === a.totalOrdersCount;
      const bAllPicked = b.pickedOrdersCount === b.totalOrdersCount;
      if (aAllPicked !== bAllPicked) return aAllPicked ? 1 : -1;

      const aHasProd = Boolean(a.nearestProductionStartDate);
      const bHasProd = Boolean(b.nearestProductionStartDate);
      if (aHasProd !== bHasProd) return aHasProd ? -1 : 1;

      if (
        a.nearestProductionStartDate &&
        b.nearestProductionStartDate &&
        a.nearestProductionStartDate !== b.nearestProductionStartDate
      ) {
        return a.nearestProductionStartDate.localeCompare(b.nearestProductionStartDate);
      }

      const aHasPickup = Boolean(a.earliestPendingPickupDate);
      const bHasPickup = Boolean(b.earliestPendingPickupDate);
      if (aHasPickup !== bHasPickup) return aHasPickup ? -1 : 1;

      if (
        a.earliestPendingPickupDate &&
        b.earliestPendingPickupDate &&
        a.earliestPendingPickupDate !== b.earliestPendingPickupDate
      ) {
        return a.earliestPendingPickupDate.localeCompare(b.earliestPendingPickupDate);
      }

      return b.orderCreatedAt - a.orderCreatedAt;
    });
}

export const listForDashboard = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return listForDashboardCore(ctx);
  },
});

// --- Tablet: zamówienia materiałów kategorii "Blachy" ---

const TABLET_BLACHY_VISIBLE_STATUSES: MaterialOrderPickupStatus[] = [
  "zamowione",
  "potwierdzone",
  "czesciowo",
];

function isBlachyCategory(materialName: string): boolean {
  return materialName.trim().toLowerCase() === "blachy";
}

export async function listBlachyForTabletCore(ctx: QueryCtx) {
  const allMatOrders = await ctx.db.query("orderMaterialOrders").collect();
  const candidates = allMatOrders.filter((mo) => isBlachyCategory(mo.materialName));
  if (candidates.length === 0) return [];

  const uniqueOrderIds = Array.from(new Set(candidates.map((mo) => mo.orderId)));
  const orderDocs = await Promise.all(uniqueOrderIds.map((id) => ctx.db.get(id)));
  const orderMap = new Map(
    orderDocs
      .filter((o): o is Doc<"orders"> => Boolean(o && o.archived !== true))
      .map((o) => [String(o._id), o])
  );

  const visible = [];
  for (const mo of candidates) {
    const crmOrder = orderMap.get(String(mo.orderId));
    if (!crmOrder) continue;

    const summary = computeMaterialOrderReceiptSummary(mo);
    if (!TABLET_BLACHY_VISIBLE_STATUSES.includes(summary.pickupStatus)) {
      continue;
    }

    visible.push({
      _id: mo._id,
      orderNumber: mo.orderNumber,
      materialName: mo.materialName,
      supplierName: mo.supplierName,
      expectedPickupDate: mo.expectedPickupDate,
      pickupStatus: summary.pickupStatus,
      pickedPieces: summary.pickedPieces,
      totalPieces: summary.totalPieces,
      pickedItemsCount: summary.pickedItemsCount,
      totalItemsCount: summary.totalItemsCount,
      pickedUp: mo.pickedUp,
      createdAt: mo.createdAt,
      crmOrder: {
        _id: crmOrder._id,
        orderNumber: crmOrder.orderNumber,
        clientName: crmOrder.clientName,
        customLabel: crmOrder.customLabel ?? null,
      },
      items: mo.items.map((it) => ({
        lp: it.lp,
        materialSku: it.materialSku,
        description: it.description,
        unit: it.unit,
        widthMm: it.widthMm,
        heightMm: it.heightMm,
        quantity: it.quantity,
        glassPosition: it.glassPosition,
        pickedUp: mo.pickedUp || it.pickedUp,
        pickedUpQuantity: it.pickedUpQuantity,
      })),
    });
  }

  return visible.sort((a, b) => {
    if (a.expectedPickupDate && b.expectedPickupDate) {
      return a.expectedPickupDate.localeCompare(b.expectedPickupDate);
    }
    if (a.expectedPickupDate) return -1;
    if (b.expectedPickupDate) return 1;
    return b.createdAt - a.createdAt;
  });
}

export const listBlachyForTablet = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (!isTabletTokenValid(args.token, process.env.TABLET_ACCESS_TOKEN)) {
      return null;
    }
    return await listBlachyForTabletCore(ctx);
  },
});

export async function setBlachyItemPickedUpForTabletCore(
  ctx: MutationCtx,
  args: { id: Id<"orderMaterialOrders">; lp: number }
) {
  const doc = await ctx.db.get(args.id);
  if (!doc || !isBlachyCategory(doc.materialName)) {
    throw new Error("Nie znaleziono zamówienia kategorii Blachy.");
  }
  return await toggleItemPickedUpCore(ctx, args);
}

export const setBlachyItemPickedUpForTablet = mutation({
  args: {
    token: v.string(),
    id: v.id("orderMaterialOrders"),
    lp: v.number(),
  },
  handler: async (ctx, args) => {
    if (!isTabletTokenValid(args.token, process.env.TABLET_ACCESS_TOKEN)) {
      throw new Error("Brak dostępu.");
    }
    return await setBlachyItemPickedUpForTabletCore(ctx, {
      id: args.id,
      lp: args.lp,
    });
  },
});

export async function setBlachyOrderPickedUpForTabletCore(
  ctx: MutationCtx,
  args: { id: Id<"orderMaterialOrders">; pickedUp: boolean }
) {
  const doc = await ctx.db.get(args.id);
  if (!doc || !isBlachyCategory(doc.materialName)) {
    throw new Error("Nie znaleziono zamówienia kategorii Blachy.");
  }
  return await toggleOrderPickedUpCore(ctx, args);
}

export const setBlachyOrderPickedUpForTablet = mutation({
  args: {
    token: v.string(),
    id: v.id("orderMaterialOrders"),
    pickedUp: v.boolean(),
  },
  handler: async (ctx, args) => {
    if (!isTabletTokenValid(args.token, process.env.TABLET_ACCESS_TOKEN)) {
      throw new Error("Brak dostępu.");
    }
    return await setBlachyOrderPickedUpForTabletCore(ctx, {
      id: args.id,
      pickedUp: args.pickedUp,
    });
  },
});
