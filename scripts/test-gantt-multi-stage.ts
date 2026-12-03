import assert from "node:assert/strict";
import {
  addDays,
  getDaysDiff,
  shiftStageRanges,
  buildUpdateDatesPayload,
  toggleStageSelectionList,
  computeShiftRangeSelection,
  formatShiftDeltaPl,
  rectsIntersect,
  mergeStageSelection,
  sortOrdersByNearestStage,
  type StageKind,
  type StageRangesMap,
} from "../app/admin/_components/gantt-stage-utils";

// 1. Shift forward (+4 days) across multiple selected stages including single-day delivery
const initial: StageRangesMap = {
  kompletacja: { start: "2026-12-01", end: "2026-12-03" },
  production: { start: "2026-12-04", end: "2026-12-08" },
  delivery: { start: "2026-12-10", end: "2026-12-10" },
};

const shiftedForward = shiftStageRanges(initial, 4);
// Unselected stages must not appear
assert.equal(shiftedForward.readyForRelease, undefined);
assert.equal(shiftedForward.assembly, undefined);
assert.deepEqual(shiftedForward, {
  kompletacja: { start: "2026-12-05", end: "2026-12-07" },
  production: { start: "2026-12-08", end: "2026-12-12" },
  delivery: { start: "2026-12-14", end: "2026-12-14" },
});
// Durations preserved
assert.equal(
  getDaysDiff(shiftedForward.production!.start, shiftedForward.production!.end),
  getDaysDiff(initial.production!.start, initial.production!.end),
);

// 2. Shift backward (-3 days) across month boundary
const crossMonth: StageRangesMap = {
  readyForRelease: { start: "2026-12-01", end: "2026-12-02" },
  assembly: { start: "2026-12-03", end: "2026-12-05" },
};
const shiftedBackward = shiftStageRanges(crossMonth, -3);
assert.deepEqual(shiftedBackward, {
  readyForRelease: { start: "2026-11-28", end: "2026-11-29" },
  assembly: { start: "2026-11-30", end: "2026-12-02" },
});

// 3. Payload builder maps only shifted stages
const payload = buildUpdateDatesPayload("order_123", shiftedForward);
assert.deepEqual(payload, {
  id: "order_123",
  kompletacjaStartDate: "2026-12-05",
  kompletacjaEndDate: "2026-12-07",
  productionStartDate: "2026-12-08",
  productionEndDate: "2026-12-12",
  deliveryDate: "2026-12-14",
});

// 4. Selection toggle behavior
let selected: StageKind[] = [];
selected = toggleStageSelectionList(selected, "kompletacja");
selected = toggleStageSelectionList(selected, "delivery");
assert.deepEqual(selected, ["kompletacja", "delivery"]);
selected = toggleStageSelectionList(selected, "kompletacja");
assert.deepEqual(selected, ["delivery"]);
selected = toggleStageSelectionList(selected, "delivery");
assert.deepEqual(selected, []);

// 5. Shift+Click contiguous range selection (in both chronological directions)
const ordered: StageKind[] = ["kompletacja", "production", "readyForRelease", "delivery", "assembly"];
assert.deepEqual(
  computeShiftRangeSelection(ordered, "kompletacja", "delivery", ["kompletacja"]),
  ["kompletacja", "production", "readyForRelease", "delivery"],
);
assert.deepEqual(
  computeShiftRangeSelection(ordered, "assembly", "production", ["assembly"]),
  ["production", "readyForRelease", "delivery", "assembly"],
);
// Fallback when anchor is missing
assert.deepEqual(
  computeShiftRangeSelection(ordered, null, "production", ["kompletacja"]),
  ["kompletacja", "production"],
);

// 6. Polish delta formatting & addDays sanity
assert.equal(formatShiftDeltaPl(1), "+1 dzień");
assert.equal(formatShiftDeltaPl(3), "+3 dni");
assert.equal(formatShiftDeltaPl(-1), "-1 dzień");
assert.equal(formatShiftDeltaPl(-5), "-5 dni");
assert.equal(formatShiftDeltaPl(0), "0 dni");
assert.equal(addDays("2026-02-28", 1), "2026-03-01");

// 7. Marquee rectangle intersection & selection merging
assert.equal(
  rectsIntersect(
    { left: 100, top: 10, right: 250, bottom: 60 },
    { left: 220, top: 20, right: 300, bottom: 50 },
  ),
  true,
);
assert.equal(
  rectsIntersect(
    { left: 100, top: 10, right: 200, bottom: 60 },
    { left: 201, top: 20, right: 300, bottom: 50 },
  ),
  false,
);
assert.deepEqual(
  mergeStageSelection(ordered, ["kompletacja"], ["production", "delivery"], false),
  ["production", "delivery"],
);
assert.deepEqual(
  mergeStageSelection(ordered, ["kompletacja"], ["production", "delivery"], true),
  ["kompletacja", "production", "delivery"],
);

// 8. Sort orders by nearest visible stage
const sortedByStage = sortOrdersByNearestStage(
  [
    { orderNumber: "ST-260901" }, // undated -> bucket 2 (bottom)
    { orderNumber: "ST-261001", deliveryDate: "2027-01-13" }, // later delivery
    { orderNumber: "ST-261002", deliveryDate: "2027-01-07" }, // earlier delivery
    { orderNumber: "ST-260801", kompletacjaStartDate: "2026-12-01", kompletacjaEndDate: "2026-12-05" }, // ongoing today
    { orderNumber: "ST-260701", assemblyStartDate: "2026-11-10", assemblyEndDate: "2026-11-15" }, // past -> bucket 1
  ],
  "2026-12-03",
);
assert.deepEqual(
  sortedByStage.map((o) => o.orderNumber),
  ["ST-260801", "ST-261002", "ST-261001", "ST-260701", "ST-260901"],
);

console.log("✅ All Gantt multi-stage utility tests passed!");
