import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { isTabletTokenValid } from "./machiningOrders";

export const PAINT_SHOP_ORDER_STATUS_VALIDATOR = v.union(
  v.literal("utworzono"),
  v.literal("do_zamowienia"),
  v.literal("zamowiono"),
  v.literal("do_odbioru"),
  v.literal("odebrane")
);

export type PaintShopOrderStatus =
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

async function nextPaintShopOrderNumber(ctx: MutationCtx): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `LAK/${year}/`;
  const existing = await ctx.db.query("paintShopOrders").collect();
  let maxSeq = 0;
  for (const row of existing) {
    if (row.orderNumber.startsWith(prefix)) {
      const n = parseInt(row.orderNumber.slice(prefix.length), 10);
      if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, "0")}`;
}

export async function listForDashboardCore(ctx: QueryCtx) {
  const [orders, allItems] = await Promise.all([
    ctx.db.query("paintShopOrders").withIndex("by_createdAt").order("desc").collect(),
    ctx.db.query("paintShopOrderItems").collect(),
  ]);

  const itemsByOrder = new Map<string, typeof allItems>();
  for (const item of allItems) {
    const key = String(item.paintShopOrderId);
    const list = itemsByOrder.get(key) ?? [];
    list.push(item);
    itemsByOrder.set(key, list);
  }

  const uniqueOrderIds = new Set<Id<"orders">>();
  for (const po of orders) {
    if (po.orderId) uniqueOrderIds.add(po.orderId);
  }

  const crmOrderDocs = await Promise.all([...uniqueOrderIds].map((id) => ctx.db.get(id)));
  const crmOrderMap = new Map(
    crmOrderDocs
      .filter((o): o is NonNullable<typeof o> => Boolean(o))
      .map((o) => [String(o._id), o])
  );

  return orders.map((po) => {
    const items = (itemsByOrder.get(String(po._id)) ?? []).sort(
      (a, b) => a.order - b.order || a.createdAt - b.createdAt
    );
    const crmOrder = po.orderId ? crmOrderMap.get(String(po.orderId)) ?? null : null;

    let totalPieces = 0;
    let receivedPieces = 0;
    for (const it of items) {
      const qty = it.quantity > 0 ? it.quantity : 1;
      const rec = Math.min(qty, Math.max(0, it.receivedQuantity ?? 0));
      totalPieces += qty;
      receivedPieces += rec;
    }

    return {
      ...po,
      crmOrder: crmOrder
        ? {
            _id: crmOrder._id,
            orderNumber: crmOrder.orderNumber,
            clientName: crmOrder.clientName,
          }
        : null,
      items,
      totalPieces,
      receivedPieces,
    };
  });
}

export async function createOrderCore(
  ctx: MutationCtx,
  args: {
    orderId?: Id<"orders">;
    supplierName?: string;
    orderDate?: string;
    pickupDate?: string;
    notes?: string;
    status?: PaintShopOrderStatus;
    createdBy?: Id<"users">;
  }
) {
  if (args.orderId) {
    const crmOrder = await ctx.db.get(args.orderId);
    if (!crmOrder) throw new Error("Nie znaleziono wskazanego zlecenia CRM.");
  }

  const now = Date.now();
  const orderNumber = await nextPaintShopOrderNumber(ctx);

  const id = await ctx.db.insert("paintShopOrders", {
    orderNumber,
    orderId: args.orderId,
    supplierName: args.supplierName?.trim() || undefined,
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
    id: Id<"paintShopOrders">;
    orderId?: Id<"orders"> | null;
    supplierName?: string | null;
    orderDate?: string | null;
    pickupDate?: string | null;
    notes?: string | null;
    status?: PaintShopOrderStatus;
  }
) {
  const existing = await ctx.db.get(args.id);
  if (!existing) throw new Error("Nie znaleziono zamówienia do lakierni.");

  const patch: Record<string, unknown> = { updatedAt: Date.now() };
  if (args.orderId !== undefined) {
    if (args.orderId === null) {
      patch.orderId = undefined;
    } else {
      const crmOrder = await ctx.db.get(args.orderId);
      if (!crmOrder) throw new Error("Nie znaleziono wskazanego zlecenia CRM.");
      patch.orderId = args.orderId;
    }
  }
  if (args.supplierName !== undefined) {
    patch.supplierName = args.supplierName?.trim() || undefined;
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
  if (args.status !== undefined) {
    patch.status = args.status;
  }

  await ctx.db.patch(args.id, patch);
  return args.id;
}

export async function deleteOrderCore(ctx: MutationCtx, id: Id<"paintShopOrders">) {
  const existing = await ctx.db.get(id);
  if (!existing) return;

  const items = await ctx.db
    .query("paintShopOrderItems")
    .withIndex("by_paintShopOrder", (q) => q.eq("paintShopOrderId", id))
    .collect();

  for (const item of items) {
    await ctx.db.delete(item._id);
  }
  await ctx.db.delete(id);
}

export async function addItemCore(
  ctx: MutationCtx,
  args: {
    paintShopOrderId: Id<"paintShopOrders">;
    name: string;
    colorCode?: string;
    quantity: number;
    lengthMm?: number;
    notes?: string;
  }
) {
  const parent = await ctx.db.get(args.paintShopOrderId);
  if (!parent) throw new Error("Nie znaleziono zamówienia do lakierni.");

  const trimmedName = args.name.trim();
  if (!trimmedName) throw new Error("Nazwa pozycji jest wymagana.");
  if (!Number.isFinite(args.quantity) || args.quantity <= 0) {
    throw new Error("Ilość musi być większa od 0.");
  }

  const existingItems = await ctx.db
    .query("paintShopOrderItems")
    .withIndex("by_paintShopOrder", (q) =>
      q.eq("paintShopOrderId", args.paintShopOrderId)
    )
    .collect();

  const maxOrder = existingItems.reduce((acc, it) => Math.max(acc, it.order), 0);
  const now = Date.now();

  const itemId = await ctx.db.insert("paintShopOrderItems", {
    paintShopOrderId: args.paintShopOrderId,
    order: maxOrder + 1,
    name: trimmedName,
    colorCode: args.colorCode?.trim() || undefined,
    quantity: Math.round(args.quantity * 100) / 100,
    receivedQuantity: 0,
    lengthMm:
      args.lengthMm !== undefined && Number.isFinite(args.lengthMm) && args.lengthMm > 0
        ? Math.round(args.lengthMm * 10) / 10
        : undefined,
    notes: args.notes?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  });

  await ctx.db.patch(args.paintShopOrderId, { updatedAt: now });
  return itemId;
}

export async function updateItemCore(
  ctx: MutationCtx,
  args: {
    itemId: Id<"paintShopOrderItems">;
    name?: string;
    colorCode?: string | null;
    quantity?: number;
    lengthMm?: number | null;
    notes?: string | null;
  }
) {
  const existing = await ctx.db.get(args.itemId);
  if (!existing) throw new Error("Nie znaleziono pozycji lakierni.");

  const now = Date.now();
  const patch: Record<string, unknown> = { updatedAt: now };

  if (args.name !== undefined) {
    const trimmed = args.name.trim();
    if (!trimmed) throw new Error("Nazwa pozycji nie może być pusta.");
    patch.name = trimmed;
  }
  if (args.colorCode !== undefined) {
    patch.colorCode = args.colorCode?.trim() || undefined;
  }
  if (args.quantity !== undefined) {
    if (!Number.isFinite(args.quantity) || args.quantity <= 0) {
      throw new Error("Ilość musi być większa od 0.");
    }
    patch.quantity = Math.round(args.quantity * 100) / 100;
  }
  if (args.lengthMm !== undefined) {
    patch.lengthMm =
      args.lengthMm !== null && Number.isFinite(args.lengthMm) && args.lengthMm > 0
        ? Math.round(args.lengthMm * 10) / 10
        : undefined;
  }
  if (args.notes !== undefined) {
    patch.notes = args.notes?.trim() || undefined;
  }

  await ctx.db.patch(args.itemId, patch);
  await ctx.db.patch(existing.paintShopOrderId, { updatedAt: now });
  return args.itemId;
}

export async function updateItemReceiptCore(
  ctx: MutationCtx,
  args: {
    itemId: Id<"paintShopOrderItems">;
    receivedQuantity: number;
  }
) {
  const existing = await ctx.db.get(args.itemId);
  if (!existing) throw new Error("Nie znaleziono pozycji lakierni.");

  const clamped = Math.min(
    existing.quantity,
    Math.max(0, Math.round(args.receivedQuantity * 100) / 100)
  );
  const now = Date.now();

  await ctx.db.patch(args.itemId, {
    receivedQuantity: clamped,
    updatedAt: now,
  });

  const allItems = await ctx.db
    .query("paintShopOrderItems")
    .withIndex("by_paintShopOrder", (q) =>
      q.eq("paintShopOrderId", existing.paintShopOrderId)
    )
    .collect();

  const parent = await ctx.db.get(existing.paintShopOrderId);
  if (parent) {
    const allReceived =
      allItems.length > 0 &&
      allItems.every((it) => {
        const rec = it._id === args.itemId ? clamped : (it.receivedQuantity ?? 0);
        return rec >= it.quantity;
      });
    const nextStatus = allReceived
      ? "odebrane"
      : parent.status === "odebrane"
        ? "do_odbioru"
        : parent.status;

    await ctx.db.patch(existing.paintShopOrderId, {
      status: nextStatus,
      updatedAt: now,
    });
  }
}

export async function receiveAllItemsCore(
  ctx: MutationCtx,
  args: {
    paintShopOrderId: Id<"paintShopOrders">;
    received: boolean;
  }
) {
  const parent = await ctx.db.get(args.paintShopOrderId);
  if (!parent) throw new Error("Nie znaleziono zamówienia do lakierni.");

  const items = await ctx.db
    .query("paintShopOrderItems")
    .withIndex("by_paintShopOrder", (q) =>
      q.eq("paintShopOrderId", args.paintShopOrderId)
    )
    .collect();

  const now = Date.now();
  for (const it of items) {
    await ctx.db.patch(it._id, {
      receivedQuantity: args.received ? it.quantity : 0,
      updatedAt: now,
    });
  }

  await ctx.db.patch(args.paintShopOrderId, {
    status: args.received ? "odebrane" : "do_odbioru",
    updatedAt: now,
  });
}

export async function removeItemCore(ctx: MutationCtx, itemId: Id<"paintShopOrderItems">) {
  const existing = await ctx.db.get(itemId);
  if (!existing) return;

  await ctx.db.delete(itemId);
  await ctx.db.patch(existing.paintShopOrderId, { updatedAt: Date.now() });
}

export const listForDashboard = query({
  args: {},
  handler: async (ctx) => {
    await requireAuth(ctx);
    return await listForDashboardCore(ctx);
  },
});

export const createOrder = mutation({
  args: {
    orderId: v.optional(v.id("orders")),
    supplierName: v.optional(v.string()),
    orderDate: v.optional(v.string()),
    pickupDate: v.optional(v.string()),
    notes: v.optional(v.string()),
    status: v.optional(PAINT_SHOP_ORDER_STATUS_VALIDATOR),
  },
  handler: async (ctx, args) => {
    const userId = await requireAuth(ctx);
    return await createOrderCore(ctx, { ...args, createdBy: userId });
  },
});

export const updateOrder = mutation({
  args: {
    id: v.id("paintShopOrders"),
    orderId: v.optional(v.union(v.id("orders"), v.null())),
    supplierName: v.optional(v.union(v.string(), v.null())),
    orderDate: v.optional(v.union(v.string(), v.null())),
    pickupDate: v.optional(v.union(v.string(), v.null())),
    notes: v.optional(v.union(v.string(), v.null())),
    status: v.optional(PAINT_SHOP_ORDER_STATUS_VALIDATOR),
  },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    return await updateOrderCore(ctx, args);
  },
});

export const deleteOrder = mutation({
  args: { id: v.id("paintShopOrders") },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    await deleteOrderCore(ctx, args.id);
  },
});

export const addItem = mutation({
  args: {
    paintShopOrderId: v.id("paintShopOrders"),
    name: v.string(),
    colorCode: v.optional(v.string()),
    quantity: v.number(),
    lengthMm: v.optional(v.number()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    return await addItemCore(ctx, args);
  },
});

export const updateItem = mutation({
  args: {
    itemId: v.id("paintShopOrderItems"),
    name: v.optional(v.string()),
    colorCode: v.optional(v.union(v.string(), v.null())),
    quantity: v.optional(v.number()),
    lengthMm: v.optional(v.union(v.number(), v.null())),
    notes: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    return await updateItemCore(ctx, args);
  },
});

export const updateItemReceipt = mutation({
  args: {
    itemId: v.id("paintShopOrderItems"),
    receivedQuantity: v.number(),
  },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    await updateItemReceiptCore(ctx, args);
  },
});

export const receiveAllItems = mutation({
  args: {
    paintShopOrderId: v.id("paintShopOrders"),
    received: v.boolean(),
  },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    await receiveAllItemsCore(ctx, args);
  },
});

export const removeItem = mutation({
  args: { itemId: v.id("paintShopOrderItems") },
  handler: async (ctx, args) => {
    await requireAuth(ctx);
    await removeItemCore(ctx, args.itemId);
  },
});

// --- Tablet (dostęp przez token) ---

const TABLET_VISIBLE_STATUSES: PaintShopOrderStatus[] = ["zamowiono", "do_odbioru"];

export async function listForTabletCore(ctx: QueryCtx) {
  const all = await listForDashboardCore(ctx);
  return all
    .filter((o) => TABLET_VISIBLE_STATUSES.includes(o.status))
    .map((o) => ({
      _id: o._id,
      orderNumber: o.orderNumber,
      supplierName: o.supplierName,
      status: o.status,
      orderDate: o.orderDate,
      pickupDate: o.pickupDate,
      totalPieces: o.totalPieces,
      receivedPieces: o.receivedPieces,
      crmOrder: o.crmOrder
        ? { orderNumber: o.crmOrder.orderNumber, clientName: o.crmOrder.clientName }
        : null,
      items: o.items.map((it, idx) => ({
        _id: it._id,
        position: idx + 1,
        name: it.name,
        colorCode: it.colorCode,
        quantity: it.quantity,
        receivedQuantity: it.receivedQuantity ?? 0,
        lengthMm: it.lengthMm,
        notes: it.notes,
      })),
    }));
}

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
  args: { itemId: Id<"paintShopOrderItems">; received: boolean }
) {
  const existing = await ctx.db.get(args.itemId);
  if (!existing) throw new Error("Nie znaleziono pozycji lakierni.");

  const parent = await ctx.db.get(existing.paintShopOrderId);
  if (!parent || !TABLET_VISIBLE_STATUSES.includes(parent.status)) {
    throw new Error("To zamówienie nie jest dostępne na tablecie.");
  }

  return await updateItemReceiptCore(ctx, {
    itemId: args.itemId,
    receivedQuantity: args.received ? existing.quantity : 0,
  });
}

export const setItemReceiptForTablet = mutation({
  args: {
    token: v.string(),
    itemId: v.id("paintShopOrderItems"),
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

export const receiveAllForTablet = mutation({
  args: {
    token: v.string(),
    paintShopOrderId: v.id("paintShopOrders"),
    received: v.boolean(),
  },
  handler: async (ctx, args) => {
    if (!isTabletTokenValid(args.token, process.env.TABLET_ACCESS_TOKEN)) {
      throw new Error("Brak dostępu.");
    }
    const parent = await ctx.db.get(args.paintShopOrderId);
    if (!parent || !TABLET_VISIBLE_STATUSES.includes(parent.status)) {
      throw new Error("To zamówienie nie jest dostępne na tablecie.");
    }
    return await receiveAllItemsCore(ctx, {
      paintShopOrderId: args.paintShopOrderId,
      received: args.received,
    });
  },
});
