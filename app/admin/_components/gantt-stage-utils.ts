export type StageKind =
  | "kompletacja"
  | "production"
  | "readyForRelease"
  | "assembly"
  | "delivery";

export interface DateRange {
  start: string;
  end: string;
}

export type StageRangesMap = Partial<Record<StageKind, DateRange>>;

export interface UpdateDatesStageFields {
  kompletacjaStartDate?: string;
  kompletacjaEndDate?: string;
  productionStartDate?: string;
  productionEndDate?: string;
  readyForReleaseStartDate?: string;
  readyForReleaseEndDate?: string;
  assemblyStartDate?: string;
  assemblyEndDate?: string;
  deliveryDate?: string;
}

/** Format a local Date as YYYY-MM-DD without UTC timezone shift. */
export function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + days);
  return localDateStr(d);
}

export function getDaysDiff(startStr: string, endStr: string): number {
  const s = new Date(startStr + "T00:00:00");
  const e = new Date(endStr + "T00:00:00");
  return Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24));
}

/** Shift every stage range in `initialRanges` by `deltaDays`, keeping single-day stages collapsed. */
export function shiftStageRanges(
  initialRanges: StageRangesMap,
  deltaDays: number,
): StageRangesMap {
  const result: StageRangesMap = {};
  for (const [key, range] of Object.entries(initialRanges) as Array<[StageKind, DateRange | undefined]>) {
    if (!range) continue;
    if (key === "delivery") {
      const shifted = addDays(range.start, deltaDays);
      result[key] = { start: shifted, end: shifted };
    } else {
      result[key] = {
        start: addDays(range.start, deltaDays),
        end: addDays(range.end, deltaDays),
      };
    }
  }
  return result;
}

/** Build the minimal `api.orders.updateDates` payload for the provided shifted stage ranges. */
export function buildUpdateDatesPayload<TOrderId extends string>(
  orderId: TOrderId,
  shiftedRanges: StageRangesMap,
): { id: TOrderId } & UpdateDatesStageFields {
  const payload: { id: TOrderId } & UpdateDatesStageFields = { id: orderId };

  if (shiftedRanges.kompletacja) {
    payload.kompletacjaStartDate = shiftedRanges.kompletacja.start;
    payload.kompletacjaEndDate = shiftedRanges.kompletacja.end;
  }
  if (shiftedRanges.production) {
    payload.productionStartDate = shiftedRanges.production.start;
    payload.productionEndDate = shiftedRanges.production.end;
  }
  if (shiftedRanges.readyForRelease) {
    payload.readyForReleaseStartDate = shiftedRanges.readyForRelease.start;
    payload.readyForReleaseEndDate = shiftedRanges.readyForRelease.end;
  }
  if (shiftedRanges.assembly) {
    payload.assemblyStartDate = shiftedRanges.assembly.start;
    payload.assemblyEndDate = shiftedRanges.assembly.end;
  }
  if (shiftedRanges.delivery) {
    payload.deliveryDate = shiftedRanges.delivery.start;
  }

  return payload;
}

/** Toggle a single stage inside a selected stages list without duplicates. */
export function toggleStageSelectionList(
  currentSelected: StageKind[],
  targetStage: StageKind,
): StageKind[] {
  if (currentSelected.includes(targetStage)) {
    return currentSelected.filter((s) => s !== targetStage);
  }
  return [...currentSelected, targetStage];
}

/** Select the contiguous range between `anchorStage` and `targetStage` within `orderedStages`. */
export function computeShiftRangeSelection(
  orderedStages: StageKind[],
  anchorStage: StageKind | null,
  targetStage: StageKind,
  currentSelected: StageKind[],
): StageKind[] {
  if (!anchorStage) {
    return toggleStageSelectionList(currentSelected, targetStage);
  }
  const anchorIdx = orderedStages.indexOf(anchorStage);
  const targetIdx = orderedStages.indexOf(targetStage);
  if (anchorIdx === -1 || targetIdx === -1) {
    return toggleStageSelectionList(currentSelected, targetStage);
  }
  const from = Math.min(anchorIdx, targetIdx);
  const to = Math.max(anchorIdx, targetIdx);
  const rangeStages = orderedStages.slice(from, to + 1);
  const merged = new Set<StageKind>([...currentSelected, ...rangeStages]);
  return orderedStages.filter((s) => merged.has(s));
}

export interface RectBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function rectsIntersect(a: RectBox, b: RectBox): boolean {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

export function mergeStageSelection(
  orderedStages: StageKind[],
  baseStages: StageKind[],
  hitStages: StageKind[],
  additive: boolean,
): StageKind[] {
  const nextSet = new Set<StageKind>(additive ? [...baseStages, ...hitStages] : hitStages);
  return orderedStages.filter((s) => nextSet.has(s));
}

export function formatShiftDeltaPl(deltaDays: number): string {
  const abs = Math.abs(deltaDays);
  const unit = abs === 1 ? "dzień" : "dni";
  if (deltaDays > 0) return `+${deltaDays} ${unit}`;
  if (deltaDays < 0) return `${deltaDays} ${unit}`;
  return `0 dni`;
}

export interface StageDatedOrder {
  orderNumber: string;
  kompletacjaStartDate?: string;
  kompletacjaEndDate?: string;
  productionStartDate?: string;
  productionEndDate?: string;
  readyForReleaseStartDate?: string;
  readyForReleaseEndDate?: string;
  assemblyStartDate?: string;
  assemblyEndDate?: string;
  deliveryDate?: string;
}

function collectOrderStageRanges(order: StageDatedOrder): DateRange[] {
  const ranges: DateRange[] = [];
  const pushPair = (start?: string, end?: string) => {
    const s = start || end;
    const e = end || start;
    if (s && e) ranges.push({ start: s <= e ? s : e, end: s <= e ? e : s });
  };
  pushPair(order.kompletacjaStartDate, order.kompletacjaEndDate);
  pushPair(order.productionStartDate, order.productionEndDate);
  pushPair(order.readyForReleaseStartDate, order.readyForReleaseEndDate);
  if (order.deliveryDate) ranges.push({ start: order.deliveryDate, end: order.deliveryDate });
  pushPair(order.assemblyStartDate, order.assemblyEndDate);
  return ranges;
}

function getNearestStageSortKey(
  order: StageDatedOrder,
  todayStr: string,
): { bucket: number; effStart: string; end: string; start: string } {
  const ranges = collectOrderStageRanges(order);
  if (ranges.length === 0) {
    return { bucket: 2, effStart: "", end: "", start: "" };
  }

  const upcoming = ranges.filter((r) => r.end >= todayStr);
  if (upcoming.length > 0) {
    let best = upcoming[0];
    let bestEff = best.start > todayStr ? best.start : todayStr;
    for (let i = 1; i < upcoming.length; i++) {
      const r = upcoming[i];
      const eff = r.start > todayStr ? r.start : todayStr;
      if (
        eff < bestEff ||
        (eff === bestEff && (r.end < best.end || (r.end === best.end && r.start < best.start)))
      ) {
        best = r;
        bestEff = eff;
      }
    }
    return { bucket: 0, effStart: bestEff, end: best.end, start: best.start };
  }

  // Only past stages remain: pick the most recently ended stage
  let latest = ranges[0];
  for (let i = 1; i < ranges.length; i++) {
    const r = ranges[i];
    if (r.end > latest.end || (r.end === latest.end && r.start > latest.start)) {
      latest = r;
    }
  }
  return { bucket: 1, effStart: latest.start, end: latest.end, start: latest.start };
}

/** Sort orders by their nearest ongoing/upcoming visible stage, then most recently ended, then undated. */
export function sortOrdersByNearestStage<T extends StageDatedOrder>(
  orders: T[],
  todayStr: string,
): T[] {
  return [...orders].sort((a, b) => {
    const ka = getNearestStageSortKey(a, todayStr);
    const kb = getNearestStageSortKey(b, todayStr);
    if (ka.bucket !== kb.bucket) return ka.bucket - kb.bucket;

    if (ka.bucket === 0) {
      if (ka.effStart !== kb.effStart) return ka.effStart.localeCompare(kb.effStart);
      if (ka.end !== kb.end) return ka.end.localeCompare(kb.end);
      if (ka.start !== kb.start) return ka.start.localeCompare(kb.start);
    } else if (ka.bucket === 1) {
      if (ka.end !== kb.end) return kb.end.localeCompare(ka.end);
      if (ka.start !== kb.start) return kb.start.localeCompare(ka.start);
    }

    return a.orderNumber.localeCompare(b.orderNumber);
  });
}
