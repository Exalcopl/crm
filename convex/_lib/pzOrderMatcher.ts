import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

export type MatchConfidence =
  | "EXACT"
  | "DIMENSION_EXACT"
  | "DIMENSION_TOLERANCE"
  | "AI_HIGH"
  | "AI_SUGGESTION"
  | "MANUAL"
  | "UNMATCHED";

export interface CsvLineForMatch {
  rowIndex: number;
  productionJob?: string;
  recipientOrderNumber?: string;
  supplierOrderNumber?: string;
  positionNo?: string;
  widthMm?: number;
  heightMm?: number;
  quantityPieces: number;
  ssccCode?: string;
  description?: string;
}

export interface CsvLineMatchResult {
  rowIndex: number;
  confidence: MatchConfidence;
  matchedOrderId?: Id<"orders">;
  matchedOrderNumber?: string;
  matchedClientName?: string;
  matchedMaterialOrderId?: Id<"orderMaterialOrders">;
  matchedMaterialOrderNumber?: string;
  matchedMaterialName?: string;
  matchedSupplierName?: string;
  matchedItemLp?: number;
  matchedItemDimensions?: string;
  itemOrderedQty?: number;
  itemAlreadyPickedUpQty?: number;
  itemAfterPzQty?: number;
  duplicateSscc: boolean;
  alreadyFullyPickedUp: boolean;
  warning?: string;
  reason?: string;
}

/**
 * Normalizuje surowy ciąg referencyjny (np. "ST-260806724-produkcja:1:2")
 * i wyciąga listę kandydatów (od najbardziej szczegółowego do bazowego prefiksu).
 */
export function extractOrderRefCandidates(raw?: string | null): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const set = new Set<string>();
  const upper = trimmed.toUpperCase();
  set.add(upper);

  // Prefix przed dwukropkiem: "ST-260806724-produkcja:1:2" -> "ST-260806724-PRODUKCJA"
  const beforeColon = upper.split(":")[0]?.trim();
  if (beforeColon) set.add(beforeColon);

  // Prefix przed białym znakiem
  const firstToken = (beforeColon || upper).split(/\s+/)[0]?.trim();
  if (firstToken) set.add(firstToken);

  // Usuń znane sufiksy produkcyjne typu "-PRODUKCJA", "-MONTAZ", "-ETAP1", "_PRODUKCJA"
  const withoutSuffix = (firstToken || upper).replace(
    /[-_](PRODUKCJA|MONTAZ|MONTAŻ|ETAP\d*|SZKLO|SZKŁO|ZAM\d*).*$/i,
    "",
  );
  if (withoutSuffix && withoutSuffix.length >= 3) {
    set.add(withoutSuffix);
  }

  // Wzorce numerów zleceń/wycen (np. ST-260806724, ZL/2026/0001, ZL-2026-0001, WYC-2026-001)
  const regexMatches = upper.match(
    /\b(?:ST[-/]\d+|ZL[-/]\d{2,4}[-/]\d+|WYC[-/]\d{2,4}[-/]\d+)\b/g,
  );
  if (regexMatches) {
    for (const m of regexMatches) set.add(m);
  }

  return Array.from(set);
}

function parsePositionLp(raw?: string): number | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  if (!cleaned) return null;
  // Obsługa np. "2", "02", "2/1" -> 2
  const m = cleaned.match(/^0*(\d+)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function dimsEqual(
  w1: number | undefined,
  h1: number | undefined,
  w2: number | undefined,
  h2: number | undefined,
  toleranceMm: number,
  allowSwap: boolean,
): boolean {
  if (w1 === undefined || h1 === undefined || w2 === undefined || h2 === undefined) {
    return false;
  }
  const direct = Math.abs(w1 - w2) <= toleranceMm && Math.abs(h1 - h2) <= toleranceMm;
  if (direct) return true;
  if (allowSwap) {
    return Math.abs(w1 - h2) <= toleranceMm && Math.abs(h1 - w2) <= toleranceMm;
  }
  return false;
}

function getEffectivePickedUpQty(item: Doc<"orderMaterialOrders">["items"][number]): number {
  if (item.pickedUpQuantity !== undefined) return item.pickedUpQuantity;
  return item.pickedUp ? item.quantity : 0;
}

/**
 * Wielostopniowy algorytm dopasowania wierszy CSV do zleceń i pozycji w `orderMaterialOrders`.
 */
export async function matchCsvLinesCore(
  ctx: QueryCtx | MutationCtx,
  lines: CsvLineForMatch[],
  supplierHint?: string,
): Promise<{
  matches: CsvLineMatchResult[];
  summary: {
    total: number;
    exact: number;
    dimensionExact: number;
    dimensionTolerance: number;
    unmatched: number;
    duplicateSscc: number;
    alreadyFullyPickedUp: number;
    matchedOrdersCount: number;
  };
}> {
  const [orders, allMaterialOrders] = await Promise.all([
    ctx.db.query("orders").collect(),
    ctx.db.query("orderMaterialOrders").collect(),
  ]);

  const orderById = new Map<Id<"orders">, Doc<"orders">>(orders.map((o) => [o._id, o]));
  const materialOrdersByOrderId = new Map<Id<"orders">, Doc<"orderMaterialOrders">[]>();
  const existingReceiptSsccs = new Set<string>();

  for (const mo of allMaterialOrders) {
    const arr = materialOrdersByOrderId.get(mo.orderId);
    if (arr) arr.push(mo);
    else materialOrdersByOrderId.set(mo.orderId, [mo]);

    for (const item of mo.items) {
      for (const r of item.pzReceipts ?? []) {
        for (const code of r.ssccCodes ?? []) {
          const norm = code.trim();
          if (norm) existingReceiptSsccs.add(norm);
        }
      }
    }
  }

  // Indeks referencji numeru zlecenia -> Set<Id<"orders">>
  const refToOrderIds = new Map<string, Set<Id<"orders">>>();
  const addRef = (ref: string, orderId: Id<"orders">) => {
    const existing = refToOrderIds.get(ref);
    if (existing) existing.add(orderId);
    else refToOrderIds.set(ref, new Set([orderId]));
  };

  for (const o of orders) {
    for (const cand of extractOrderRefCandidates(o.orderNumber)) {
      addRef(cand, o._id);
    }
    if (o.customLabel) {
      for (const cand of extractOrderRefCandidates(o.customLabel)) {
        addRef(cand, o._id);
      }
    }
  }

  for (const mo of allMaterialOrders) {
    for (const item of mo.items) {
      if (item.glassPosition) {
        for (const cand of extractOrderRefCandidates(item.glassPosition)) {
          addRef(cand, mo.orderId);
        }
      }
    }
  }

  // Sprawdź istniejące SSCC w wms_lots dla kodów z tego CSV
  const uniqueCsvSsccs = Array.from(
    new Set(lines.map((l) => l.ssccCode?.trim()).filter(Boolean) as string[]),
  );
  const existingLotSsccs = new Set<string>();
  for (const code of uniqueCsvSsccs) {
    const lot = await ctx.db
      .query("wms_lots")
      .withIndex("by_sscc", (q) => q.eq("ssccCode", code))
      .first();
    if (lot) existingLotSsccs.add(code);
  }

  const normalizedSupplierHint = supplierHint?.trim().toLowerCase() || "";
  const seenSsccInFile = new Set<string>();
  // Wirtualne zużycie sztuk w ramach tego pliku CSV: key = `${matOrderId}:${lp}`
  const virtualAddedQty = new Map<string, number>();

  const matches: CsvLineMatchResult[] = [];
  const matchedOrderIdsSet = new Set<Id<"orders">>();
  let exactCount = 0;
  let dimExactCount = 0;
  let dimTolCount = 0;
  let unmatchedCount = 0;
  let dupSsccCount = 0;
  let alreadyFullCount = 0;

  for (const line of lines) {
    const qty = line.quantityPieces > 0 ? Math.round(line.quantityPieces) : 1;
    const sscc = line.ssccCode?.trim() || "";
    const isDuplicateSscc = Boolean(
      sscc &&
        (existingReceiptSsccs.has(sscc) ||
          existingLotSsccs.has(sscc) ||
          seenSsccInFile.has(sscc)),
    );
    if (sscc) seenSsccInFile.add(sscc);
    if (isDuplicateSscc) dupSsccCount++;

    // 1. Znajdź kandydujące zlecenia (Zlecenie -> fallback Nr zam. wg odb.)
    const candidateOrderIds = new Set<Id<"orders">>();
    const rawRefs = [line.productionJob, line.recipientOrderNumber].filter(
      (v): v is string => Boolean(v && v.trim()),
    );
    for (const rawRef of rawRefs) {
      for (const key of extractOrderRefCandidates(rawRef)) {
        const found = refToOrderIds.get(key);
        if (found) {
          for (const oid of found) candidateOrderIds.add(oid);
        }
      }
      if (candidateOrderIds.size > 0) break;
    }

    if (candidateOrderIds.size === 0) {
      unmatchedCount++;
      matches.push({
        rowIndex: line.rowIndex,
        confidence: "UNMATCHED",
        duplicateSscc: isDuplicateSscc,
        alreadyFullyPickedUp: false,
        warning: isDuplicateSscc
          ? `Duplikat KOD SZYBY (${sscc})`
          : undefined,
        reason:
          rawRefs.length > 0
            ? `Nie znaleziono zlecenia dla numeru „${rawRefs[0]}”`
            : "Brak numeru zlecenia w wierszu CSV",
      });
      continue;
    }

    // Zbierz wszystkie kandydujące pozycje z orderMaterialOrders dla dopasowanych zleceń
    const posLp = parsePositionLp(line.positionNo);

    type CandidateItem = {
      order: Doc<"orders">;
      matOrder: Doc<"orderMaterialOrders">;
      item: Doc<"orderMaterialOrders">["items"][number];
      level: "EXACT" | "DIMENSION_EXACT" | "DIMENSION_TOLERANCE";
      score: number;
    };

    const candidates: CandidateItem[] = [];

    for (const oid of candidateOrderIds) {
      const order = orderById.get(oid);
      if (!order) continue;
      const matOrders = materialOrdersByOrderId.get(oid) ?? [];

      for (const mo of matOrders) {
        const supplierMatches = Boolean(
          normalizedSupplierHint &&
            (mo.supplierName.toLowerCase().includes(normalizedSupplierHint) ||
              normalizedSupplierHint.includes(mo.supplierName.toLowerCase())),
        );

        for (const item of mo.items) {
          const itemKey = `${mo._id}:${item.lp}`;
          const alreadyPicked = getEffectivePickedUpQty(item);
          const plannedQty = alreadyPicked + (virtualAddedQty.get(itemKey) ?? 0);
          const hasRemaining = plannedQty < item.quantity;

          const exactDirect = dimsEqual(
            line.widthMm,
            line.heightMm,
            item.widthMm,
            item.heightMm,
            0,
            false,
          );
          const exactSwapped =
            !exactDirect &&
            dimsEqual(line.widthMm, line.heightMm, item.widthMm, item.heightMm, 0, true);
          const tolMatch =
            !exactDirect &&
            !exactSwapped &&
            dimsEqual(line.widthMm, line.heightMm, item.widthMm, item.heightMm, 1, true);

          const lpMatches = posLp !== null && item.lp === posLp;

          let level: CandidateItem["level"] | null = null;
          let baseScore = 0;

          if (lpMatches && exactDirect) {
            level = "EXACT";
            baseScore = 1000;
          } else if (exactDirect || exactSwapped) {
            level = "DIMENSION_EXACT";
            baseScore = exactDirect ? 700 : 650;
            if (lpMatches) baseScore += 50;
          } else if (tolMatch) {
            level = "DIMENSION_TOLERANCE";
            baseScore = 400;
            if (lpMatches) baseScore += 50;
          }

          if (level) {
            let score = baseScore;
            if (hasRemaining) score += 100;
            if (supplierMatches) score += 40;
            // Jeśli glassPosition zawiera ten sam numer zlecenia co CSV, drobny bonus
            if (
              line.productionJob &&
              item.glassPosition &&
              item.glassPosition
                .toUpperCase()
                .includes(line.productionJob.trim().toUpperCase())
            ) {
              score += 20;
            }
            candidates.push({ order, matOrder: mo, item, level, score });
          }
        }
      }
    }

    if (candidates.length === 0) {
      const firstOrderId = Array.from(candidateOrderIds)[0]!;
      const firstOrder = orderById.get(firstOrderId);
      unmatchedCount++;
      matches.push({
        rowIndex: line.rowIndex,
        confidence: "UNMATCHED",
        matchedOrderId: firstOrder?._id,
        matchedOrderNumber: firstOrder?.orderNumber,
        matchedClientName: firstOrder?.clientName,
        duplicateSscc: isDuplicateSscc,
        alreadyFullyPickedUp: false,
        warning: isDuplicateSscc ? `Duplikat KOD SZYBY (${sscc})` : undefined,
        reason: `Znaleziono zlecenie ${firstOrder?.orderNumber ?? ""}, ale brak pasującej pozycji (${line.widthMm ?? "?"}×${line.heightMm ?? "?"} mm, poz. ${line.positionNo ?? "?"})`,
      });
      continue;
    }

    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0]!;
    const itemKey = `${best.matOrder._id}:${best.item.lp}`;
    const alreadyPicked = getEffectivePickedUpQty(best.item);
    const prevVirtual = virtualAddedQty.get(itemKey) ?? 0;
    const afterQty = isDuplicateSscc ? alreadyPicked + prevVirtual : alreadyPicked + prevVirtual + qty;
    if (!isDuplicateSscc) {
      virtualAddedQty.set(itemKey, prevVirtual + qty);
    }

    const isAlreadyFull = alreadyPicked >= best.item.quantity;
    if (isAlreadyFull) alreadyFullCount++;
    matchedOrderIdsSet.add(best.order._id);

    if (best.level === "EXACT") exactCount++;
    else if (best.level === "DIMENSION_EXACT") dimExactCount++;
    else dimTolCount++;

    const warnings: string[] = [];
    if (isDuplicateSscc) {
      warnings.push(`Duplikat KOD SZYBY (${sscc}) — nie zostanie zaliczony podwójnie`);
    }
    if (isAlreadyFull) {
      warnings.push(`Pozycja jest już w pełni odebrana (${alreadyPicked}/${best.item.quantity} szt.)`);
    } else if (afterQty > best.item.quantity) {
      warnings.push(`Nadwyżka odbioru (${afterQty}/${best.item.quantity} szt.)`);
    }

    matches.push({
      rowIndex: line.rowIndex,
      confidence: best.level,
      matchedOrderId: best.order._id,
      matchedOrderNumber: best.order.orderNumber,
      matchedClientName: best.order.clientName,
      matchedMaterialOrderId: best.matOrder._id,
      matchedMaterialOrderNumber: best.matOrder.orderNumber,
      matchedMaterialName: best.matOrder.materialName,
      matchedSupplierName: best.matOrder.supplierName,
      matchedItemLp: best.item.lp,
      matchedItemDimensions:
        best.item.widthMm && best.item.heightMm
          ? `${best.item.widthMm} × ${best.item.heightMm} mm`
          : best.item.description || `Poz. ${best.item.lp}`,
      itemOrderedQty: best.item.quantity,
      itemAlreadyPickedUpQty: alreadyPicked,
      itemAfterPzQty: afterQty,
      duplicateSscc: isDuplicateSscc,
      alreadyFullyPickedUp: isAlreadyFull,
      warning: warnings.length > 0 ? warnings.join(" · ") : undefined,
    });
  }

  return {
    matches,
    summary: {
      total: lines.length,
      exact: exactCount,
      dimensionExact: dimExactCount,
      dimensionTolerance: dimTolCount,
      unmatched: unmatchedCount,
      duplicateSscc: dupSsccCount,
      alreadyFullyPickedUp: alreadyFullCount,
      matchedOrdersCount: matchedOrderIdsSet.size,
    },
  };
}

/**
 * Wywoływane przy zatwierdzaniu dokumentu PZ (`approveDocument`).
 * Aktualizuje liczniki odebranych sztuk (`pickedUpQuantity`), wpisy `pzReceipts`,
 * status `pickedUp` na pozycjach i nagłówku `orderMaterialOrders` oraz zapisuje `orderActivity`.
 */
export async function applyPzReceiptsToMaterialOrders(
  ctx: MutationCtx,
  documentId: Id<"wms_documents">,
  documentNumber: string,
  userId: Id<"users">,
): Promise<{
  updatedMaterialOrders: number;
  updatedItems: number;
  completedMaterialOrders: number;
  skippedDuplicateSsccs: number;
}> {
  const lines = await ctx.db
    .query("wms_document_lines")
    .withIndex("by_document", (q) => q.eq("documentId", documentId))
    .collect();

  // Grupuj po matchedMaterialOrderId -> matchedItemLp
  const grouped = new Map<
    Id<"orderMaterialOrders">,
    Map<number, { quantity: number; ssccCodes: string[] }>
  >();

  for (const line of lines) {
    if (!line.matchedMaterialOrderId || line.matchedItemLp === undefined) continue;
    let byLp = grouped.get(line.matchedMaterialOrderId);
    if (!byLp) {
      byLp = new Map();
      grouped.set(line.matchedMaterialOrderId, byLp);
    }
    const entry = byLp.get(line.matchedItemLp) ?? { quantity: 0, ssccCodes: [] };
    const qty = line.quantityPieces > 0 ? Math.round(line.quantityPieces) : 1;
    entry.quantity += qty;
    if (line.ssccCode?.trim()) {
      entry.ssccCodes.push(line.ssccCode.trim());
    }
    byLp.set(line.matchedItemLp, entry);
  }

  if (grouped.size === 0) {
    return {
      updatedMaterialOrders: 0,
      updatedItems: 0,
      completedMaterialOrders: 0,
      skippedDuplicateSsccs: 0,
    };
  }

  const user = await ctx.db.get(userId);
  const authorName = user?.name || user?.email || "System";
  const now = Date.now();

  let updatedMaterialOrders = 0;
  let updatedItems = 0;
  let completedMaterialOrders = 0;
  let skippedDuplicateSsccs = 0;

  for (const [matOrderId, byLp] of grouped.entries()) {
    const matOrder = await ctx.db.get(matOrderId);
    if (!matOrder) continue;

    let orderChanged = false;
    let totalPiecesAddedForOrder = 0;
    const prevOrderPickedUp = matOrder.pickedUp;

    const updatedItemsArr = matOrder.items.map((item) => {
      const incoming = byLp.get(item.lp);
      if (!incoming) return item;

      const existingReceipts = item.pzReceipts ?? [];
      // Idempotentność: nie naliczaj dwukrotnie tego samego dokumentu PZ
      if (existingReceipts.some((r) => r.documentId === documentId)) {
        return item;
      }

      // Ochrona przed podwójnym zaliczeniem tego samego KOD SZYBY (SSCC)
      const knownSsccs = new Set<string>();
      for (const r of existingReceipts) {
        for (const c of r.ssccCodes ?? []) knownSsccs.add(c);
      }

      let effectiveQty = incoming.quantity;
      const acceptedSsccs: string[] = [];
      if (incoming.ssccCodes.length > 0) {
        const seenLocal = new Set<string>();
        let skipped = 0;
        for (const code of incoming.ssccCodes) {
          if (knownSsccs.has(code) || seenLocal.has(code)) {
            skipped++;
          } else {
            seenLocal.add(code);
            acceptedSsccs.push(code);
          }
        }
        skippedDuplicateSsccs += skipped;
        effectiveQty = Math.max(0, incoming.quantity - skipped);
      }

      if (effectiveQty <= 0) {
        return item;
      }

      const prevPickedQty = getEffectivePickedUpQty(item);
      const nextPickedQty = prevPickedQty + effectiveQty;
      const isNowPickedUp = nextPickedQty >= item.quantity;

      orderChanged = true;
      updatedItems++;
      totalPiecesAddedForOrder += effectiveQty;

      return {
        ...item,
        pickedUpQuantity: nextPickedQty,
        pickedUp: isNowPickedUp,
        pickedUpAt: isNowPickedUp ? (item.pickedUpAt ?? now) : item.pickedUpAt,
        pzReceipts: [
          ...existingReceipts,
          {
            documentId,
            documentNumber,
            quantity: effectiveQty,
            ...(acceptedSsccs.length > 0 ? { ssccCodes: acceptedSsccs } : {}),
            receivedAt: now,
          },
        ],
      };
    });

    if (!orderChanged) continue;

    const allItemsPicked =
      updatedItemsArr.length > 0 && updatedItemsArr.every((it) => it.pickedUp);

    await ctx.db.patch(matOrderId, {
      items: updatedItemsArr,
      pickedUp: allItemsPicked,
      pickedUpAt: allItemsPicked ? (matOrder.pickedUpAt ?? now) : undefined,
      updatedAt: now,
    });
    updatedMaterialOrders++;

    if (allItemsPicked && !prevOrderPickedUp) {
      completedMaterialOrders++;
      await ctx.db.insert("orderActivity", {
        orderId: matOrder.orderId,
        type: "material_order_received",
        title: `Odebrano zamówienie (${documentNumber})`,
        detail: `${matOrder.materialName} · ${matOrder.supplierName} (${matOrder.orderNumber}) — wszystkie pozycje odebrane przez PZ`,
        authorId: userId,
        authorName,
        createdAt: now,
      });
    } else {
      await ctx.db.insert("orderActivity", {
        orderId: matOrder.orderId,
        type: "material_order_partial_received",
        title: `Przyjęto dostawę (${documentNumber})`,
        detail: `${matOrder.materialName} · ${matOrder.supplierName}: +${totalPiecesAddedForOrder} szt. z dokumentu ${documentNumber}`,
        authorId: userId,
        authorName,
        createdAt: now,
      });
    }
  }

  return {
    updatedMaterialOrders,
    updatedItems,
    completedMaterialOrders,
    skippedDuplicateSsccs,
  };
}

/**
 * Wywoływane przy usuwaniu zatwierdzonego dokumentu PZ (`deleteDocumentCore`).
 * Cofa odbiory powiązane z tym PZ i przelicza status `pickedUp` pozycji oraz zamówienia.
 */
export async function revertPzReceiptsFromMaterialOrders(
  ctx: MutationCtx,
  documentId: Id<"wms_documents">,
  documentNumber: string,
  userId?: Id<"users"> | null,
): Promise<{ revertedMaterialOrders: number; revertedItems: number }> {
  const lines = await ctx.db
    .query("wms_document_lines")
    .withIndex("by_document", (q) => q.eq("documentId", documentId))
    .collect();

  const matOrderIds = Array.from(
    new Set(
      lines
        .map((l) => l.matchedMaterialOrderId)
        .filter((id): id is Id<"orderMaterialOrders"> => id !== undefined),
    ),
  );

  if (matOrderIds.length === 0) {
    return { revertedMaterialOrders: 0, revertedItems: 0 };
  }

  const user = userId ? await ctx.db.get(userId) : null;
  const authorName = user?.name || user?.email || "System";
  const now = Date.now();

  let revertedMaterialOrders = 0;
  let revertedItems = 0;

  for (const matOrderId of matOrderIds) {
    const matOrder = await ctx.db.get(matOrderId);
    if (!matOrder) continue;

    let orderChanged = false;
    const updatedItemsArr = matOrder.items.map((item) => {
      const existingReceipts = item.pzReceipts ?? [];
      const toRemove = existingReceipts.filter((r) => r.documentId === documentId);
      if (toRemove.length === 0) return item;

      const removedQty = toRemove.reduce((acc, r) => acc + r.quantity, 0);
      const remainingReceipts = existingReceipts.filter((r) => r.documentId !== documentId);
      const prevPickedQty = getEffectivePickedUpQty(item);
      const nextPickedQty = Math.max(0, prevPickedQty - removedQty);
      const isStillPickedUp = nextPickedQty >= item.quantity;

      orderChanged = true;
      revertedItems++;

      return {
        ...item,
        pickedUpQuantity: nextPickedQty,
        pickedUp: isStillPickedUp,
        pickedUpAt: isStillPickedUp ? item.pickedUpAt : undefined,
        pzReceipts: remainingReceipts,
      };
    });

    if (!orderChanged) continue;

    const allItemsPicked =
      updatedItemsArr.length > 0 && updatedItemsArr.every((it) => it.pickedUp);

    await ctx.db.patch(matOrderId, {
      items: updatedItemsArr,
      pickedUp: allItemsPicked,
      pickedUpAt: allItemsPicked ? matOrder.pickedUpAt : undefined,
      updatedAt: now,
    });
    revertedMaterialOrders++;

    await ctx.db.insert("orderActivity", {
      orderId: matOrder.orderId,
      type: "material_order_receipt_reverted",
      title: `Cofnięto odbiór (usunięto ${documentNumber})`,
      detail: `${matOrder.materialName} · ${matOrder.supplierName} — cofnięto powiązane pozycje po usunięciu dokumentu PZ`,
      authorId: userId ?? null,
      authorName,
      createdAt: now,
    });
  }

  return { revertedMaterialOrders, revertedItems };
}

export interface AiCandidateItem {
  lp: number;
  description?: string;
  materialSku?: string;
  glassPosition?: string;
  widthMm?: number;
  heightMm?: number;
  quantity: number;
  alreadyPickedUpQty: number;
  remainingQty: number;
}

export interface AiCandidateMaterialOrder {
  materialOrderId: Id<"orderMaterialOrders">;
  orderId: Id<"orders">;
  orderNumber: string;
  customLabel?: string;
  clientName: string;
  supplierName: string;
  materialName: string;
  materialOrderNumber: string;
  orderStatus?: string;
  pickedUp: boolean;
  items: AiCandidateItem[];
}

export interface RawAiLineMatchDecision {
  rowIndex: number;
  matchedMaterialOrderId: string | null;
  matchedItemLp: number | null;
  confidence?: "high" | "medium" | "low";
  reason?: string;
}

function tokenizeSearchText(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
}

/**
 * Zbiera i rankinguje nieodebrane zamówienia materiałowe jako kontekst kandydatów dla AI.
 */
export async function buildAiMatchCandidatesContext(
  ctx: QueryCtx | MutationCtx,
  params: {
    lines: CsvLineForMatch[];
    supplierHint?: string;
    maxOrders?: number;
  },
): Promise<{
  candidates: AiCandidateMaterialOrder[];
  existingSsccSet: string[];
}> {
  const [orders, allMaterialOrders] = await Promise.all([
    ctx.db.query("orders").collect(),
    ctx.db.query("orderMaterialOrders").collect(),
  ]);

  const orderById = new Map<Id<"orders">, Doc<"orders">>(orders.map((o) => [o._id, o]));
  const normalizedSupplierHint = params.supplierHint?.trim().toLowerCase() || "";

  const csvTokens = new Set<string>();
  const csvDims = new Set<string>();
  const csvSsccs = new Set<string>();
  for (const l of params.lines) {
    for (const field of [l.productionJob, l.recipientOrderNumber, l.supplierOrderNumber, l.description]) {
      for (const tok of tokenizeSearchText(field)) csvTokens.add(tok);
    }
    if (l.widthMm !== undefined && l.heightMm !== undefined) {
      csvDims.add(`${Math.round(l.widthMm)}x${Math.round(l.heightMm)}`);
      csvDims.add(`${Math.round(l.heightMm)}x${Math.round(l.widthMm)}`);
    }
    if (l.ssccCode?.trim()) csvSsccs.add(l.ssccCode.trim());
  }

  const existingReceiptSsccs = new Set<string>();
  const scored: Array<{ score: number; createdAt: number; candidate: AiCandidateMaterialOrder }> = [];

  for (const mo of allMaterialOrders) {
    for (const item of mo.items) {
      for (const r of item.pzReceipts ?? []) {
        for (const c of r.ssccCodes ?? []) {
          const norm = c.trim();
          if (norm) existingReceiptSsccs.add(norm);
        }
      }
    }

    const order = orderById.get(mo.orderId);
    if (!order || order.archived) continue;
    if (mo.items.length === 0) continue;

    const candidateItems: AiCandidateItem[] = mo.items.map((it) => {
      const picked = getEffectivePickedUpQty(it);
      return {
        lp: it.lp,
        ...(it.description ? { description: it.description } : {}),
        ...(it.materialSku ? { materialSku: it.materialSku } : {}),
        ...(it.glassPosition ? { glassPosition: it.glassPosition } : {}),
        ...(it.widthMm !== undefined ? { widthMm: it.widthMm } : {}),
        ...(it.heightMm !== undefined ? { heightMm: it.heightMm } : {}),
        quantity: it.quantity,
        alreadyPickedUpQty: picked,
        remainingQty: Math.max(0, it.quantity - picked),
      };
    });

    const hasRemainingAny = candidateItems.some((it) => it.remainingQty > 0);
    let score = hasRemainingAny ? 100 : 0;
    if (mo.orderStatus === "zamowione" || mo.orderStatus === "potwierdzone") score += 40;
    if (
      normalizedSupplierHint &&
      (mo.supplierName.toLowerCase().includes(normalizedSupplierHint) ||
        normalizedSupplierHint.includes(mo.supplierName.toLowerCase()))
    ) {
      score += 80;
    }

    const orderTokens = new Set([
      ...tokenizeSearchText(order.orderNumber),
      ...tokenizeSearchText(order.customLabel),
      ...tokenizeSearchText(order.clientName),
      ...tokenizeSearchText(mo.materialName),
      ...tokenizeSearchText(mo.supplierName),
    ]);
    for (const it of candidateItems) {
      for (const tok of [
        ...tokenizeSearchText(it.description),
        ...tokenizeSearchText(it.materialSku),
        ...tokenizeSearchText(it.glassPosition),
      ]) {
        orderTokens.add(tok);
      }
      if (it.widthMm !== undefined && it.heightMm !== undefined) {
        if (csvDims.has(`${Math.round(it.widthMm)}x${Math.round(it.heightMm)}`)) {
          score += 35;
        }
      }
    }
    for (const tok of orderTokens) {
      if (csvTokens.has(tok)) score += 25;
    }

    scored.push({
      score,
      createdAt: order.createdAt,
      candidate: {
        materialOrderId: mo._id,
        orderId: order._id,
        orderNumber: order.orderNumber,
        ...(order.customLabel ? { customLabel: order.customLabel } : {}),
        clientName: order.clientName,
        supplierName: mo.supplierName,
        materialName: mo.materialName,
        materialOrderNumber: mo.orderNumber,
        ...(mo.orderStatus ? { orderStatus: mo.orderStatus } : {}),
        pickedUp: mo.pickedUp,
        items: candidateItems.slice(0, 60),
      },
    });
  }

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : b.createdAt - a.createdAt));
  const limit = params.maxOrders ?? 40;
  const candidates = scored.slice(0, limit).map((s) => s.candidate);

  const existingLotSsccs = new Set<string>();
  for (const code of csvSsccs) {
    const lot = await ctx.db
      .query("wms_lots")
      .withIndex("by_sscc", (q) => q.eq("ssccCode", code))
      .first();
    if (lot) existingLotSsccs.add(code);
  }

  return {
    candidates,
    existingSsccSet: Array.from(new Set([...existingReceiptSsccs, ...existingLotSsccs])),
  };
}

/**
 * Waliduje decyzje zwrócone przez AI względem rzeczywistych kandydatów z bazy (zero halucynowanych ID).
 */
export function validateAndBuildAiMatchResult(
  lines: CsvLineForMatch[],
  candidates: AiCandidateMaterialOrder[],
  decisions: RawAiLineMatchDecision[],
  existingSsccSet: string[],
): CsvLineMatchResult[] {
  const byMatOrderId = new Map<string, AiCandidateMaterialOrder>(
    candidates.map((c) => [String(c.materialOrderId), c]),
  );
  const decisionByRow = new Map<number, RawAiLineMatchDecision>(
    decisions.map((d) => [d.rowIndex, d]),
  );
  const knownSsccs = new Set(existingSsccSet);
  const seenSsccInFile = new Set<string>();
  const virtualAddedQty = new Map<string, number>();

  return lines.map((line) => {
    const qty = line.quantityPieces > 0 ? Math.round(line.quantityPieces) : 1;
    const sscc = line.ssccCode?.trim() || "";
    const isDuplicateSscc = Boolean(sscc && (knownSsccs.has(sscc) || seenSsccInFile.has(sscc)));
    if (sscc) seenSsccInFile.add(sscc);

    const dec = decisionByRow.get(line.rowIndex);
    if (!dec || !dec.matchedMaterialOrderId || dec.matchedItemLp === null || dec.matchedItemLp === undefined) {
      return {
        rowIndex: line.rowIndex,
        confidence: "UNMATCHED" as MatchConfidence,
        duplicateSscc: isDuplicateSscc,
        alreadyFullyPickedUp: false,
        warning: isDuplicateSscc ? `Duplikat KOD SZYBY (${sscc})` : undefined,
        reason: dec?.reason?.trim() || "AI nie znalazło jednoznacznego dopasowania.",
      };
    }

    const cand = byMatOrderId.get(dec.matchedMaterialOrderId);
    const item = cand?.items.find((it) => it.lp === dec.matchedItemLp);
    if (!cand || !item) {
      return {
        rowIndex: line.rowIndex,
        confidence: "UNMATCHED" as MatchConfidence,
        duplicateSscc: isDuplicateSscc,
        alreadyFullyPickedUp: false,
        warning: isDuplicateSscc ? `Duplikat KOD SZYBY (${sscc})` : undefined,
        reason: "Odrzucono odpowiedź AI (nieistniejące ID zamówienia lub pozycji).",
      };
    }

    const itemKey = `${cand.materialOrderId}:${item.lp}`;
    const prevVirtual = virtualAddedQty.get(itemKey) ?? 0;
    const afterQty = isDuplicateSscc
      ? item.alreadyPickedUpQty + prevVirtual
      : item.alreadyPickedUpQty + prevVirtual + qty;
    if (!isDuplicateSscc) {
      virtualAddedQty.set(itemKey, prevVirtual + qty);
    }

    const isAlreadyFull = item.alreadyPickedUpQty >= item.quantity;
    const warnings: string[] = [];
    if (isDuplicateSscc) {
      warnings.push(`Duplikat KOD SZYBY (${sscc}) — nie zostanie zaliczony podwójnie`);
    }
    if (isAlreadyFull) {
      warnings.push(`Pozycja jest już w pełni odebrana (${item.alreadyPickedUpQty}/${item.quantity} szt.)`);
    } else if (afterQty > item.quantity) {
      warnings.push(`Nadwyżka odbioru (${afterQty}/${item.quantity} szt.)`);
    }

    const mappedConfidence: MatchConfidence =
      dec.confidence === "high" ? "AI_HIGH" : "AI_SUGGESTION";

    return {
      rowIndex: line.rowIndex,
      confidence: mappedConfidence,
      matchedOrderId: cand.orderId,
      matchedOrderNumber: cand.orderNumber,
      matchedClientName: cand.clientName,
      matchedMaterialOrderId: cand.materialOrderId,
      matchedMaterialOrderNumber: cand.materialOrderNumber,
      matchedMaterialName: cand.materialName,
      matchedSupplierName: cand.supplierName,
      matchedItemLp: item.lp,
      matchedItemDimensions:
        item.widthMm && item.heightMm
          ? `${item.widthMm} × ${item.heightMm} mm`
          : item.description || `Poz. ${item.lp}`,
      itemOrderedQty: item.quantity,
      itemAlreadyPickedUpQty: item.alreadyPickedUpQty,
      itemAfterPzQty: afterQty,
      duplicateSscc: isDuplicateSscc,
      alreadyFullyPickedUp: isAlreadyFull,
      ...(warnings.length > 0 ? { warning: warnings.join(" · ") } : {}),
      reason: dec.reason?.trim() || "Dopasowano przez AI na podstawie opisu i kontekstu zamówienia.",
    };
  });
}
