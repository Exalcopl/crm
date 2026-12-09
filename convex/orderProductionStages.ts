import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";

const STAGE_PALETTE = [
  "#0ea5e9", // sky
  "#10b981", // emerald
  "#f59e0b", // amber
  "#8b5cf6", // violet
  "#ec4899", // pink
  "#06b6d4", // cyan
  "#6366f1", // indigo
  "#f97316", // orange
];

function dedupeNumbers(nums: number[]): number[] {
  return Array.from(new Set(nums)).sort((a, b) => a - b);
}

async function detachItemsFromOtherStages(
  ctx: MutationCtx,
  orderId: Id<"orders">,
  itemLps: number[],
  excludeStageId?: Id<"orderProductionStages">
) {
  if (itemLps.length === 0) return;
  const lpSet = new Set(itemLps);
  const existing = await ctx.db
    .query("orderProductionStages")
    .withIndex("by_order", (q) => q.eq("orderId", orderId))
    .collect();

  for (const stage of existing) {
    if (excludeStageId && stage._id === excludeStageId) continue;
    const filtered = stage.itemLps.filter((lp) => !lpSet.has(lp));
    if (filtered.length !== stage.itemLps.length) {
      const nextProduced = (stage.producedItemLps ?? []).filter((lp) => !lpSet.has(lp));
      await ctx.db.patch(stage._id, {
        itemLps: filtered,
        ...(stage.producedItemLps !== undefined ? { producedItemLps: nextProduced } : {}),
      });
    }
  }
}

async function logStageActivity(
  ctx: MutationCtx,
  orderId: Id<"orders">,
  userId: Id<"users">,
  type: string,
  title: string,
  detail: string
) {
  const user = await ctx.db.get(userId);
  await ctx.db.insert("orderActivity", {
    orderId,
    type,
    title,
    detail,
    authorId: userId,
    authorName: user?.name || user?.email || "System",
    createdAt: Date.now(),
  });
}

export const listByOrder = query({
  args: { orderId: v.id("orders") },
  handler: async (ctx, args) => {
    const stages = await ctx.db
      .query("orderProductionStages")
      .withIndex("by_order_sort", (q) => q.eq("orderId", args.orderId))
      .collect();
    return stages.sort((a, b) => a.order - b.order);
  },
});

export const listAllForGantt = query({
  args: {},
  handler: async (ctx) => {
    const stages = await ctx.db.query("orderProductionStages").collect();
    return stages.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  },
});

export function generateNextAutoStageName(existingNames: string[]): string {
  let maxNumber = 0;
  const usedLower = new Set<string>();
  for (const raw of existingNames) {
    const trimmed = raw.trim();
    usedLower.add(trimmed.toLowerCase());
    const match = trimmed.match(/^etap\s+(\d+)\b/i);
    if (match && match[1]) {
      const num = Number(match[1]);
      if (Number.isFinite(num) && num > maxNumber) {
        maxNumber = num;
      }
    }
  }
  let nextNum = Math.max(existingNames.length, maxNumber) + 1;
  while (usedLower.has(`etap ${nextNum}`)) {
    nextNum += 1;
  }
  return `ETAP ${nextNum}`;
}

export async function createOrderProductionStageCore(
  ctx: MutationCtx,
  args: {
    orderId: Id<"orders">;
    name?: string;
    itemLps: number[];
    color?: string;
  },
  userId: Id<"users">
) {
  const order = await ctx.db.get(args.orderId);
  if (!order) throw new Error("Zlecenie nie istnieje.");

  const validLps = new Set((order.items ?? []).map((it) => it.lp));
  const cleanLps = dedupeNumbers(args.itemLps.filter((lp) => validLps.has(lp)));

  // 1:1 assignment: detach selected items from any previous stage on this order
  await detachItemsFromOtherStages(ctx, args.orderId, cleanLps);

  const existing = await ctx.db
    .query("orderProductionStages")
    .withIndex("by_order", (q) => q.eq("orderId", args.orderId))
    .collect();
  const trimmedName =
    args.name?.trim() || generateNextAutoStageName(existing.map((s) => s.name));
  const maxOrder = existing.reduce((max, s) => Math.max(max, s.order), -1);
  const color =
    args.color || STAGE_PALETTE[existing.length % STAGE_PALETTE.length];

  const stageId = await ctx.db.insert("orderProductionStages", {
    orderId: args.orderId,
    name: trimmedName,
    color,
    order: maxOrder + 1,
    itemLps: cleanLps,
    createdAt: Date.now(),
  });

  await logStageActivity(
    ctx,
    args.orderId,
    userId,
    "production_stage_created",
    "Utworzono etap produkcji",
    `Etap „${trimmedName}” (${cleanLps.length} poz.)`
  );

  return stageId;
}

export async function renameOrderProductionStageCore(
  ctx: MutationCtx,
  args: { id: Id<"orderProductionStages">; name: string },
  userId: Id<"users">
) {
  const stage = await ctx.db.get(args.id);
  if (!stage) throw new Error("Etap produkcji nie istnieje.");

  const trimmedName = args.name.trim();
  if (!trimmedName) throw new Error("Nazwa etapu nie może być pusta.");

  await ctx.db.patch(args.id, { name: trimmedName });

  await logStageActivity(
    ctx,
    stage.orderId,
    userId,
    "production_stage_renamed",
    "Zmieniono nazwę etapu produkcji",
    `„${stage.name}” → „${trimmedName}”`
  );
}

export async function assignItemsToStageCore(
  ctx: MutationCtx,
  args: { id: Id<"orderProductionStages">; itemLps: number[] },
  userId: Id<"users">
) {
  const stage = await ctx.db.get(args.id);
  if (!stage) throw new Error("Etap produkcji nie istnieje.");

  const order = await ctx.db.get(stage.orderId);
  if (!order) throw new Error("Zlecenie nie istnieje.");

  const validLps = new Set((order.items ?? []).map((it) => it.lp));
  const cleanLps = dedupeNumbers(args.itemLps.filter((lp) => validLps.has(lp)));

  await detachItemsFromOtherStages(ctx, stage.orderId, cleanLps, stage._id);
  const cleanSet = new Set(cleanLps);
  const nextProduced = (stage.producedItemLps ?? []).filter((lp) => cleanSet.has(lp));
  await ctx.db.patch(args.id, {
    itemLps: cleanLps,
    ...(stage.producedItemLps !== undefined ? { producedItemLps: nextProduced } : {}),
  });

  await logStageActivity(
    ctx,
    stage.orderId,
    userId,
    "production_stage_items_updated",
    "Zaktualizowano pozycje etapu",
    `Etap „${stage.name}” ma teraz ${cleanLps.length} przypisanych pozycji.`
  );
}

export async function unassignItemFromStageCore(
  ctx: MutationCtx,
  args: { orderId: Id<"orders">; lp: number },
  userId: Id<"users">
) {
  const stages = await ctx.db
    .query("orderProductionStages")
    .withIndex("by_order", (q) => q.eq("orderId", args.orderId))
    .collect();

  for (const stage of stages) {
    if (stage.itemLps.includes(args.lp)) {
      const nextProduced = (stage.producedItemLps ?? []).filter((itemLp) => itemLp !== args.lp);
      await ctx.db.patch(stage._id, {
        itemLps: stage.itemLps.filter((itemLp) => itemLp !== args.lp),
        ...(stage.producedItemLps !== undefined ? { producedItemLps: nextProduced } : {}),
      });
      await logStageActivity(
        ctx,
        args.orderId,
        userId,
        "production_stage_items_updated",
        "Odpięto pozycję od etapu",
        `Odpięto pozycję Lp. ${args.lp} od etapu „${stage.name}”.`
      );
    }
  }
}

export async function updateOrderProductionStageDatesCore(
  ctx: MutationCtx,
  args: {
    id: Id<"orderProductionStages">;
    startDate?: string;
    endDate?: string;
  },
  userId: Id<"users">
) {
  const stage = await ctx.db.get(args.id);
  if (!stage) throw new Error("Etap produkcji nie istnieje.");

  const startDate = args.startDate?.trim() || undefined;
  const endDate = args.endDate?.trim() || undefined;

  if (startDate && endDate && startDate > endDate) {
    throw new Error("Data początkowa nie może być późniejsza niż końcowa.");
  }

  await ctx.db.patch(args.id, {
    startDate,
    endDate,
  });

  await logStageActivity(
    ctx,
    stage.orderId,
    userId,
    "production_stage_dates_updated",
    "Zaktualizowano termin etapu produkcji",
    startDate && endDate
      ? `Etap „${stage.name}”: ${startDate} – ${endDate}`
      : `Wyczyszczono termin etapu „${stage.name}”`
  );
}

export interface OrderStagePhaseDatesArgs {
  id: Id<"orderProductionStages">;
  kompletacjaStartDate?: string | null;
  kompletacjaEndDate?: string | null;
  productionStartDate?: string | null;
  productionEndDate?: string | null;
  readyForReleaseStartDate?: string | null;
  readyForReleaseEndDate?: string | null;
  deliveryDate?: string | null;
  assemblyStartDate?: string | null;
  assemblyEndDate?: string | null;
}

function validateRange(label: string, start: string | undefined, end: string | undefined) {
  if (start && end && start > end) {
    throw new Error(`${label}: data początkowa nie może być późniejsza niż końcowa.`);
  }
}

export async function updateOrderProductionStagePhaseDatesCore(
  ctx: MutationCtx,
  args: OrderStagePhaseDatesArgs,
  userId: Id<"users">
) {
  const stage = await ctx.db.get(args.id);
  if (!stage) throw new Error("Etap produkcji nie istnieje.");

  const patch: Record<string, string | undefined> = {};
  const changedLabels: string[] = [];

  const applyField = (key: keyof Omit<OrderStagePhaseDatesArgs, "id">) => {
    const val = args[key];
    if (val === undefined) return;
    patch[key] = val === null ? undefined : val.trim() || undefined;
  };

  applyField("kompletacjaStartDate");
  applyField("kompletacjaEndDate");
  applyField("productionStartDate");
  applyField("productionEndDate");
  applyField("readyForReleaseStartDate");
  applyField("readyForReleaseEndDate");
  applyField("deliveryDate");
  applyField("assemblyStartDate");
  applyField("assemblyEndDate");

  // Keep legacy startDate/endDate in sync if production range is modified
  if (args.productionStartDate !== undefined) {
    patch.startDate = patch.productionStartDate;
  }
  if (args.productionEndDate !== undefined) {
    patch.endDate = patch.productionEndDate;
  }

  const nextKompStart = "kompletacjaStartDate" in patch ? patch.kompletacjaStartDate : stage.kompletacjaStartDate;
  const nextKompEnd = "kompletacjaEndDate" in patch ? patch.kompletacjaEndDate : stage.kompletacjaEndDate;
  const nextProdStart = "productionStartDate" in patch ? patch.productionStartDate : stage.productionStartDate;
  const nextProdEnd = "productionEndDate" in patch ? patch.productionEndDate : stage.productionEndDate;
  const nextReadyStart = "readyForReleaseStartDate" in patch ? patch.readyForReleaseStartDate : stage.readyForReleaseStartDate;
  const nextReadyEnd = "readyForReleaseEndDate" in patch ? patch.readyForReleaseEndDate : stage.readyForReleaseEndDate;
  const nextAsmStart = "assemblyStartDate" in patch ? patch.assemblyStartDate : stage.assemblyStartDate;
  const nextAsmEnd = "assemblyEndDate" in patch ? patch.assemblyEndDate : stage.assemblyEndDate;

  validateRange("Kompletacja", nextKompStart, nextKompEnd);
  validateRange("Produkcja", nextProdStart, nextProdEnd);
  validateRange("Gotowe do wydania", nextReadyStart, nextReadyEnd);
  validateRange("Montaż", nextAsmStart, nextAsmEnd);

  if (args.kompletacjaStartDate !== undefined || args.kompletacjaEndDate !== undefined) {
    changedLabels.push("Kompletacja");
  }
  if (args.productionStartDate !== undefined || args.productionEndDate !== undefined) {
    changedLabels.push("Produkcja");
  }
  if (args.readyForReleaseStartDate !== undefined || args.readyForReleaseEndDate !== undefined) {
    changedLabels.push("Gotowe do wydania");
  }
  if (args.deliveryDate !== undefined) {
    changedLabels.push("Odbiór");
  }
  if (args.assemblyStartDate !== undefined || args.assemblyEndDate !== undefined) {
    changedLabels.push("Montaż");
  }

  if (Object.keys(patch).length > 0) {
    await ctx.db.patch(args.id, patch);
    await logStageActivity(
      ctx,
      stage.orderId,
      userId,
      "production_stage_dates_updated",
      "Zaktualizowano fazy etapu pozycji",
      `Etap „${stage.name}”: ${changedLabels.join(", ")}`
    );
  }
}

export async function removeOrderProductionStageCore(
  ctx: MutationCtx,
  args: { id: Id<"orderProductionStages"> },
  userId: Id<"users">
) {
  const stage = await ctx.db.get(args.id);
  if (!stage) throw new Error("Etap produkcji nie istnieje.");

  const kompletacjaItems = await ctx.db
    .query("orderStageKompletacjaItems")
    .withIndex("by_stage", (q) => q.eq("stageId", args.id))
    .collect();
  for (const kItem of kompletacjaItems) {
    await ctx.db.delete(kItem._id);
  }

  const assemblyChecklistItems = await ctx.db
    .query("orderStageAssemblyChecklistItems")
    .withIndex("by_stage", (q) => q.eq("stageId", args.id))
    .collect();
  for (const aItem of assemblyChecklistItems) {
    await ctx.db.delete(aItem._id);
  }

  await ctx.db.delete(args.id);

  await logStageActivity(
    ctx,
    stage.orderId,
    userId,
    "production_stage_removed",
    "Usunięto etap produkcji",
    `Usunięto etap „${stage.name}”.`
  );
}

export const create = mutation({
  args: {
    orderId: v.id("orders"),
    name: v.optional(v.string()),
    itemLps: v.array(v.number()),
    color: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return createOrderProductionStageCore(ctx, args, userId);
  },
});

export const rename = mutation({
  args: {
    id: v.id("orderProductionStages"),
    name: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return renameOrderProductionStageCore(ctx, args, userId);
  },
});

export const assignItems = mutation({
  args: {
    id: v.id("orderProductionStages"),
    itemLps: v.array(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return assignItemsToStageCore(ctx, args, userId);
  },
});

export const unassignItem = mutation({
  args: {
    orderId: v.id("orders"),
    lp: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return unassignItemFromStageCore(ctx, args, userId);
  },
});

export const updateDates = mutation({
  args: {
    id: v.id("orderProductionStages"),
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return updateOrderProductionStageDatesCore(ctx, args, userId);
  },
});

export const updateStageDates = mutation({
  args: {
    id: v.id("orderProductionStages"),
    kompletacjaStartDate: v.optional(v.union(v.string(), v.null())),
    kompletacjaEndDate: v.optional(v.union(v.string(), v.null())),
    productionStartDate: v.optional(v.union(v.string(), v.null())),
    productionEndDate: v.optional(v.union(v.string(), v.null())),
    readyForReleaseStartDate: v.optional(v.union(v.string(), v.null())),
    readyForReleaseEndDate: v.optional(v.union(v.string(), v.null())),
    deliveryDate: v.optional(v.union(v.string(), v.null())),
    assemblyStartDate: v.optional(v.union(v.string(), v.null())),
    assemblyEndDate: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return updateOrderProductionStagePhaseDatesCore(ctx, args, userId);
  },
});

export async function moveItemsToStageCore(
  ctx: MutationCtx,
  args: {
    orderId: Id<"orders">;
    targetStageId: Id<"orderProductionStages"> | null;
    itemLps: number[];
  },
  userId: Id<"users">
) {
  const order = await ctx.db.get(args.orderId);
  if (!order) throw new Error("Zlecenie nie istnieje.");

  const validLps = new Set((order.items ?? []).map((it) => it.lp));
  const cleanLps = dedupeNumbers(args.itemLps.filter((lp) => validLps.has(lp)));
  if (cleanLps.length === 0) return;

  if (args.targetStageId === null) {
    await detachItemsFromOtherStages(ctx, args.orderId, cleanLps);
    await logStageActivity(
      ctx,
      args.orderId,
      userId,
      "production_stage_items_updated",
      "Przeniesiono pozycje do backlogu",
      `Przeniesiono ${cleanLps.length} poz. do nieprzypisanych (Backlog).`
    );
    return;
  }

  const targetStage = await ctx.db.get(args.targetStageId);
  if (!targetStage || targetStage.orderId !== args.orderId) {
    throw new Error("Docelowy etap nie istnieje lub należy do innego zlecenia.");
  }

  await detachItemsFromOtherStages(ctx, args.orderId, cleanLps, targetStage._id);
  const merged = dedupeNumbers([...targetStage.itemLps, ...cleanLps]);
  await ctx.db.patch(targetStage._id, { itemLps: merged });

  await logStageActivity(
    ctx,
    args.orderId,
    userId,
    "production_stage_items_updated",
    "Przeniesiono pozycje do etapu",
    `Przeniesiono ${cleanLps.length} poz. do etapu „${targetStage.name}”.`
  );
}

export async function reorderOrderProductionStagesCore(
  ctx: MutationCtx,
  args: {
    orderId: Id<"orders">;
    orderedStageIds: Id<"orderProductionStages">[];
  },
  userId: Id<"users">
) {
  const stages = await ctx.db
    .query("orderProductionStages")
    .withIndex("by_order", (q) => q.eq("orderId", args.orderId))
    .collect();
  const stageMap = new Map(stages.map((s) => [s._id, s]));

  let orderIdx = 0;
  for (const stageId of args.orderedStageIds) {
    const stage = stageMap.get(stageId);
    if (!stage) continue;
    if (stage.order !== orderIdx) {
      await ctx.db.patch(stageId, { order: orderIdx });
    }
    orderIdx++;
  }

  await logStageActivity(
    ctx,
    args.orderId,
    userId,
    "production_stage_reordered",
    "Zmieniono kolejność etapów",
    `Zaktualizowano kolejność etapów produkcji (${orderIdx}).`
  );
}

export const remove = mutation({
  args: {
    id: v.id("orderProductionStages"),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return removeOrderProductionStageCore(ctx, args, userId);
  },
});

export const moveItems = mutation({
  args: {
    orderId: v.id("orders"),
    targetStageId: v.union(v.id("orderProductionStages"), v.null()),
    itemLps: v.array(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return moveItemsToStageCore(ctx, args, userId);
  },
});

export const reorder = mutation({
  args: {
    orderId: v.id("orders"),
    orderedStageIds: v.array(v.id("orderProductionStages")),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return reorderOrderProductionStagesCore(ctx, args, userId);
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Oznaczanie wyprodukowanych pozycji w etapie
// ─────────────────────────────────────────────────────────────────────────────

export async function toggleProducedItemCore(
  ctx: MutationCtx,
  args: { id: Id<"orderProductionStages">; lp: number; produced: boolean },
  userId: Id<"users">
) {
  const stage = await ctx.db.get(args.id);
  if (!stage) throw new Error("Etap produkcji nie istnieje.");
  if (!stage.itemLps.includes(args.lp)) {
    throw new Error(`Pozycja Lp. ${args.lp} nie jest przypisana do tego etapu.`);
  }

  const current = new Set(
    (stage.producedItemLps ?? []).filter((lp) => stage.itemLps.includes(lp))
  );
  const wasProduced = current.has(args.lp);
  if (wasProduced === args.produced) return;

  if (args.produced) {
    current.add(args.lp);
  } else {
    current.delete(args.lp);
  }

  const nextProduced = dedupeNumbers(Array.from(current));
  await ctx.db.patch(args.id, { producedItemLps: nextProduced });

  await logStageActivity(
    ctx,
    stage.orderId,
    userId,
    "production_stage_item_produced",
    args.produced
      ? "Oznaczono pozycję jako wyprodukowaną"
      : "Cofnięto oznaczenie wyprodukowania pozycji",
    `Etap „${stage.name}” · Lp. ${args.lp} (${nextProduced.length}/${stage.itemLps.length})`
  );
}

export async function setAllProducedCore(
  ctx: MutationCtx,
  args: { id: Id<"orderProductionStages">; produced: boolean },
  userId: Id<"users">
) {
  const stage = await ctx.db.get(args.id);
  if (!stage) throw new Error("Etap produkcji nie istnieje.");

  const nextProduced = args.produced ? dedupeNumbers(stage.itemLps) : [];
  await ctx.db.patch(args.id, { producedItemLps: nextProduced });

  await logStageActivity(
    ctx,
    stage.orderId,
    userId,
    "production_stage_item_produced",
    args.produced
      ? "Oznaczono wszystkie pozycje etapu jako wyprodukowane"
      : "Odznaczono wyprodukowanie pozycji etapu",
    `Etap „${stage.name}” (${nextProduced.length}/${stage.itemLps.length})`
  );
}

export const toggleProducedItem = mutation({
  args: {
    id: v.id("orderProductionStages"),
    lp: v.number(),
    produced: v.boolean(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return toggleProducedItemCore(ctx, args, userId);
  },
});

export const setAllProduced = mutation({
  args: {
    id: v.id("orderProductionStages"),
    produced: v.boolean(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return setAllProducedCore(ctx, args, userId);
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Powiązania etapów z pozycjami zamówień materiałów (orderMaterialOrders)
// ─────────────────────────────────────────────────────────────────────────────

export type StageMaterialItemRef = {
  materialOrderId: Id<"orderMaterialOrders">;
  lp: number;
};

function materialRefKey(ref: StageMaterialItemRef): string {
  return `${ref.materialOrderId}:${ref.lp}`;
}

function dedupeMaterialRefs(refs: StageMaterialItemRef[]): StageMaterialItemRef[] {
  const seen = new Set<string>();
  const out: StageMaterialItemRef[] = [];
  for (const r of refs) {
    const key = materialRefKey(r);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ materialOrderId: r.materialOrderId, lp: r.lp });
  }
  return out;
}

/**
 * Usuwa referencje do pozycji zamówień materiałów z etapów zlecenia,
 * dla których predicate zwraca true.
 */
export async function detachMaterialItemsFromStages(
  ctx: MutationCtx,
  orderId: Id<"orders">,
  predicate: (ref: StageMaterialItemRef) => boolean,
  excludeStageId?: Id<"orderProductionStages">
) {
  const stages = await ctx.db
    .query("orderProductionStages")
    .withIndex("by_order", (q) => q.eq("orderId", orderId))
    .collect();
  for (const stage of stages) {
    if (excludeStageId && stage._id === excludeStageId) continue;
    const current = stage.materialOrderItems ?? [];
    if (current.length === 0) continue;
    const filtered = current.filter((r) => !predicate(r));
    if (filtered.length !== current.length) {
      await ctx.db.patch(stage._id, { materialOrderItems: filtered });
    }
  }
}

export async function setStageMaterialOrderItemsCore(
  ctx: MutationCtx,
  args: { id: Id<"orderProductionStages">; items: StageMaterialItemRef[] },
  userId: Id<"users"> | null
) {
  const stage = await ctx.db.get(args.id);
  if (!stage) throw new Error("Etap produkcji nie istnieje.");

  const items = dedupeMaterialRefs(args.items);

  // Walidacja: zamówienia z tego samego zlecenia + istniejące pozycje
  const matOrderCache = new Map<string, Doc<"orderMaterialOrders"> | null>();
  for (const ref of items) {
    const key = String(ref.materialOrderId);
    if (!matOrderCache.has(key)) {
      matOrderCache.set(key, await ctx.db.get(ref.materialOrderId));
    }
    const mo = matOrderCache.get(key);
    if (!mo) throw new Error("Wskazane zamówienie nie istnieje.");
    if (mo.orderId !== stage.orderId) {
      throw new Error("Zamówienie nie należy do tego zlecenia.");
    }
    if (!mo.items.some((it) => it.lp === ref.lp)) {
      throw new Error(`Nie znaleziono pozycji Lp. ${ref.lp} w zamówieniu ${mo.orderNumber}.`);
    }
  }

  // Zasada: 1 pozycja zamówienia → maksymalnie 1 etap
  const keys = new Set(items.map(materialRefKey));
  await detachMaterialItemsFromStages(
    ctx,
    stage.orderId,
    (r) => keys.has(materialRefKey(r)),
    stage._id
  );

  const before = new Set((stage.materialOrderItems ?? []).map(materialRefKey));
  const changed =
    before.size !== keys.size || Array.from(keys).some((k) => !before.has(k));

  await ctx.db.patch(stage._id, { materialOrderItems: items });

  if (changed && userId) {
    await logStageActivity(
      ctx,
      stage.orderId,
      userId,
      "production_stage_material_items_updated",
      "Zaktualizowano pozycje zamówień etapu",
      `Etap „${stage.name}”: ${items.length} poz. z zamówień.`
    );
  }
}

export async function unlinkMaterialOrderItemCore(
  ctx: MutationCtx,
  args: {
    id: Id<"orderProductionStages">;
    materialOrderId: Id<"orderMaterialOrders">;
    lp: number;
  }
) {
  const stage = await ctx.db.get(args.id);
  if (!stage) throw new Error("Etap produkcji nie istnieje.");
  const current = stage.materialOrderItems ?? [];
  const filtered = current.filter(
    (r) => !(r.materialOrderId === args.materialOrderId && r.lp === args.lp)
  );
  if (filtered.length !== current.length) {
    await ctx.db.patch(stage._id, { materialOrderItems: filtered });
  }
}

const materialItemRefValidator = v.object({
  materialOrderId: v.id("orderMaterialOrders"),
  lp: v.number(),
});

export const setMaterialOrderItems = mutation({
  args: {
    id: v.id("orderProductionStages"),
    items: v.array(materialItemRefValidator),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return setStageMaterialOrderItemsCore(ctx, args, userId);
  },
});

export const unlinkMaterialOrderItem = mutation({
  args: {
    id: v.id("orderProductionStages"),
    materialOrderId: v.id("orderMaterialOrders"),
    lp: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Niezalogowany użytkownik.");
    return unlinkMaterialOrderItemCore(ctx, args);
  },
});

export async function listMaterialItemsByOrderCore(
  ctx: QueryCtx,
  orderId: Id<"orders">
) {
  const stages = await ctx.db
    .query("orderProductionStages")
    .withIndex("by_order", (q) => q.eq("orderId", orderId))
    .collect();
  const matOrders = await ctx.db
    .query("orderMaterialOrders")
    .withIndex("by_order", (q) => q.eq("orderId", orderId))
    .collect();
  const moById = new Map(matOrders.map((mo) => [String(mo._id), mo]));

  return stages.map((stage) => {
    const items = (stage.materialOrderItems ?? []).flatMap((ref) => {
      const mo = moById.get(String(ref.materialOrderId));
      if (!mo) return [];
      const it = mo.items.find((x) => x.lp === ref.lp);
      if (!it) return [];
      const qty = it.quantity > 0 ? it.quantity : 1;
      const pickedUp = mo.pickedUp || it.pickedUp;
      const pickedQty = pickedUp
        ? qty
        : Math.min(qty, Math.max(0, it.pickedUpQuantity ?? 0));
      return [
        {
          materialOrderId: mo._id,
          lp: it.lp,
          orderNumber: mo.orderNumber,
          supplierName: mo.supplierName,
          materialName: mo.materialName,
          thicknessLabel: mo.thicknessLabel,
          description: it.description,
          glassPosition: it.glassPosition,
          widthMm: it.widthMm,
          heightMm: it.heightMm,
          quantity: it.quantity,
          unit: it.unit,
          priceTotal: it.priceTotal,
          pickedQuantity: pickedQty,
          pickupStatus: (pickedQty >= qty
            ? "odebrane"
            : pickedQty > 0
              ? "czesciowo"
              : "oczekuje") as "odebrane" | "czesciowo" | "oczekuje",
        },
      ];
    });
    return { stageId: stage._id, items };
  });
}

export const listMaterialItemsByOrder = query({
  args: { orderId: v.id("orders") },
  handler: async (ctx, { orderId }) => listMaterialItemsByOrderCore(ctx, orderId),
});
