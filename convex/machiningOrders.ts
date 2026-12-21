import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

export const MACHINING_ORDER_STATUS_VALIDATOR = v.union(
  v.literal("utworzono"),
  v.literal("do_zamowienia"),
  v.literal("zamowiono"),
  v.literal("do_odbioru"),
  v.literal("odebrane")
);

export type MachiningOrderStatus =
  | "utworzono"
  | "do_zamowienia"
  | "zamowiono"
  | "do_odbioru"
  | "odebrane";

async function requireAuth(ctx: QueryCtx | MutationCtx): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new Error("Niezalogowany użytkownik.");
  return userId;
}

async function nextMachiningOrderNumber(ctx: MutationCtx): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `OBR/${year}/`;
  const existing = await ctx.db.query("machiningOrders").collect();
  let maxSeq = 0;
  for (const row of existing) {
    if (row.orderNumber.startsWith(prefix)) {
      const n = parseInt(row.orderNumber.slice(prefix.length), 10);
      if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, "0")}`;
}

// ─── Core helpers (testowalne bez sesji auth) ───────────────────────────────

export async function listForDashboardCore(ctx: QueryCtx) {
  const [orders, allItems, allPaintShopOrders] = await Promise.all([
    ctx.db.query("machiningOrders").withIndex("by_createdAt").order("desc").collect(),
    ctx.db.query("machiningOrderItems").collect(),
    ctx.db.query("paintShopOrders").collect(),
  ]);

  const paintShopByMachiningId = new Map<
    string,
    Array<{ _id: Id<"paintShopOrders">; orderNumber: string; status: string }>
  >();
  for (const po of allPaintShopOrders) {
    if (!po.sourceMachiningOrderId) continue;
    const key = String(po.sourceMachiningOrderId);
    const list = paintShopByMachiningId.get(key) ?? [];
    list.push({ _id: po._id, orderNumber: po.orderNumber, status: po.status });
    paintShopByMachiningId.set(key, list);
  }

  const itemsByOrder = new Map<string, typeof allItems>();
  for (const item of allItems) {
    const key = String(item.machiningOrderId);
    const list = itemsByOrder.get(key) ?? [];
    list.push(item);
    itemsByOrder.set(key, list);
  }

  const uniqueSupplierIds = new Set<Id<"suppliers">>();
  const uniqueOrderIds = new Set<Id<"orders">>();
  for (const mo of orders) {
    if (mo.supplierId) uniqueSupplierIds.add(mo.supplierId);
    if (mo.orderId) uniqueOrderIds.add(mo.orderId);
  }

  const [supplierDocs, crmOrderDocs] = await Promise.all([
    Promise.all([...uniqueSupplierIds].map((id) => ctx.db.get(id))),
    Promise.all([...uniqueOrderIds].map((id) => ctx.db.get(id))),
  ]);

  const supplierMap = new Map(
    supplierDocs
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .map((s) => [String(s._id), s])
  );
  const crmOrderMap = new Map(
    crmOrderDocs
      .filter((o): o is NonNullable<typeof o> => Boolean(o))
      .map((o) => [String(o._id), o])
  );

  return await Promise.all(
    orders.map(async (mo) => {
      const rawItems = (itemsByOrder.get(String(mo._id)) ?? []).sort(
        (a, b) => a.order - b.order || a.createdAt - b.createdAt
      );

      const items = await Promise.all(
        rawItems.map(async (item) => ({
          ...item,
          drawingUrl: item.drawingStorageId
            ? await ctx.storage.getUrl(item.drawingStorageId)
            : null,
        }))
      );

      const supplier = mo.supplierId ? supplierMap.get(String(mo.supplierId)) ?? null : null;
      const crmOrder = mo.orderId ? crmOrderMap.get(String(mo.orderId)) ?? null : null;

      let totalPieces = 0;
      let receivedPieces = 0;
      for (const it of items) {
        const qty = it.quantity > 0 ? it.quantity : 1;
        const rec = Math.min(qty, Math.max(0, it.receivedQuantity ?? 0));
        totalPieces += qty;
        receivedPieces += rec;
      }

      return {
        ...mo,
        resolvedSupplierName: supplier?.name ?? mo.supplierName ?? null,
        crmOrder: crmOrder
          ? {
              _id: crmOrder._id,
              orderNumber: crmOrder.orderNumber,
              clientName: crmOrder.clientName,
              customLabel: crmOrder.customLabel ?? null,
            }
          : null,
        items,
        totalPieces,
        receivedPieces,
        paintShopRedirects: paintShopByMachiningId.get(String(mo._id)) ?? [],
      };
    })
  );
}

export async function createOrderCore(
  ctx: MutationCtx,
  args: {
    orderId?: Id<"orders">;
    supplierId?: Id<"suppliers">;
    supplierName?: string;
    externalOrderNumber?: string;
    orderDate?: string;
    pickupDate?: string;
    notes?: string;
    status?: MachiningOrderStatus;
    createdBy?: Id<"users">;
  }
) {
  let supplierName = args.supplierName?.trim() || undefined;
  if (args.supplierId && !supplierName) {
    const supplier = await ctx.db.get(args.supplierId);
    if (supplier) supplierName = supplier.name;
  }

  const orderNumber = await nextMachiningOrderNumber(ctx);
  const now = Date.now();

  const id = await ctx.db.insert("machiningOrders", {
    orderNumber,
    orderId: args.orderId,
    supplierId: args.supplierId,
    supplierName,
    externalOrderNumber: args.externalOrderNumber?.trim() || undefined,
    status: args.status ?? "do_zamowienia",
    orderDate: args.orderDate?.trim() || undefined,
    pickupDate: args.pickupDate?.trim() || undefined,
    notes: args.notes?.trim() || undefined,
    createdBy: args.createdBy,
    createdAt: now,
    updatedAt: now,
  });

  return { id, orderNumber };
}

export async function updateOrderCore(
  ctx: MutationCtx,
  args: {
    id: Id<"machiningOrders">;
    orderId?: Id<"orders"> | null;
    supplierId?: Id<"suppliers"> | null;
    supplierName?: string | null;
    externalOrderNumber?: string | null;
    status?: MachiningOrderStatus;
    orderDate?: string | null;
    pickupDate?: string | null;
    notes?: string | null;
  }
) {
  const existing = await ctx.db.get(args.id);
  if (!existing) throw new Error("Nie znaleziono zamówienia na obróbkę.");

  const patch: Record<string, unknown> = { updatedAt: Date.now() };

  if (args.orderId !== undefined) {
    patch.orderId = args.orderId === null ? undefined : args.orderId;
  }
  if (args.supplierId !== undefined) {
    if (args.supplierId === null) {
      patch.supplierId = undefined;
      if (args.supplierName === undefined) patch.supplierName = undefined;
    } else {
      patch.supplierId = args.supplierId;
      const supplier = await ctx.db.get(args.supplierId);
      if (supplier) patch.supplierName = supplier.name;
    }
  }
  if (args.supplierName !== undefined) {
    patch.supplierName = args.supplierName?.trim() || undefined;
  }
  if (args.externalOrderNumber !== undefined) {
    patch.externalOrderNumber = args.externalOrderNumber?.trim() || undefined;
  }
  if (args.status !== undefined) {
    patch.status = args.status;
  }
  if (args.orderDate !== undefined) {
    patch.orderDate = args.orderDate?.trim() || undefined;
  }
  if (args.pickupDate !== undefined) {
    patch.pickupDate = args.pickupDate?.trim() || undefined;
  }
  if (args.notes !== undefined) {
    patch.notes = args.notes?.trim() || undefined;
  }

  await ctx.db.patch(args.id, patch);
  return args.id;
}

export async function deleteOrderCore(ctx: MutationCtx, id: Id<"machiningOrders">) {
  const existing = await ctx.db.get(id);
  if (!existing) return;

  const items = await ctx.db
    .query("machiningOrderItems")
    .withIndex("by_machiningOrder", (q) => q.eq("machiningOrderId", id))
    .collect();

  for (const item of items) {
    if (item.drawingStorageId) {
      try {
        await ctx.storage.delete(item.drawingStorageId);
      } catch {
        // ignore missing storage blob
      }
    }
    await ctx.db.delete(item._id);
  }

  await ctx.db.delete(id);
}

export async function addItemCore(
  ctx: MutationCtx,
  args: {
    machiningOrderId: Id<"machiningOrders">;
    name: string;
    quantity: number;
    lengthMm?: number;
    materialThickness?: string;
    colorCode?: string;
    notes?: string;
    drawingStorageId?: Id<"_storage">;
    cadDataJson?: string;
  }
) {
  const parent = await ctx.db.get(args.machiningOrderId);
  if (!parent) throw new Error("Nie znaleziono zamówienia na obróbkę.");

  const trimmedName = args.name.trim();
  if (!trimmedName) throw new Error("Nazwa pozycji jest wymagana.");
  if (!Number.isFinite(args.quantity) || args.quantity <= 0) {
    throw new Error("Ilość musi być większa od 0.");
  }

  const existingItems = await ctx.db
    .query("machiningOrderItems")
    .withIndex("by_machiningOrder", (q) =>
      q.eq("machiningOrderId", args.machiningOrderId)
    )
    .collect();

  const maxOrder = existingItems.reduce((acc, it) => Math.max(acc, it.order), 0);
  const now = Date.now();

  const itemId = await ctx.db.insert("machiningOrderItems", {
    machiningOrderId: args.machiningOrderId,
    order: maxOrder + 1,
    name: trimmedName,
    quantity: Math.round(args.quantity * 100) / 100,
    receivedQuantity: 0,
    lengthMm: args.lengthMm !== undefined && Number.isFinite(args.lengthMm) && args.lengthMm > 0
      ? Math.round(args.lengthMm * 10) / 10
      : undefined,
    materialThickness: args.materialThickness?.trim() || undefined,
    colorCode: args.colorCode?.trim() || undefined,
    notes: args.notes?.trim() || undefined,
    drawingStorageId: args.drawingStorageId,
    cadDataJson: args.cadDataJson,
    createdAt: now,
    updatedAt: now,
  });

  await ctx.db.patch(args.machiningOrderId, { updatedAt: now });
  return itemId;
}

export async function updateItemCore(
  ctx: MutationCtx,
  args: {
    itemId: Id<"machiningOrderItems">;
    name?: string;
    quantity?: number;
    lengthMm?: number | null;
    materialThickness?: string | null;
    colorCode?: string | null;
    notes?: string | null;
    drawingStorageId?: Id<"_storage"> | null;
    cadDataJson?: string | null;
  }
) {
  const existing = await ctx.db.get(args.itemId);
  if (!existing) throw new Error("Nie znaleziono pozycji obróbki.");

  const now = Date.now();
  const patch: Record<string, unknown> = { updatedAt: now };

  if (args.name !== undefined) {
    const trimmed = args.name.trim();
    if (!trimmed) throw new Error("Nazwa pozycji nie może być pusta.");
    patch.name = trimmed;
  }
  if (args.quantity !== undefined) {
    if (!Number.isFinite(args.quantity) || args.quantity <= 0) {
      throw new Error("Ilość musi być większa od 0.");
    }
    patch.quantity = Math.round(args.quantity * 100) / 100;
  }
  if (args.lengthMm !== undefined) {
    patch.lengthMm =
      args.lengthMm === null || !Number.isFinite(args.lengthMm) || args.lengthMm <= 0
        ? undefined
        : Math.round(args.lengthMm * 10) / 10;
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
    if (
      existing.drawingStorageId &&
      existing.drawingStorageId !== args.drawingStorageId
    ) {
      try {
        await ctx.storage.delete(existing.drawingStorageId);
      } catch {
        // ignore
      }
    }
    patch.drawingStorageId =
      args.drawingStorageId === null ? undefined : args.drawingStorageId;
  }
  if (args.cadDataJson !== undefined) {
    patch.cadDataJson = args.cadDataJson === null ? undefined : args.cadDataJson;
  }

  await ctx.db.patch(args.itemId, patch);
  await ctx.db.patch(existing.machiningOrderId, { updatedAt: now });
  return args.itemId;
}

export async function updateItemReceiptCore(
  ctx: MutationCtx,
  args: {
    itemId: Id<"machiningOrderItems">;
    receivedQuantity: number;
  }
) {
  const existing = await ctx.db.get(args.itemId);
  if (!existing) throw new Error("Nie znaleziono pozycji obróbki.");

  const clamped = Math.max(0, Math.min(existing.quantity, Math.round(args.receivedQuantity * 100) / 100));
  const now = Date.now();
  await ctx.db.patch(args.itemId, {
    receivedQuantity: clamped,
    updatedAt: now,
  });

  // Sprawdź czy wszystkie pozycje w zamówieniu są w pełni odebrane
  const allItems = await ctx.db
    .query("machiningOrderItems")
    .withIndex("by_machiningOrder", (q) =>
      q.eq("machiningOrderId", existing.machiningOrderId)
    )
    .collect();

  const allReceived =
    allItems.length > 0 &&
    allItems.every((it) => {
      const rec = it._id === args.itemId ? clamped : it.receivedQuantity ?? 0;
      return rec >= it.quantity;
    });

  const parent = await ctx.db.get(existing.machiningOrderId);
  if (parent) {
    if (allReceived && parent.status !== "odebrane") {
      await ctx.db.patch(parent._id, { status: "odebrane", updatedAt: now });
    } else if (!allReceived && parent.status === "odebrane") {
      await ctx.db.patch(parent._id, { status: "do_odbioru", updatedAt: now });
    } else {
      await ctx.db.patch(parent._id, { updatedAt: now });
    }
  }

  if (clamped === 0) {
    const paintOrders = await ctx.db
      .query("paintShopOrders")
      .filter((q) => q.eq(q.field("sourceMachiningOrderId"), existing.machiningOrderId))
      .collect();
    for (const po of paintOrders) {
      if (po.status === "odebrane") continue;
      if (po.sourceMachiningItemIds?.includes(args.itemId)) {
        const remainingIds = po.sourceMachiningItemIds.filter((id) => id !== args.itemId);
        if (remainingIds.length === 0) {
          const poItems = await ctx.db
            .query("paintShopOrderItems")
            .withIndex("by_paintShopOrder", (q) => q.eq("paintShopOrderId", po._id))
            .collect();
          for (const pi of poItems) await ctx.db.delete(pi._id);
          await ctx.db.delete(po._id);
        } else {
          await ctx.db.patch(po._id, { sourceMachiningItemIds: remainingIds, updatedAt: now });
        }
      }
    }
  }

  return clamped;
}

export async function receiveAllItemsCore(
  ctx: MutationCtx,
  args: {
    machiningOrderId: Id<"machiningOrders">;
    received: boolean;
  }
) {
  const parent = await ctx.db.get(args.machiningOrderId);
  if (!parent) throw new Error("Nie znaleziono zamówienia na obróbkę.");

  const allItems = await ctx.db
    .query("machiningOrderItems")
    .withIndex("by_machiningOrder", (q) =>
      q.eq("machiningOrderId", args.machiningOrderId)
    )
    .collect();

  const now = Date.now();
  for (const it of allItems) {
    await ctx.db.patch(it._id, {
      receivedQuantity: args.received ? it.quantity : 0,
      updatedAt: now,
    });
  }

  if (allItems.length > 0) {
    if (args.received && parent.status !== "odebrane") {
      await ctx.db.patch(parent._id, { status: "odebrane", updatedAt: now });
    } else if (!args.received && parent.status === "odebrane") {
      await ctx.db.patch(parent._id, { status: "do_odbioru", updatedAt: now });
    } else {
      await ctx.db.patch(parent._id, { updatedAt: now });
    }
  }

  if (!args.received) {
    const paintOrders = await ctx.db
      .query("paintShopOrders")
      .filter((q) => q.eq(q.field("sourceMachiningOrderId"), args.machiningOrderId))
      .collect();
    for (const po of paintOrders) {
      if (po.status === "odebrane") continue;
      const poItems = await ctx.db
        .query("paintShopOrderItems")
        .withIndex("by_paintShopOrder", (q) => q.eq("paintShopOrderId", po._id))
        .collect();
      for (const pi of poItems) await ctx.db.delete(pi._id);
      await ctx.db.delete(po._id);
    }
  }

  return allItems.length;
}

export async function removeItemCore(
  ctx: MutationCtx,
  itemId: Id<"machiningOrderItems">
) {
  const existing = await ctx.db.get(itemId);
  if (!existing) return;

  if (existing.drawingStorageId) {
    try {
      await ctx.storage.delete(existing.drawingStorageId);
    } catch {
      // ignore
    }
  }

  await ctx.db.delete(itemId);
  await ctx.db.patch(existing.machiningOrderId, { updatedAt: Date.now() });
}

// ─── Public Convex API ──────────────────────────────────────────────────────

// --- Tablet (aplikacja bez logowania, dostęp przez token) ---

/** Statusy zamówień widocznych w aplikacji tabletowej (zamówione, jeszcze nieodebrane). */
const TABLET_VISIBLE_STATUSES: MachiningOrderStatus[] = ["zamowiono", "do_odbioru"];

/**
 * Porównanie tokenu dostępu tabletu w stałym czasie.
 * Token po stronie serwera (env TABLET_ACCESS_TOKEN) musi mieć min. 16 znaków.
 */
export function isTabletTokenValid(
  provided: string | undefined,
  expected: string | undefined
): boolean {
  if (!expected || expected.length < 16) return false;
  if (!provided || provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export async function listForTabletCore(ctx: QueryCtx) {
  const all = await listForDashboardCore(ctx);
  return all
    .filter((o) => TABLET_VISIBLE_STATUSES.includes(o.status))
    .map((o) => ({
      _id: o._id,
      orderNumber: o.orderNumber,
      status: o.status,
      orderDate: o.orderDate,
      pickupDate: o.pickupDate,
      crmOrder: o.crmOrder
        ? { orderNumber: o.crmOrder.orderNumber, clientName: o.crmOrder.clientName }
        : null,
      items: o.items.map((it, idx) => ({
        _id: it._id,
        position: idx + 1,
        name: it.name,
        lengthMm: it.lengthMm,
        notes: it.notes,
        drawingUrl: it.drawingUrl,
        cadDataJson: it.cadDataJson,
        receivedQuantity: it.receivedQuantity ?? 0,
        quantity: it.quantity,
      })),
    }));
}

/**
 * Publiczne zapytanie dla aplikacji tabletowej (bez logowania użytkownika).
 * Zwraca null przy niepoprawnym tokenie.
 */
export const listForTablet = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (!isTabletTokenValid(args.token, process.env.TABLET_ACCESS_TOKEN)) {
      return null;
    }
    return await listForTabletCore(ctx);
  },
});

export async function setItemReceiptForTabletCore(
  ctx: MutationCtx,
  args: {
    itemId: Id<"machiningOrderItems">;
    received: boolean;
  }
) {
  const existing = await ctx.db.get(args.itemId);
  if (!existing) throw new Error("Nie znaleziono pozycji obróbki.");

  const parent = await ctx.db.get(existing.machiningOrderId);
  if (!parent || !TABLET_VISIBLE_STATUSES.includes(parent.status)) {
    throw new Error("To zamówienie nie jest dostępne na tablecie.");
  }

  return await updateItemReceiptCore(ctx, {
    itemId: args.itemId,
    receivedQuantity: args.received ? existing.quantity : 0,
  });
}

/**
 * Publiczna mutacja potwierdzająca lub cofająca odbiór pozycji z aplikacji tabletowej.
 * Wymaga poprawnego TABLET_ACCESS_TOKEN i dozwolonego statusu zamówienia.
 */
export const setItemReceiptForTablet = mutation({
  args: {
    token: v.string(),
    itemId: v.id("machiningOrderItems"),
    received: v.boolean(),
  },
  handler: async (ctx, args) => {
    if (!isTabletTokenValid(args.token, process.env.TABLET_ACCESS_TOKEN)) {
      throw new Error("Brak dostępu.");
    }
    return await setItemReceiptForTabletCore(ctx, {
      itemId: args.itemId,
      received: args.received,
    });
  },
});

export const listForDashboard = query({
  args: {},
  handler: async (ctx) => {
    await requireAuth(ctx);
    return await listForDashboardCore(ctx);
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAuth(ctx);
    return await ctx.storage.generateUploadUrl();
  },
});

export const createOrder = mutation({
  args: {
    orderId: v.id("orders"),
    supplierId: v.optional(v.id("suppliers")),
    supplierName: v.optional(v.string()),
    externalOrderNumber: v.optional(v.string()),
    orderDate: v.optional(v.string()),
    pickupDate: v.optional(v.string()),
    notes: v.optional(v.string()),
    status: v.optional(MACHINING_ORDER_STATUS_VALIDATOR),
  },
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    return await createOrderCore(ctx, { ...args, createdBy: userId });
  },
});

export const updateOrder = mutation({
  args: {
    id: v.id("machiningOrders"),
    orderId: v.optional(v.union(v.id("orders"), v.null())),
    supplierId: v.optional(v.union(v.id("suppliers"), v.null())),
    supplierName: v.optional(v.union(v.string(), v.null())),
    externalOrderNumber: v.optional(v.union(v.string(), v.null())),
    status: v.optional(MACHINING_ORDER_STATUS_VALIDATOR),
    orderDate: v.optional(v.union(v.string(), v.null())),
    pickupDate: v.optional(v.union(v.string(), v.null())),
    notes: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    return await updateOrderCore(ctx, args);
  },
});

export const deleteOrder = mutation({
  args: { id: v.id("machiningOrders") },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    await deleteOrderCore(ctx, args.id);
  },
});

export const addItem = mutation({
  args: {
    machiningOrderId: v.id("machiningOrders"),
    name: v.string(),
    quantity: v.number(),
    lengthMm: v.optional(v.number()),
    materialThickness: v.optional(v.string()),
    colorCode: v.optional(v.string()),
    notes: v.optional(v.string()),
    drawingStorageId: v.optional(v.id("_storage")),
    cadDataJson: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    return await addItemCore(ctx, args);
  },
});

export const updateItem = mutation({
  args: {
    itemId: v.id("machiningOrderItems"),
    name: v.optional(v.string()),
    quantity: v.optional(v.number()),
    lengthMm: v.optional(v.union(v.number(), v.null())),
    materialThickness: v.optional(v.union(v.string(), v.null())),
    colorCode: v.optional(v.union(v.string(), v.null())),
    notes: v.optional(v.union(v.string(), v.null())),
    drawingStorageId: v.optional(v.union(v.id("_storage"), v.null())),
    cadDataJson: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    return await updateItemCore(ctx, args);
  },
});

export const updateItemReceipt = mutation({
  args: {
    itemId: v.id("machiningOrderItems"),
    receivedQuantity: v.number(),
  },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    return await updateItemReceiptCore(ctx, args);
  },
});

export const receiveAllItems = mutation({
  args: {
    machiningOrderId: v.id("machiningOrders"),
    received: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    return await receiveAllItemsCore(ctx, args);
  },
});

export const removeItem = mutation({
  args: { itemId: v.id("machiningOrderItems") },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    await removeItemCore(ctx, args.itemId);
  },
});
