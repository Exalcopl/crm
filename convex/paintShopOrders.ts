import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  isTabletTokenValid,
  updateItemReceiptCore as updateMachiningItemReceiptCore,
} from "./machiningOrders";
import {
  toggleItemPickedUpCore as toggleMaterialItemPickedUpCore,
  toggleOrderPickedUpCore as toggleMaterialOrderPickedUpCore,
} from "./orderMaterialOrders";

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

  return await Promise.all(
    orders.map(async (po) => {
      const rawItems = (itemsByOrder.get(String(po._id)) ?? []).sort(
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
    })
  );
}

export async function createOrderCore(
  ctx: MutationCtx,
  args: {
    orderId?: Id<"orders">;
    supplierId?: Id<"suppliers">;
    supplierName?: string;
    orderDate?: string;
    pickupDate?: string;
    notes?: string;
    status?: PaintShopOrderStatus;
    sourceType?: "machining" | "blachy";
    sourceOrderNumber?: string;
    sourceMachiningOrderId?: Id<"machiningOrders">;
    sourceMachiningItemIds?: Id<"machiningOrderItems">[];
    sourceMaterialOrderId?: Id<"orderMaterialOrders">;
    sourceMaterialLps?: number[];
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
    supplierId: args.supplierId,
    supplierName: args.supplierName?.trim() || undefined,
    status: args.status ?? "do_zamowienia",
    orderDate: args.orderDate?.trim() || undefined,
    pickupDate: args.pickupDate?.trim() || undefined,
    notes: args.notes?.trim() || undefined,
    sourceType: args.sourceType,
    sourceOrderNumber: args.sourceOrderNumber?.trim() || undefined,
    sourceMachiningOrderId: args.sourceMachiningOrderId,
    sourceMachiningItemIds: args.sourceMachiningItemIds,
    sourceMaterialOrderId: args.sourceMaterialOrderId,
    sourceMaterialLps: args.sourceMaterialLps,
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

  // Jeśli zamówienie w lakierni nie zostało jeszcze odebrane, cofnij odbiór na pozycjach źródłowych
  if (existing.status !== "odebrane") {
    if (existing.sourceType === "machining" && existing.sourceMachiningItemIds?.length) {
      for (const machItemId of existing.sourceMachiningItemIds) {
        const machItem = await ctx.db.get(machItemId);
        if (machItem && (machItem.receivedQuantity ?? 0) > 0) {
          await updateMachiningItemReceiptCore(ctx, {
            itemId: machItemId,
            receivedQuantity: 0,
          });
        }
      }
    } else if (existing.sourceType === "blachy" && existing.sourceMaterialOrderId) {
      const matOrder = await ctx.db.get(existing.sourceMaterialOrderId);
      if (matOrder) {
        if (!existing.sourceMaterialLps || existing.sourceMaterialLps.length === 0) {
          if (matOrder.pickedUp) {
            await toggleMaterialOrderPickedUpCore(ctx, {
              id: matOrder._id,
              pickedUp: false,
            });
          }
        } else {
          for (const lp of existing.sourceMaterialLps) {
            const it = matOrder.items.find((x) => x.lp === lp);
            if (it && (matOrder.pickedUp || it.pickedUp)) {
              await toggleMaterialItemPickedUpCore(ctx, {
                id: matOrder._id,
                lp,
              });
            }
          }
        }
      }
    }
  }

  const items = await ctx.db
    .query("paintShopOrderItems")
    .withIndex("by_paintShopOrder", (q) => q.eq("paintShopOrderId", id))
    .collect();

  for (const item of items) {
    await ctx.db.delete(item._id);
  }
  const stillExists = await ctx.db.get(id);
  if (stillExists) {
    await ctx.db.delete(id);
  }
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
    drawingStorageId?: Id<"_storage">;
    cadDataJson?: string;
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
    drawingStorageId: args.drawingStorageId,
    cadDataJson: args.cadDataJson,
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
        drawingUrl: it.drawingUrl,
        cadDataJson: it.cadDataJson,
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

function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export async function listSuppliersForTabletCore(ctx: QueryCtx) {
  const [suppliers, categories] = await Promise.all([
    ctx.db
      .query("suppliers")
      .withIndex("by_active", (q) => q.eq("isActive", true))
      .collect(),
    ctx.db.query("orderCategories").collect(),
  ]);

  const paintShopCatIds = new Set(
    categories
      .filter((c) => c.name.toLowerCase().includes("lakier"))
      .map((c) => c._id)
  );

  return suppliers
    .map((s) => {
      const hasCat = (s.orderCategoryIds ?? []).some((id) => paintShopCatIds.has(id));
      const hasLegacyCat = (s.category ?? "").toLowerCase().includes("lakier");
      return {
        _id: s._id,
        name: s.name,
        city: s.city,
        isPaintShop: hasCat || hasLegacyCat,
      };
    })
    .sort((a, b) => {
      if (a.isPaintShop !== b.isPaintShop) return a.isPaintShop ? -1 : 1;
      return a.name.localeCompare(b.name, "pl");
    });
}

export const listSuppliersForTablet = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (!isTabletTokenValid(args.token, process.env.TABLET_ACCESS_TOKEN)) {
      return null;
    }
    return await listSuppliersForTabletCore(ctx);
  },
});

export async function redirectFromMachiningForTabletCore(
  ctx: MutationCtx,
  args: {
    machiningOrderId: Id<"machiningOrders">;
    itemIds: Id<"machiningOrderItems">[];
    supplierId?: Id<"suppliers">;
    supplierName: string;
    colorCode?: string;
    pickupDate?: string;
    notes?: string;
  }
) {
  const supplierName = args.supplierName.trim();
  if (!supplierName) throw new Error("Wybierz lub wpisz dostawcę lakierni.");
  if (args.itemIds.length === 0) {
    throw new Error("Wybierz przynajmniej jedną pozycję do przekazania.");
  }

  const machiningOrder = await ctx.db.get(args.machiningOrderId);
  if (!machiningOrder) throw new Error("Nie znaleziono zamówienia na obróbkę.");

  const itemsToRedirect = [];
  for (const itemId of args.itemIds) {
    const it = await ctx.db.get(itemId);
    if (!it || it.machiningOrderId !== args.machiningOrderId) {
      throw new Error("Nieprawidłowa pozycja obróbki.");
    }
    itemsToRedirect.push(it);
  }

  const created = await createOrderCore(ctx, {
    orderId: machiningOrder.orderId,
    supplierId: args.supplierId,
    supplierName,
    orderDate: todayIsoDate(),
    pickupDate: args.pickupDate,
    notes: args.notes,
    status: "zamowiono",
    sourceType: "machining",
    sourceOrderNumber: machiningOrder.orderNumber,
    sourceMachiningOrderId: args.machiningOrderId,
    sourceMachiningItemIds: args.itemIds,
  });

  const colorCode = args.colorCode?.trim() || undefined;
  const extraNotes = args.notes?.trim() || undefined;

  for (const it of itemsToRedirect) {
    await updateMachiningItemReceiptCore(ctx, {
      itemId: it._id,
      receivedQuantity: it.quantity,
    });
    const combinedNotes = [it.notes, extraNotes].filter(Boolean).join(" · ") || undefined;
    await addItemCore(ctx, {
      paintShopOrderId: created.id,
      name: it.name,
      colorCode: colorCode ?? it.colorCode,
      quantity: it.quantity,
      lengthMm: it.lengthMm,
      notes: combinedNotes,
      drawingStorageId: it.drawingStorageId,
      cadDataJson: it.cadDataJson,
    });
  }

  return created;
}

export const redirectFromMachiningForTablet = mutation({
  args: {
    token: v.string(),
    machiningOrderId: v.id("machiningOrders"),
    itemIds: v.array(v.id("machiningOrderItems")),
    supplierId: v.optional(v.id("suppliers")),
    supplierName: v.string(),
    colorCode: v.optional(v.string()),
    pickupDate: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!isTabletTokenValid(args.token, process.env.TABLET_ACCESS_TOKEN)) {
      throw new Error("Brak dostępu.");
    }
    return await redirectFromMachiningForTabletCore(ctx, args);
  },
});

export async function redirectFromBlachyForTabletCore(
  ctx: MutationCtx,
  args: {
    materialOrderId: Id<"orderMaterialOrders">;
    lps: number[];
    supplierId?: Id<"suppliers">;
    supplierName: string;
    colorCode?: string;
    pickupDate?: string;
    notes?: string;
  }
) {
  const supplierName = args.supplierName.trim();
  if (!supplierName) throw new Error("Wybierz lub wpisz dostawcę lakierni.");

  const matOrder = await ctx.db.get(args.materialOrderId);
  if (!matOrder) throw new Error("Nie znaleziono zamówienia Blachy.");

  const created = await createOrderCore(ctx, {
    orderId: matOrder.orderId,
    supplierId: args.supplierId,
    supplierName,
    orderDate: todayIsoDate(),
    pickupDate: args.pickupDate,
    notes: args.notes,
    status: "zamowiono",
    sourceType: "blachy",
    sourceOrderNumber: matOrder.orderNumber,
    sourceMaterialOrderId: args.materialOrderId,
    sourceMaterialLps: args.lps,
  });

  const colorCode = args.colorCode?.trim() || undefined;
  const extraNotes = args.notes?.trim() || undefined;

  if (matOrder.items.length === 0) {
    await toggleMaterialOrderPickedUpCore(ctx, {
      id: args.materialOrderId,
      pickedUp: true,
    });
    await addItemCore(ctx, {
      paintShopOrderId: created.id,
      name: `${matOrder.materialName} (${matOrder.orderNumber})`,
      colorCode,
      quantity: 1,
      notes: extraNotes,
    });
    return created;
  }

  const lpSet = new Set(args.lps);
  const selectedItems = matOrder.items.filter((it) => lpSet.has(it.lp));
  if (selectedItems.length === 0) {
    throw new Error("Wybierz przynajmniej jedną pozycję do przekazania.");
  }

  for (const it of selectedItems) {
    if (!it.pickedUp) {
      await toggleMaterialItemPickedUpCore(ctx, {
        id: args.materialOrderId,
        lp: it.lp,
      });
    }
    const dims =
      it.widthMm && it.heightMm
        ? `${it.widthMm} × ${it.heightMm} mm`
        : it.widthMm
          ? `${it.widthMm} mm`
          : it.heightMm
            ? `${it.heightMm} mm`
            : null;
    const itemName = dims || it.description || `Pozycja ${it.lp}`;
    const itemNotes =
      [dims && it.description ? it.description : null, it.glassPosition, extraNotes]
        .filter(Boolean)
        .join(" · ") || undefined;

    await addItemCore(ctx, {
      paintShopOrderId: created.id,
      name: itemName,
      colorCode,
      quantity: it.quantity > 0 ? it.quantity : 1,
      notes: itemNotes,
    });
  }

  return created;
}

export const redirectFromBlachyForTablet = mutation({
  args: {
    token: v.string(),
    materialOrderId: v.id("orderMaterialOrders"),
    lps: v.array(v.number()),
    supplierId: v.optional(v.id("suppliers")),
    supplierName: v.string(),
    colorCode: v.optional(v.string()),
    pickupDate: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!isTabletTokenValid(args.token, process.env.TABLET_ACCESS_TOKEN)) {
      throw new Error("Brak dostępu.");
    }
    return await redirectFromBlachyForTabletCore(ctx, args);
  },
});
