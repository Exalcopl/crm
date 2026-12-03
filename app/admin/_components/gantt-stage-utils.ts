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
