"use client";

import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { BarChart3, ChevronLeft, ChevronRight, ChevronDown, Check, Plus, Search, Calendar, Crosshair, Landmark, User, Clock, UserCheck, Coins, Truck, SlidersHorizontal, X, Link2 } from "lucide-react";
import { useMemo } from "react";
import { KanbanCustomLabel } from "../../_components/kanban-custom-label";

const StageKompletacjaDrawer = dynamic(
  () => import("./stage-kompletacja-drawer").then((m) => m.StageKompletacjaDrawer),
  { ssr: false }
);
const StageAssemblyChecklistDrawer = dynamic(
  () => import("./stage-assembly-checklist-drawer").then((m) => m.StageAssemblyChecklistDrawer),
  { ssr: false }
);
const StageProductionDrawer = dynamic(
  () => import("./stage-production-drawer").then((m) => m.StageProductionDrawer),
  { ssr: false }
);

function getStageProductionProgress(stage: {
  itemLps: number[];
  producedItemLps?: number[];
}): { produced: number; total: number } {
  const uniqueLps = new Set(stage.itemLps);
  const total = uniqueLps.size;
  if (total === 0) return { produced: 0, total: 0 };
  const producedSet = new Set<number>();
  for (const lp of stage.producedItemLps ?? []) {
    if (uniqueLps.has(lp)) producedSet.add(lp);
  }
  return { produced: producedSet.size, total };
}

function renderStageBarProgressStrip(done: number, total: number) {
  if (total <= 0) return null;
  const pct = Math.round((done / total) * 100);
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        height: 4,
        background: "rgba(0, 0, 0, 0.3)",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          width: `${pct}%`,
          height: "100%",
          background: done === total ? "#a7f3d0" : "rgba(255, 255, 255, 0.9)",
          transition: "width 0.2s ease",
        }}
      />
    </div>
  );
}
import {
  localDateStr,
  addDays,
  getDaysDiff,
  shiftStageRanges,
  buildUpdateDatesPayload,
  toggleStageSelectionList,
  computeShiftRangeSelection,
  formatShiftDeltaPl,
  rectsIntersect,
  mergeStageSelection,
  type StageKind,
  type DateRange,
  type StageRangesMap,
  type RectBox,
} from "./stages-gantt-utils";

function formatDateStr(date: Date): string {
  return localDateStr(date);
}

function addWorkingDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T00:00:00");
  let added = 0;
  while (added < days) {
    d.setDate(d.getDate() + 1);
    const dow = d.getDay(); // 0 = Sunday, 6 = Saturday
    if (dow !== 0 && dow !== 6) {
      added++;
    }
  }
  return localDateStr(d);
}

function formatTooltipDate(dateStr: string): string {
  if (!dateStr) return "—";
  const dateObj = new Date(dateStr + "T00:00:00");
  return dateObj.toLocaleDateString("pl-PL", { day: "numeric", month: "short", year: "numeric" });
}

function formatCurrency(val: number): string {
  return val.toLocaleString("pl-PL", { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + " zł";
}

const STAGE_META: Record<
  StageKind,
  {
    label: string;
    shortLabel: string;
    color: string;
    border: string;
    gradient: string;
    shadow: string;
    barTextColor?: string;
    isSingleDay?: boolean;
  }
> = {
  kompletacja: {
    label: "Kompletacja",
    shortLabel: "komp.",
    color: "var(--tone-warning)",
    border: "#eab308",
    gradient: "linear-gradient(135deg, #facc15 0%, #eab308 100%)",
    shadow: "0 2px 6px rgba(234, 179, 8, 0.35)",
    barTextColor: "#111827",
  },
  production: {
    label: "Produkcja",
    shortLabel: "prod.",
    color: "#fb923c",
    border: "#ea580c",
    gradient: "linear-gradient(135deg, #f97316 0%, #ea580c 100%)",
    shadow: "0 2px 6px rgba(234, 88, 12, 0.3)",
  },
  readyForRelease: {
    label: "Gotowe do wydania",
    shortLabel: "got.",
    color: "#2dd4bf",
    border: "#0d9488",
    gradient: "linear-gradient(135deg, #14b8a6 0%, #0d9488 100%)",
    shadow: "0 2px 6px rgba(20, 184, 166, 0.3)",
  },
  assembly: {
    label: "Montaż",
    shortLabel: "mont.",
    color: "var(--tone-success)",
    border: "#059669",
    gradient: "linear-gradient(135deg, #10b981 0%, #059669 100%)",
    shadow: "0 2px 6px rgba(16, 185, 129, 0.25)",
  },
  delivery: {
    label: "Odbiór",
    shortLabel: "odb.",
    color: "var(--tone-info)",
    border: "#0284c7",
    gradient: "linear-gradient(135deg, #0ea5e9 0%, #0284c7 100%)",
    shadow: "0 2px 6px rgba(14, 165, 233, 0.3)",
    isSingleDay: true,
  },
};

function formatShortDayMonth(dateStr: string): string {
  if (!dateStr) return "";
  const [, m, d] = dateStr.split("-");
  return `${d}.${m}`;
}

function getEdgeScrollSpeed(
  clientX: number,
  startX: number | null,
  timelineLeft: number,
  timelineRight: number,
): number {
  if (timelineRight <= timelineLeft) return 0;
  const edgeZone = 64;
  const maxSpeed = 1350; // px/s
  const minSpeed = 160; // px/s

  const rightTrigger = timelineRight - edgeZone;
  if (
    clientX > rightTrigger &&
    (startX === null || clientX > startX + 4 || clientX > timelineRight - 16)
  ) {
    const depth = Math.min(1.6, (clientX - rightTrigger) / edgeZone);
    return Math.min(maxSpeed, minSpeed + depth * 750);
  }

  const leftTrigger = timelineLeft + edgeZone;
  if (
    clientX < leftTrigger &&
    (startX === null || clientX < startX - 4 || clientX < timelineLeft + 16)
  ) {
    const depth = Math.min(1.6, (leftTrigger - clientX) / edgeZone);
    return -Math.min(maxSpeed, minSpeed + depth * 750);
  }

  return 0;
}

/** Advance horizontal scroll by `speed * dt` while preserving sub-pixel remainders. */
function stepContainerEdgeScroll(
  container: HTMLDivElement,
  speed: number,
  dt: number,
  remainderRef: { current: number },
  onEdgesCheck: () => void,
): boolean {
  if (speed === 0 || dt <= 0) return false;
  const step = speed * dt + remainderRef.current;
  const whole = Math.trunc(step);
  remainderRef.current = step - whole;
  if (whole === 0) return false;
  const prevScrollLeft = container.scrollLeft;
  container.scrollLeft += whole;
  if (container.scrollLeft === prevScrollLeft) return false;
  onEdgesCheck();
  return true;
}

function setBodyDragStyle(cursor: string): () => void {
  const prevCursor = document.body.style.cursor;
  const prevUserSelect = document.body.style.userSelect;
  document.body.style.cursor = cursor;
  document.body.style.userSelect = "none";
  return () => {
    document.body.style.cursor = prevCursor;
    document.body.style.userSelect = prevUserSelect;
  };
}

interface StageDragState {
  primaryStage: StageKind;
  type: "move" | "resize-start" | "resize-end";
  orderId: Id<"orders">;
  startX: number;
  startY: number;
  startScrollLeft: number;
  startTimelineStart: string;
  initialRanges: StageRangesMap;
  shiftKey: boolean;
}

interface StageSelectionState {
  orderId: Id<"orders">;
  stages: StageKind[];
  lastClickedStage: StageKind | null;
}

interface MarqueeState {
  orderId: Id<"orders">;
  rowEl: HTMLDivElement;
  startContentX: number;
  startContentY: number;
  currentContentX: number;
  currentContentY: number;
  startClientX: number;
  startClientY: number;
  additive: boolean;
  baseStages: StageKind[];
}

interface AxisPlanState {
  orderId: Id<"orders">;
  orderLabel: string;
  stage: StageKind;
  anchorDate: string | null;
  hoverDate: string | null;
  isDragging: boolean;
}

export function StagesGanttPanelContent({
  onClose,
  onOpenOrder,
}: {
  onClose?: () => void;
  onOpenOrder: (id: Id<"orders">) => void;
}) {
  const orders = useQuery(api.orders.list) ?? [];
  const quotes = useQuery(api.quotes.listSummary) ?? [];
  const productionStages = useQuery(api.orderProductionStages.listAllForGantt) ?? [];
  const kompletacjaSummary = useQuery(api.orderStageKompletacja.listSummaryForGantt) ?? {};
  const assemblyChecklistSummary =
    useQuery(api.orderStageAssemblyChecklist.listSummaryForGantt) ?? {};
  const updateDates = useMutation(api.orders.updateDates);
  const updateItemStageDatesMut = useMutation(api.orderProductionStages.updateStageDates);
  const [kompletacjaDrawer, setKompletacjaDrawer] = useState<{
    stage: (typeof productionStages)[number];
    order: any;
  } | null>(null);
  const [assemblyDrawer, setAssemblyDrawer] = useState<{
    stage: (typeof productionStages)[number];
    order: any;
  } | null>(null);
  const [productionDrawer, setProductionDrawer] = useState<{
    stage: (typeof productionStages)[number];
    order: any;
  } | null>(null);
  const kompletacjaClickRef = useRef<{
    x: number;
    y: number;
    phase: "kompletacja" | "production" | "assembly";
  } | null>(null);
  const projectTypes = useQuery(api.projectTypes.list) ?? [];
  const allUsers = useQuery(api.users.listAllAssignable) ?? [];
  const usersMap = useMemo(() => new Map(allUsers.map((u: any) => [u._id, u.name])), [allUsers]);

  const quotesMap = useMemo(() => new Map(quotes.map((q: any) => [q._id, q])), [quotes]);

  // Status filter — domyślnie W kompletacji, W produkcji i Do montażu, z możliwością przełączania w filtrach
  const ALL_ORDER_STATUSES = [
    { id: "nowe", label: "Nowe", color: "#6b7280" },
    { id: "akceptacja", label: "Akceptacja", color: "#f59e0b" },
    { id: "kompletacja", label: "W kompletacji", color: "#3b82f6" },
    { id: "produkcja", label: "Produkcja", color: "#10b981" },
    { id: "montaz", label: "Do montażu", color: "#f97316" },
    { id: "gotowe", label: "Zrealizowane", color: "#8b5cf6" },
  ];
  const DEFAULT_ORDER_STATUSES = ["kompletacja", "produkcja", "montaz"];
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(DEFAULT_ORDER_STATUSES);

  function toggleStatus(s: string) {
    setSelectedStatuses(prev =>
      prev.includes(s) ? (prev.length > 1 ? prev.filter(x => x !== s) : prev) : [...prev, s]
    );
  }

  // Filter orders by selected statuses (excluding hidden)
  const productionOrders = useMemo(() => {
    return orders
      .filter((o) => o.hideInGantt !== true && selectedStatuses.includes(o.status))
      .map((o) => {
        const q = o.quoteId ? quotesMap.get(o.quoteId) : undefined;
        
        let resolvedTypes: string[] = [];
        if (Array.isArray(o.projectType)) {
          resolvedTypes = o.projectType;
        } else if (typeof o.projectType === "string" && o.projectType) {
          resolvedTypes = [o.projectType];
        } else if (q && Array.isArray(q.projectType)) {
          resolvedTypes = q.projectType;
        } else if (q && typeof q.projectType === "string" && q.projectType) {
          resolvedTypes = [q.projectType];
        }

        return {
          ...o,
          projectType: resolvedTypes,
          customLabel: o.customLabel || q?.customLabel || "",
          groupId: o.groupId || q?.groupId || undefined,
          groupName: o.groupName || q?.groupName || undefined,
        };
      });
  }, [orders, quotesMap, selectedStatuses]);

  const [pinnedGroupId, setPinnedGroupId] = useState<string | null>(null);
  const [hoveredRowGroupId, setHoveredRowGroupId] = useState<string | null>(null);

  const groupSiblingsMap = useMemo(() => {
    const map = new Map<string, Array<{ _id: string; orderNumber: string; customLabel: string; projectType: string[]; status: string }>>();
    for (const o of productionOrders) {
      if (!o.groupId) continue;
      const list = map.get(o.groupId) ?? [];
      list.push({
        _id: o._id,
        orderNumber: o.orderNumber,
        customLabel: o.customLabel,
        projectType: o.projectType,
        status: o.status,
      });
      map.set(o.groupId, list);
    }
    return map;
  }, [productionOrders]);

  const [search, setSearch] = useState("");
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [selectedClients, setSelectedClients] = useState<string[]>([]);
  const [barMode, setBarMode] = useState<"all" | StageKind>("all");
  const [isClientDropdownOpen, setIsClientDropdownOpen] = useState(false);
  const [clientQuery, setClientQuery] = useState("");

  const availableClients = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of productionOrders) {
      if (!o.clientName) continue;
      counts.set(o.clientName, (counts.get(o.clientName) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, "pl"));
  }, [productionOrders]);

  const visibleClients = useMemo(() => {
    const q = clientQuery.trim().toLowerCase();
    if (!q) return availableClients;
    return availableClients.filter((c) => c.name.toLowerCase().includes(q));
  }, [availableClients, clientQuery]);

  const [hoveredOrder, setHoveredOrder] = useState<any | null>(null);
  const activeGroupId: string | null = pinnedGroupId ?? hoveredRowGroupId ?? hoveredOrder?.groupId ?? null;
  const [hoveredType, setHoveredType] = useState<StageKind | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{
    x: number;
    y: number;
    anchorTop: number;
    anchorBottom: number;
    placement: "top" | "bottom";
  } | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const closeTimeoutRef = useRef<any>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterPopoverRef = useRef<HTMLDivElement>(null);

  const isDefaultStatusFilter =
    selectedStatuses.length === DEFAULT_ORDER_STATUSES.length &&
    DEFAULT_ORDER_STATUSES.every((s) => selectedStatuses.includes(s));

  const activeFilterCount =
    (search.trim() ? 1 : 0) +
    selectedTypes.length +
    selectedClients.length +
    (barMode !== "all" ? 1 : 0) +
    (!isDefaultStatusFilter ? 1 : 0);

  const clearAllFilters = () => {
    setSearch("");
    setSelectedTypes([]);
    setSelectedClients([]);
    setBarMode("all");
    setSelectedStatuses(DEFAULT_ORDER_STATUSES);
  };

  useEffect(() => {
    if (!isFilterOpen) {
      setIsClientDropdownOpen(false);
      setClientQuery("");
      return;
    }
    const handleOutsideClick = (e: MouseEvent) => {
      if (filterPopoverRef.current && !filterPopoverRef.current.contains(e.target as Node)) {
        setIsFilterOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFilterOpen(false);
    };
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isFilterOpen]);

  const openBarTooltip = (rect: DOMRect, order: any, type: StageKind) => {
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    const viewportMargin = 12;
    const estimatedWidth = 300;
    const estimatedHeight = 320;
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const placement: "top" | "bottom" =
      spaceBelow < estimatedHeight + viewportMargin && spaceAbove > spaceBelow ? "top" : "bottom";
    const x = Math.max(
      viewportMargin,
      Math.min(rect.left + rect.width / 2 - estimatedWidth / 2, window.innerWidth - estimatedWidth - viewportMargin),
    );
    setHoveredOrder(order);
    setHoveredType(type);
    setTooltipPos({
      x,
      y: placement === "top" ? rect.top - 8 : rect.bottom + 8,
      anchorTop: rect.top,
      anchorBottom: rect.bottom,
      placement,
    });
  };

  useLayoutEffect(() => {
    const el = tooltipRef.current;
    if (!el || !tooltipPos) return;
    const viewportMargin = 12;
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const spaceBelow = window.innerHeight - tooltipPos.anchorBottom - 8;
    const spaceAbove = tooltipPos.anchorTop - 8;

    let nextPlacement = tooltipPos.placement;
    if (tooltipPos.placement === "bottom" && h > spaceBelow - viewportMargin && spaceAbove > spaceBelow) {
      nextPlacement = "top";
    } else if (tooltipPos.placement === "top" && h > spaceAbove - viewportMargin && spaceBelow > spaceAbove) {
      nextPlacement = "bottom";
    }

    const nextY = nextPlacement === "top" ? tooltipPos.anchorTop - 8 : tooltipPos.anchorBottom + 8;
    const nextX = Math.max(viewportMargin, Math.min(tooltipPos.x, window.innerWidth - w - viewportMargin));

    if (nextPlacement !== tooltipPos.placement || nextY !== tooltipPos.y || nextX !== tooltipPos.x) {
      setTooltipPos({
        ...tooltipPos,
        x: nextX,
        y: nextY,
        placement: nextPlacement,
      });
    }
  }, [hoveredOrder, hoveredType, tooltipPos]);
  const dayWidth = 48;
  const leftColWidth = 320;
  const rowHeight = 58; // single row with stacked bars
  const PAST_BUFFER_DAYS = 90;
  const INITIAL_TIMELINE_DAYS = 270;
  const EDGE_THRESHOLD_DAYS = 6;
  const EXTEND_CHUNK_DAYS = 60;

  const [totalTimelineDays, setTotalTimelineDays] = useState(INITIAL_TIMELINE_DAYS);
  const totalTimelineDaysRef = useRef(totalTimelineDays);
  const lastShiftRef = useRef<number>(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const panStateRef = useRef<{ startX: number; startY: number; initialScrollLeft: number; hasMoved: boolean; button: number } | null>(null);
  const isAdjustingTimelineRef = useRef(false);
  const leftExtendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingScrollRef = useRef<
    | { type: "absolute"; scrollLeft: number }
    | { type: "delta"; delta: number }
    | null
  >({ type: "absolute", scrollLeft: PAST_BUFFER_DAYS * dayWidth });
  const [isPanning, setIsPanning] = useState(false);

  const [timelineStart, setTimelineStart] = useState(() => {
    // Default view starts at 5 days before today, with PAST_BUFFER_DAYS pre-rendered to the left
    const d = new Date();
    d.setDate(d.getDate() - (5 + PAST_BUFFER_DAYS));
    return formatDateStr(d);
  });
  const timelineStartRef = useRef(timelineStart);

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
      if (leftExtendTimerRef.current) clearTimeout(leftExtendTimerRef.current);
    };
  }, []);

  // Apply scroll compensation synchronously before paint when timelineStart shifts
  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    const pending = pendingScrollRef.current;
    if (container && pending) {
      if (pending.type === "absolute") {
        container.scrollLeft = pending.scrollLeft;
      } else {
        container.scrollLeft += pending.delta;
      }
      pendingScrollRef.current = null;
    }
    timelineStartRef.current = timelineStart;
    totalTimelineDaysRef.current = totalTimelineDays;
    isAdjustingTimelineRef.current = false;
  }, [timelineStart, totalTimelineDays]);

  const checkTimelineEdges = () => {
    const container = scrollContainerRef.current;
    if (!container || isAdjustingTimelineRef.current) return;

    const thresholdPx = EDGE_THRESHOLD_DAYS * dayWidth;
    const maxScrollLeft = container.scrollWidth - container.clientWidth;

    // Right edge: append more days without touching scrollLeft (zero scrollbar jump).
    if (maxScrollLeft > thresholdPx * 2 && maxScrollLeft - container.scrollLeft < thresholdPx) {
      isAdjustingTimelineRef.current = true;
      setTotalTimelineDays((prev) => prev + EXTEND_CHUNK_DAYS);
      return;
    }

    // Left edge: wait until scroll gesture / thumb drag settles before prepending & compensating scrollLeft.
    if (container.scrollLeft < thresholdPx) {
      if (leftExtendTimerRef.current) clearTimeout(leftExtendTimerRef.current);
      leftExtendTimerRef.current = setTimeout(() => {
        const cur = scrollContainerRef.current;
        if (!cur || isAdjustingTimelineRef.current) return;
        if (cur.scrollLeft >= thresholdPx) return;
        const shiftPx = EXTEND_CHUNK_DAYS * dayWidth;
        isAdjustingTimelineRef.current = true;
        pendingScrollRef.current = { type: "delta", delta: shiftPx };
        if (panStateRef.current) {
          panStateRef.current.initialScrollLeft += shiftPx;
        }
        setTimelineStart((prev) => addDays(prev, -EXTEND_CHUNK_DAYS));
        setTotalTimelineDays((prev) => prev + EXTEND_CHUNK_DAYS);
      }, 220);
    } else if (leftExtendTimerRef.current) {
      clearTimeout(leftExtendTimerRef.current);
      leftExtendTimerRef.current = null;
    }
  };

  const [stageDrag, setStageDrag] = useState<StageDragState | null>(null);
  const stageDragPreviewRef = useRef<{ deltaDays: number; ranges: StageRangesMap } | null>(null);
  const [stageDragDeltaDays, setStageDragDeltaDays] = useState(0);
  const [mutatingStages, setMutatingStages] = useState<{ orderId: Id<"orders">; stages: StageKind[] } | null>(null);
  const [stageSelection, setStageSelection] = useState<StageSelectionState | null>(null);
  const [marquee, setMarquee] = useState<MarqueeState | null>(null);
  const suppressContextMenuRef = useRef(false);

  // Drag-to-pan timeline horizontally when dragging on empty timeline area
  useEffect(() => {
    if (!isPanning) return;

    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "grabbing";
    document.body.style.userSelect = "none";

    const handlePanMove = (e: MouseEvent) => {
      const container = scrollContainerRef.current;
      const pan = panStateRef.current;
      if (!container || !pan) return;
      const dx = e.clientX - pan.startX;
      const dy = e.clientY - pan.startY;
      if (!pan.hasMoved && Math.hypot(dx, dy) >= 4) {
        pan.hasMoved = true;
        if (pan.button === 2) {
          suppressContextMenuRef.current = true;
        }
      }
      container.scrollLeft = pan.initialScrollLeft - dx;
      checkTimelineEdges();
    };

    const stopPanning = () => {
      const wasClick = panStateRef.current && !panStateRef.current.hasMoved;
      panStateRef.current = null;
      setIsPanning(false);
      if (wasClick) {
        setStageSelection(null);
      }
      setTimeout(() => {
        suppressContextMenuRef.current = false;
      }, 0);
    };

    window.addEventListener("mousemove", handlePanMove);
    window.addEventListener("mouseup", stopPanning);
    window.addEventListener("blur", stopPanning);

    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener("mousemove", handlePanMove);
      window.removeEventListener("mouseup", stopPanning);
      window.removeEventListener("blur", stopPanning);
    };
  }, [isPanning]);

  const [localKompletacjaDates, setLocalKompletacjaDates] = useState<Record<string, DateRange>>({});
  const [localDates, setLocalDates] = useState<Record<string, DateRange>>({});
  const [localReadyDates, setLocalReadyDates] = useState<Record<string, DateRange>>({});
  const [localAssemblyDates, setLocalAssemblyDates] = useState<Record<string, DateRange>>({});
  const [localDeliveryDates, setLocalDeliveryDates] = useState<Record<string, string>>({});

  const getOrderStageRange = (orderId: Id<"orders">, stage: StageKind): DateRange | undefined => {
    if (stage === "kompletacja") return localKompletacjaDates[orderId];
    if (stage === "production") return localDates[orderId];
    if (stage === "readyForRelease") return localReadyDates[orderId];
    if (stage === "assembly") return localAssemblyDates[orderId];
    const deliv = localDeliveryDates[orderId];
    return deliv ? { start: deliv, end: deliv } : undefined;
  };

  const applyStageRangesToLocal = (orderId: Id<"orders">, ranges: StageRangesMap) => {
    if (ranges.kompletacja) {
      const val = ranges.kompletacja;
      setLocalKompletacjaDates((prev) => ({ ...prev, [orderId]: val }));
    }
    if (ranges.production) {
      const val = ranges.production;
      setLocalDates((prev) => ({ ...prev, [orderId]: val }));
    }
    if (ranges.readyForRelease) {
      const val = ranges.readyForRelease;
      setLocalReadyDates((prev) => ({ ...prev, [orderId]: val }));
    }
    if (ranges.assembly) {
      const val = ranges.assembly;
      setLocalAssemblyDates((prev) => ({ ...prev, [orderId]: val }));
    }
    if (ranges.delivery) {
      const val = ranges.delivery.start;
      setLocalDeliveryDates((prev) => ({ ...prev, [orderId]: val }));
    }
  };

  const getOrderedVisibleStagesForOrder = (orderId: Id<"orders">): StageKind[] => {
    const stages: Array<{ stage: StageKind; start: string; end: string }> = [];
    const candidateStages: StageKind[] = ["kompletacja", "production", "readyForRelease", "delivery", "assembly"];
    for (const s of candidateStages) {
      if (barMode !== "all" && barMode !== s) continue;
      const r = getOrderStageRange(orderId, s);
      if (r) stages.push({ stage: s, start: r.start, end: r.end });
    }
    stages.sort((a, b) => (a.start !== b.start ? a.start.localeCompare(b.start) : a.end.localeCompare(b.end)));
    return stages.map((s) => s.stage);
  };

  const [planMenu, setPlanMenu] = useState<{ orderId: Id<"orders">; x: number; y: number } | null>(null);
  const [planMenuDateEdit, setPlanMenuDateEdit] = useState<{
    stage: StageKind;
    start: string;
    end: string;
  } | null>(null);
  useEffect(() => {
    setPlanMenuDateEdit(null);
  }, [planMenu]);
  const planMenuRef = useRef<HTMLDivElement>(null);
  const [axisPlan, setAxisPlan] = useState<AxisPlanState | null>(null);
  const axisPlanRef = useRef<AxisPlanState | null>(null);
  useEffect(() => {
    axisPlanRef.current = axisPlan;
  }, [axisPlan]);
  const axisPointerRef = useRef<{ clientX: number; clientY: number }>({ clientX: 0, clientY: 0 });
  const axisDragStartXRef = useRef<number | null>(null);

  // Sync DB stage dates to local drag states
  useEffect(() => {
    const kDates: Record<string, DateRange> = {};
    const pDates: Record<string, DateRange> = {};
    const rDates: Record<string, DateRange> = {};
    const aDates: Record<string, DateRange> = {};
    const dDates: Record<string, string> = {};

    for (const order of productionOrders) {
      const isInteracting = (stage: StageKind) =>
        (stageDrag?.orderId === order._id && Boolean(stageDrag.initialRanges[stage])) ||
        (mutatingStages?.orderId === order._id && mutatingStages.stages.includes(stage));

      if (isInteracting("kompletacja") && localKompletacjaDates[order._id]) {
        kDates[order._id] = localKompletacjaDates[order._id];
      } else if (order.kompletacjaStartDate && order.kompletacjaEndDate) {
        kDates[order._id] = { start: order.kompletacjaStartDate, end: order.kompletacjaEndDate };
      }

      if (isInteracting("production") && localDates[order._id]) {
        pDates[order._id] = localDates[order._id];
      } else if (order.productionStartDate && order.productionEndDate) {
        pDates[order._id] = { start: order.productionStartDate, end: order.productionEndDate };
      }

      if (isInteracting("readyForRelease") && localReadyDates[order._id]) {
        rDates[order._id] = localReadyDates[order._id];
      } else if (order.readyForReleaseStartDate && order.readyForReleaseEndDate) {
        rDates[order._id] = { start: order.readyForReleaseStartDate, end: order.readyForReleaseEndDate };
      }

      if (isInteracting("assembly") && localAssemblyDates[order._id]) {
        aDates[order._id] = localAssemblyDates[order._id];
      } else if (order.assemblyStartDate && order.assemblyEndDate) {
        aDates[order._id] = { start: order.assemblyStartDate, end: order.assemblyEndDate };
      }

      if (isInteracting("delivery") && localDeliveryDates[order._id]) {
        dDates[order._id] = localDeliveryDates[order._id];
      } else if (order.deliveryDate) {
        dDates[order._id] = order.deliveryDate;
      }
    }

    setLocalKompletacjaDates(kDates);
    setLocalDates(pDates);
    setLocalReadyDates(rDates);
    setLocalAssemblyDates(aDates);
    setLocalDeliveryDates(dDates);
  }, [orders, stageDrag, mutatingStages]);

  // Item production stages state & drag/plan handlers (5 phases per item stage)
  const ITEM_STAGE_ROW_HEIGHT = 60;
  const [localItemStagePhases, setLocalItemStagePhases] = useState<Record<string, StageRangesMap>>({});
  const [mutatingItemStageId, setMutatingItemStageId] = useState<string | null>(null);
  const [itemStageDrag, setItemStageDrag] = useState<{
    stageId: Id<"orderProductionStages">;
    phase: StageKind;
    mode: "move" | "resize-start" | "resize-end";
    startX: number;
    initialRange: DateRange;
  } | null>(null);
  const [itemStagePlanMenu, setItemStagePlanMenu] = useState<{
    stageId: Id<"orderProductionStages">;
    orderId: Id<"orders">;
    name: string;
    x: number;
    y: number;
  } | null>(null);
  const [itemStageMenuDateEdit, setItemStageMenuDateEdit] = useState<{
    phase: StageKind;
    start: string;
    end: string;
  } | null>(null);
  useEffect(() => {
    setItemStageMenuDateEdit(null);
  }, [itemStagePlanMenu]);
  const [itemStageAxisPlan, setItemStageAxisPlan] = useState<{
    stageId: Id<"orderProductionStages">;
    orderId: Id<"orders">;
    name: string;
    phase: StageKind;
    anchorDate: string | null;
    hoverDate: string | null;
    isDragging: boolean;
  } | null>(null);
  const [hoveredItemStage, setHoveredItemStage] = useState<{
    stage: (typeof productionStages)[number];
    order: any;
    activePhase: StageKind;
    rect: DOMRect;
  } | null>(null);
  const [editingTooltipPhase, setEditingTooltipPhase] = useState<{
    stageId: Id<"orderProductionStages">;
    phase: StageKind;
    start: string;
    end: string;
  } | null>(null);
  const editingTooltipPhaseRef = useRef(editingTooltipPhase);
  editingTooltipPhaseRef.current = editingTooltipPhase;
  const itemStageCloseTimeoutRef = useRef<any>(null);

  useEffect(() => {
    if (!editingTooltipPhase) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setEditingTooltipPhase(null);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest("[data-item-stage-tooltip]")) {
        setEditingTooltipPhase(null);
        setHoveredItemStage(null);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, [editingTooltipPhase]);

  const stagesByOrder = useMemo(() => {
    const map = new Map<string, typeof productionStages>();
    for (const s of productionStages) {
      const list = map.get(s.orderId) ?? [];
      list.push(s);
      map.set(s.orderId, list);
    }
    return map;
  }, [productionStages]);

  const [collapsedOrderStages, setCollapsedOrderStages] = useState<Record<string, boolean>>({});
  const toggleOrderStagesCollapse = (orderId: string) => {
    setCollapsedOrderStages((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };
  const orderIdsWithStages = useMemo(() => Array.from(stagesByOrder.keys()), [stagesByOrder]);
  const allOrdersCollapsed =
    orderIdsWithStages.length > 0 &&
    orderIdsWithStages.every((id) => Boolean(collapsedOrderStages[id]));
  const toggleAllOrderStagesCollapse = () => {
    if (allOrdersCollapsed) {
      setCollapsedOrderStages({});
    } else {
      const next: Record<string, boolean> = {};
      for (const id of orderIdsWithStages) {
        next[id] = true;
      }
      setCollapsedOrderStages(next);
    }
  };

  useEffect(() => {
    const next: Record<string, StageRangesMap> = {};
    for (const s of productionStages) {
      const ranges: StageRangesMap = {};
      const local = localItemStagePhases[s._id] ?? {};
      const isInteractingPhase = (phase: StageKind) =>
        (itemStageDrag?.stageId === s._id && itemStageDrag.phase === phase) ||
        mutatingItemStageId === s._id;

      if (isInteractingPhase("kompletacja") && local.kompletacja) {
        ranges.kompletacja = local.kompletacja;
      } else if (s.kompletacjaStartDate && s.kompletacjaEndDate) {
        ranges.kompletacja = { start: s.kompletacjaStartDate, end: s.kompletacjaEndDate };
      }

      if (isInteractingPhase("production") && local.production) {
        ranges.production = local.production;
      } else if (s.productionStartDate && s.productionEndDate) {
        ranges.production = { start: s.productionStartDate, end: s.productionEndDate };
      } else if (s.startDate && s.endDate) {
        ranges.production = { start: s.startDate, end: s.endDate };
      }

      if (isInteractingPhase("readyForRelease") && local.readyForRelease) {
        ranges.readyForRelease = local.readyForRelease;
      } else if (s.readyForReleaseStartDate && s.readyForReleaseEndDate) {
        ranges.readyForRelease = { start: s.readyForReleaseStartDate, end: s.readyForReleaseEndDate };
      }

      if (isInteractingPhase("delivery") && local.delivery) {
        ranges.delivery = local.delivery;
      } else if (s.deliveryDate) {
        ranges.delivery = { start: s.deliveryDate, end: s.deliveryDate };
      }

      if (isInteractingPhase("assembly") && local.assembly) {
        ranges.assembly = local.assembly;
      } else if (s.assemblyStartDate && s.assemblyEndDate) {
        ranges.assembly = { start: s.assemblyStartDate, end: s.assemblyEndDate };
      }

      next[s._id] = ranges;
    }
    setLocalItemStagePhases(next);
  }, [productionStages, itemStageDrag, mutatingItemStageId]);

  const clearItemStagePhase = (stageId: Id<"orderProductionStages">, phase: StageKind) => {
    setLocalItemStagePhases((prev) => {
      const copy = { ...(prev[stageId] ?? {}) };
      delete copy[phase];
      return { ...prev, [stageId]: copy };
    });
    setMutatingItemStageId(stageId);
    const payload: Parameters<typeof updateItemStageDatesMut>[0] = { id: stageId };
    if (phase === "kompletacja") {
      payload.kompletacjaStartDate = null;
      payload.kompletacjaEndDate = null;
    } else if (phase === "production") {
      payload.productionStartDate = null;
      payload.productionEndDate = null;
    } else if (phase === "readyForRelease") {
      payload.readyForReleaseStartDate = null;
      payload.readyForReleaseEndDate = null;
    } else if (phase === "delivery") {
      payload.deliveryDate = null;
    } else if (phase === "assembly") {
      payload.assemblyStartDate = null;
      payload.assemblyEndDate = null;
    }
    void updateItemStageDatesMut(payload)
      .then(() => toast.success(`Wyczyszczono fazę ${STAGE_META[phase].label}`))
      .catch((err) => toast.error(err instanceof Error ? err.message : "Błąd czyszczenia fazy"))
      .finally(() => setMutatingItemStageId(null));
  };

  const saveItemStagePhase = (
    stageId: Id<"orderProductionStages">,
    phase: StageKind,
    start: string,
    end: string
  ) => {
    const finalEnd = phase === "delivery" ? start : end;
    setLocalItemStagePhases((prev) => ({
      ...prev,
      [stageId]: {
        ...(prev[stageId] ?? {}),
        [phase]: { start, end: finalEnd },
      },
    }));
    setMutatingItemStageId(stageId);
    const payload: Parameters<typeof updateItemStageDatesMut>[0] = { id: stageId };
    if (phase === "kompletacja") {
      payload.kompletacjaStartDate = start;
      payload.kompletacjaEndDate = finalEnd;
    } else if (phase === "production") {
      payload.productionStartDate = start;
      payload.productionEndDate = finalEnd;
    } else if (phase === "readyForRelease") {
      payload.readyForReleaseStartDate = start;
      payload.readyForReleaseEndDate = finalEnd;
    } else if (phase === "delivery") {
      payload.deliveryDate = start;
    } else if (phase === "assembly") {
      payload.assemblyStartDate = start;
      payload.assemblyEndDate = finalEnd;
    }
    void updateItemStageDatesMut(payload)
      .then(() => toast.success(`Zapisano fazę ${STAGE_META[phase].label}`))
      .catch((err) => toast.error(err instanceof Error ? err.message : "Błąd zapisu fazy"))
      .finally(() => setMutatingItemStageId(null));
  };

  useEffect(() => {
    if (!itemStageDrag) return;

    const computeNextRange = (clientX: number): DateRange => {
      const deltaDays = Math.round((clientX - itemStageDrag.startX) / dayWidth);
      const { start, end } = itemStageDrag.initialRange;
      if (itemStageDrag.phase === "delivery") {
        const shifted = addDays(start, deltaDays);
        return { start: shifted, end: shifted };
      }
      if (itemStageDrag.mode === "move") {
        return {
          start: addDays(start, deltaDays),
          end: addDays(end, deltaDays),
        };
      }
      if (itemStageDrag.mode === "resize-start") {
        const candidate = addDays(start, deltaDays);
        return {
          start: candidate <= end ? candidate : end,
          end,
        };
      }
      const candidate = addDays(end, deltaDays);
      return {
        start,
        end: candidate >= start ? candidate : start,
      };
    };

    const onMove = (ev: MouseEvent) => {
      const nextRange = computeNextRange(ev.clientX);
      setLocalItemStagePhases((prev) => ({
        ...prev,
        [itemStageDrag.stageId]: {
          ...(prev[itemStageDrag.stageId] ?? {}),
          [itemStageDrag.phase]: nextRange,
        },
      }));
    };

    const onUp = (ev: MouseEvent) => {
      const finalRange = computeNextRange(ev.clientX);
      const changed =
        finalRange.start !== itemStageDrag.initialRange.start ||
        finalRange.end !== itemStageDrag.initialRange.end;
      const targetStageId = itemStageDrag.stageId;
      const targetPhase = itemStageDrag.phase;
      setItemStageDrag(null);
      if (changed) {
        setMutatingItemStageId(targetStageId);
        const payload = buildUpdateDatesPayload(targetStageId, { [targetPhase]: finalRange });
        void updateItemStageDatesMut(payload)
          .catch((err) => {
            toast.error(err instanceof Error ? err.message : "Błąd zapisu terminu fazy etapu");
          })
          .finally(() => {
            setMutatingItemStageId(null);
          });
      }
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [itemStageDrag, dayWidth, updateItemStageDatesMut]);

  useEffect(() => {
    if (!itemStageAxisPlan && !itemStagePlanMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setItemStageAxisPlan(null);
        setItemStagePlanMenu(null);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (itemStagePlanMenu && !(e.target as HTMLElement).closest("[data-item-stage-plan-menu]")) {
        setItemStagePlanMenu(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [itemStageAxisPlan, itemStagePlanMenu]);

  // Generate timeline days (past buffer + future window)
  const days: { dateStr: string; label: string; dayNum: number; isWeekend: boolean; isToday: boolean }[] = [];
  const todayStr = formatDateStr(new Date());
  for (let i = 0; i < totalTimelineDays; i++) {
    const currentStr = addDays(timelineStart, i);
    const dateObj = new Date(currentStr + "T00:00:00");
    const dayOfWeek = dateObj.getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isToday = currentStr === todayStr;
    const weekdayNames = ["Nd", "Pn", "Wt", "Śr", "Cz", "Pt", "Sb"];
    days.push({
      dateStr: currentStr,
      label: weekdayNames[dayOfWeek],
      dayNum: dateObj.getDate(),
      isWeekend,
      isToday,
    });
  }

  // Group contiguous days by month for timeline header
  const monthHeaderGroups: { monthLabel: string; count: number }[] = [];
  for (const day of days) {
    const d = new Date(day.dateStr + "T00:00:00");
    const monthName = d.toLocaleDateString("pl-PL", { month: "long", year: "numeric" });
    const label = monthName.charAt(0).toUpperCase() + monthName.slice(1);
    if (monthHeaderGroups.length > 0 && monthHeaderGroups[monthHeaderGroups.length - 1].monthLabel === label) {
      monthHeaderGroups[monthHeaderGroups.length - 1].count++;
    } else {
      monthHeaderGroups.push({ monthLabel: label, count: 1 });
    }
  }

  // Filter orders by search term and selected project types
  const filteredOrders = productionOrders.filter((o) => {
    const q = search.toLowerCase();
    const matchesSearch =
      o.orderNumber.toLowerCase().includes(q) ||
      o.clientName.toLowerCase().includes(q) ||
      (o.customLabel && o.customLabel.toLowerCase().includes(q));

    if (!matchesSearch) return false;

    // Filter by selected clients
    if (selectedClients.length > 0 && !selectedClients.includes(o.clientName)) {
      return false;
    }

    // Filter by project types
    if (selectedTypes.length > 0) {
      const orderTypes = o.projectType || [];
      if (!orderTypes.some((t: string) => selectedTypes.includes(t))) {
        return false;
      }
    }

    return true;
  });

  const activeStageSelection: StageSelectionState | null = (() => {
    if (!stageSelection || axisPlan) return null;
    if (stageDrag || mutatingStages) return stageSelection;
    if (!filteredOrders.some((o) => o._id === stageSelection.orderId)) return null;
    const visibleStages = getOrderedVisibleStagesForOrder(stageSelection.orderId);
    const validStages = stageSelection.stages.filter((s) => visibleStages.includes(s));
    if (validStages.length === 0) return null;
    return {
      orderId: stageSelection.orderId,
      stages: validStages,
      lastClickedStage:
        stageSelection.lastClickedStage && validStages.includes(stageSelection.lastClickedStage)
          ? stageSelection.lastClickedStage
          : validStages[validStages.length - 1],
    };
  })();

  const compareByNearestProductionDate = (
    a: typeof filteredOrders[0],
    b: typeof filteredOrders[0],
    useOrderNumberFallback = true,
  ): number => {
    const aStart = a.productionStartDate || a.productionEndDate || null;
    const aEnd = a.productionEndDate || a.productionStartDate || null;
    const bStart = b.productionStartDate || b.productionEndDate || null;
    const bEnd = b.productionEndDate || b.productionStartDate || null;

    const getBucket = (end: string | null): number => {
      if (!end) return 2; // Brak daty produkcji -> na sam dół
      return end >= todayStr ? 0 : 1; // 0: trwa lub w przyszłości, 1: zakończona w przeszłości
    };

    const aBucket = getBucket(aEnd);
    const bBucket = getBucket(bEnd);
    if (aBucket !== bBucket) return aBucket - bBucket;

    if (aBucket === 0 && aEnd && bEnd && aStart && bStart) {
      // Grupa 0: trwające dziś (effStart === todayStr) przed startującymi w przyszłości
      const aEffStart = aStart > todayStr ? aStart : todayStr;
      const bEffStart = bStart > todayStr ? bStart : todayStr;
      if (aEffStart !== bEffStart) return aEffStart.localeCompare(bEffStart);
      if (aEnd !== bEnd) return aEnd.localeCompare(bEnd);
      if (aStart !== bStart) return aStart.localeCompare(bStart);
    } else if (aBucket === 1 && aEnd && bEnd) {
      // Grupa 1: zakończone w przeszłości — od najświeżej zakończonych do najstarszych
      if (aEnd !== bEnd) return bEnd.localeCompare(aEnd);
      if (aStart && bStart && aStart !== bStart) return bStart.localeCompare(aStart);
    }

    return useOrderNumberFallback ? a.orderNumber.localeCompare(b.orderNumber) : 0;
  };

  // Group orders by clientName and sort orders within each client by nearest upcoming production date
  const grouped: Record<string, typeof filteredOrders> = {};
  for (const o of filteredOrders) {
    if (!grouped[o.clientName]) {
      grouped[o.clientName] = [];
    }
    grouped[o.clientName].push(o);
  }
  for (const clientName of Object.keys(grouped)) {
    grouped[clientName].sort((a, b) => compareByNearestProductionDate(a, b, true));
  }

  const sortedClients = Object.keys(grouped).sort((a, b) => {
    const firstA = grouped[a][0];
    const firstB = grouped[b][0];
    if (firstA && firstB) {
      const cmp = compareByNearestProductionDate(firstA, firstB, false);
      if (cmp !== 0) return cmp;
    }
    return a.localeCompare(b, "pl");
  });

  interface RowItem {
    type: "client" | "order" | "itemStage";
    clientName?: string;
    orderCount?: number;
    order?: typeof filteredOrders[0];
    itemStage?: (typeof productionStages)[number];
  }

  const rows: RowItem[] = [];
  for (const clientName of sortedClients) {
    const clientOrders = grouped[clientName];
    rows.push({ type: "client", clientName, orderCount: clientOrders.length });
    for (const order of clientOrders) {
      rows.push({ type: "order", order });
      if (!collapsedOrderStages[order._id]) {
        const orderStages = stagesByOrder.get(order._id) ?? [];
        for (const itemStage of orderStages) {
          rows.push({ type: "itemStage", order, itemStage });
        }
      }
    }
  }

  // Time navigation
  const shiftTimeline = (amount: number) => {
    setTimelineStart((prev) => addDays(prev, amount));
  };

  const centerTimelineOn = (visibleStartDate: string) => {
    const newStart = addDays(visibleStartDate, -PAST_BUFFER_DAYS);
    if (newStart === timelineStart) {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollLeft = PAST_BUFFER_DAYS * dayWidth;
      }
      return;
    }
    pendingScrollRef.current = { type: "absolute", scrollLeft: PAST_BUFFER_DAYS * dayWidth };
    setTimelineStart(newStart);
  };

  const jumpToToday = () => {
    centerTimelineOn(addDays(todayStr, -5));
  };

  // Close planMenu on outside click or Escape; cancel axisPlan / stageSelection / marquee on Escape
  useEffect(() => {
    if (!planMenu && !axisPlan && !stageSelection && !marquee) return;
    const onMouseDown = (e: MouseEvent) => {
      if (planMenu && planMenuRef.current && !planMenuRef.current.contains(e.target as Node)) {
        setPlanMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (planMenu) setPlanMenu(null);
        if (axisPlan) setAxisPlan(null);
        if (marquee) setMarquee(null);
        if (stageSelection) setStageSelection(null);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [planMenu, axisPlan, stageSelection, marquee]);

  const commitStageDates = async (
    orderId: Id<"orders">,
    stage: StageKind,
    startStr: string,
    endStr: string,
  ) => {
    const s = startStr <= endStr ? startStr : endStr;
    const e = startStr <= endStr ? endStr : startStr;
    const nextRanges: StageRangesMap = {
      [stage]: stage === "delivery" ? { start: s, end: s } : { start: s, end: e },
    };
    setMutatingStages({ orderId, stages: [stage] });
    try {
      applyStageRangesToLocal(orderId, nextRanges);
      await updateDates(buildUpdateDatesPayload(orderId, nextRanges));
      toast.success(`Zaplanowano: ${STAGE_META[stage].label}`);
    } catch {
      toast.error(`Błąd zapisu terminu (${STAGE_META[stage].label})`);
    } finally {
      setMutatingStages(null);
    }
  };

  // Global mouseup for axis drag-to-paint
  useEffect(() => {
    if (!axisPlan || !axisPlan.isDragging) return;
    const onMouseUp = () => {
      if (axisPlan.anchorDate && axisPlan.hoverDate && axisPlan.hoverDate !== axisPlan.anchorDate) {
        const { orderId, stage, anchorDate, hoverDate } = axisPlan;
        setAxisPlan(null);
        void commitStageDates(orderId, stage, anchorDate, hoverDate);
      } else {
        // Single click & release on same day -> keep anchorDate active for 2nd click!
        setAxisPlan((prev) => (prev ? { ...prev, isDragging: false } : null));
      }
    };
    window.addEventListener("mouseup", onMouseUp);
    return () => window.removeEventListener("mouseup", onMouseUp);
  }, [axisPlan]);

  // Auto-scroll timeline horizontally near edges while painting/selecting a range on the axis
  const isAxisAutoScrollActive = Boolean(axisPlan && (axisPlan.isDragging || axisPlan.anchorDate));
  useEffect(() => {
    if (!isAxisAutoScrollActive) return;

    const pointerRef = { ...axisPointerRef.current };
    let rafId: number | null = null;
    let lastFrameTime: number | null = null;
    const scrollRemainderRef = { current: 0 };

    const updateHoverDateAt = (clientX: number) => {
      const current = axisPlanRef.current;
      const container = scrollContainerRef.current;
      if (!current || !container) return;
      if (!current.isDragging && !current.anchorDate) return;

      const rect = container.getBoundingClientRect();
      const timelineLeft = rect.left + leftColWidth;
      const timelineRight = rect.right;
      if (timelineRight <= timelineLeft) return;

      const clampedX = Math.max(timelineLeft, Math.min(timelineRight - 1, clientX));
      const xInTimeline = clampedX - timelineLeft + container.scrollLeft;
      const dayIdx = Math.max(0, Math.min(totalTimelineDaysRef.current - 1, Math.floor(xInTimeline / dayWidth)));
      const dateStr = addDays(timelineStartRef.current, dayIdx);

      if (current.hoverDate !== dateStr) {
        setAxisPlan((prev) => (prev ? { ...prev, hoverDate: dateStr } : null));
      }
    };

    const tick = (now: number) => {
      const dt = lastFrameTime === null ? 0 : Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
      lastFrameTime = now;

      const current = axisPlanRef.current;
      const container = scrollContainerRef.current;
      if (current && container) {
        const rect = container.getBoundingClientRect();
        const timelineLeft = rect.left + leftColWidth;
        const canAutoScroll =
          current.isDragging ||
          (pointerRef.clientY >= rect.top &&
            pointerRef.clientY <= rect.bottom &&
            pointerRef.clientX >= timelineLeft);

        if (canAutoScroll) {
          const speed = getEdgeScrollSpeed(
            pointerRef.clientX,
            current.isDragging ? axisDragStartXRef.current : null,
            timelineLeft,
            rect.right,
          );
          if (stepContainerEdgeScroll(container, speed, dt, scrollRemainderRef, checkTimelineEdges)) {
            updateHoverDateAt(pointerRef.clientX);
          }
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    const onMouseMove = (e: MouseEvent) => {
      axisPointerRef.current = { clientX: e.clientX, clientY: e.clientY };
      pointerRef.clientX = e.clientX;
      pointerRef.clientY = e.clientY;
      if (axisPlanRef.current?.isDragging) {
        updateHoverDateAt(e.clientX);
      }
    };

    const onScroll = () => {
      updateHoverDateAt(pointerRef.clientX);
    };

    const containerEl = scrollContainerRef.current;
    window.addEventListener("mousemove", onMouseMove);
    containerEl?.addEventListener("scroll", onScroll);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener("mousemove", onMouseMove);
      containerEl?.removeEventListener("scroll", onScroll);
    };
  }, [isAxisAutoScrollActive]);

  const handleOpenPlanMenu = (e: React.MouseEvent, orderId: Id<"orders">) => {
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const menuW = 230;
    const menuH = 250;
    const x = Math.min(rect.left, window.innerWidth - menuW - 12);
    const y = rect.bottom + 6 + menuH > window.innerHeight ? Math.max(12, rect.top - menuH - 6) : rect.bottom + 6;
    setPlanMenu((prev) => (prev?.orderId === orderId ? null : { orderId, x, y }));
  };

  const handleSelectStageToPlan = (order: any, stage: StageKind) => {
    setPlanMenu(null);
    setStageSelection(null);
    setHoveredOrder(null);
    setTooltipPos(null);
    setAxisPlan({
      orderId: order._id,
      orderLabel: order.customLabel || order.orderNumber,
      stage,
      anchorDate: null,
      hoverDate: null,
      isDragging: false,
    });
  };

  const handleRemoveStageDates = async (
    e: React.MouseEvent,
    orderId: Id<"orders">,
    stage: StageKind,
  ) => {
    e.stopPropagation();
    try {
      if (stage === "kompletacja") {
        await updateDates({ id: orderId, kompletacjaStartDate: null, kompletacjaEndDate: null });
      } else if (stage === "production") {
        await updateDates({ id: orderId, productionStartDate: null, productionEndDate: null });
      } else if (stage === "readyForRelease") {
        await updateDates({ id: orderId, readyForReleaseStartDate: null, readyForReleaseEndDate: null });
      } else if (stage === "assembly") {
        await updateDates({ id: orderId, assemblyStartDate: null, assemblyEndDate: null });
      } else {
        await updateDates({ id: orderId, deliveryDate: null });
      }
      setStageSelection((prev) => {
        if (!prev || prev.orderId !== orderId) return prev;
        const nextStages = prev.stages.filter((s) => s !== stage);
        return nextStages.length === 0 ? null : { ...prev, stages: nextStages };
      });
      toast.success(`Usunięto termin: ${STAGE_META[stage].label}`);
      setHoveredOrder(null);
      setTooltipPos(null);
    } catch {
      toast.error(`Błąd usuwania terminu (${STAGE_META[stage].label})`);
    }
  };

  const handleBarClickSelectRef = useRef<
    (orderId: Id<"orders">, stage: StageKind, shiftKey: boolean) => void
  >(() => {});
  useEffect(() => {
    handleBarClickSelectRef.current = (orderId, stage, shiftKey) => {
      const orderedStages = getOrderedVisibleStagesForOrder(orderId);
      setStageSelection((prev) => {
        if (!prev || prev.orderId !== orderId) {
          return { orderId, stages: [stage], lastClickedStage: stage };
        }
        const validPrevStages = prev.stages.filter((s) => orderedStages.includes(s));
        const nextStages = shiftKey
          ? computeShiftRangeSelection(orderedStages, prev.lastClickedStage, stage, validPrevStages)
          : toggleStageSelectionList(validPrevStages, stage);
        if (nextStages.length === 0) return null;
        return { orderId, stages: nextStages, lastClickedStage: stage };
      });
    };
  });

  // Unified bar drag/resize handler for all 5 stages (supports multi-stage move when selected)
  const handleStageBarMouseDown = (
    e: React.MouseEvent,
    stage: StageKind,
    type: "move" | "resize-start" | "resize-end",
    orderId: Id<"orders">,
  ) => {
    if (axisPlan || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    setHoveredOrder(null);
    setHoveredType(null);
    setTooltipPos(null);

    const effectiveType = stage === "delivery" ? "move" : type;
    const isPartOfSelection =
      effectiveType === "move" &&
      activeStageSelection?.orderId === orderId &&
      activeStageSelection.stages.includes(stage);

    const initialRanges: StageRangesMap = {};
    if (isPartOfSelection && activeStageSelection) {
      for (const selectedStage of activeStageSelection.stages) {
        const selectedRange = getOrderStageRange(orderId, selectedStage);
        if (selectedRange) {
          initialRanges[selectedStage] = selectedRange;
        }
      }
    }
    if (!initialRanges[stage]) {
      const range = getOrderStageRange(orderId, stage);
      if (!range) return;
      initialRanges[stage] = range;
    }

    stageDragPreviewRef.current = { deltaDays: 0, ranges: initialRanges };
    setStageDragDeltaDays(0);
    setStageDrag({
      primaryStage: stage,
      type: effectiveType,
      orderId,
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: scrollContainerRef.current?.scrollLeft ?? 0,
      startTimelineStart: timelineStartRef.current,
      initialRanges,
      shiftKey: e.shiftKey,
    });
  };

  useEffect(() => {
    if (!stageDrag) return;

    const restoreBodyStyle = setBodyDragStyle(stageDrag.type === "move" ? "grabbing" : "ew-resize");

    const pointerRef = { clientX: stageDrag.startX };
    let rafId: number | null = null;
    let lastFrameTime: number | null = null;
    const scrollRemainderRef = { current: 0 };
    let isDisposed = false;
    let hasMoved = false;

    const areRangesEqual = (a: StageRangesMap, b: StageRangesMap): boolean => {
      const keysA = Object.keys(a) as StageKind[];
      const keysB = Object.keys(b) as StageKind[];
      if (keysA.length !== keysB.length) return false;
      return keysA.every((k) => a[k]?.start === b[k]?.start && a[k]?.end === b[k]?.end);
    };

    const applyStageDragAt = (clientX: number) => {
      const container = scrollContainerRef.current;
      const scrollDelta = container ? container.scrollLeft - stageDrag.startScrollLeft : 0;
      const timelineShiftPx =
        getDaysDiff(stageDrag.startTimelineStart, timelineStartRef.current) * dayWidth;
      const deltaX = clientX - stageDrag.startX + scrollDelta + timelineShiftPx;
      if (!hasMoved && Math.abs(deltaX) < 4) {
        return;
      }
      const deltaDays = Math.round(deltaX / dayWidth);

      let nextRanges: StageRangesMap;
      if (stageDrag.type === "move") {
        nextRanges = shiftStageRanges(stageDrag.initialRanges, deltaDays);
      } else {
        const primaryInitial = stageDrag.initialRanges[stageDrag.primaryStage];
        if (!primaryInitial) return;
        let newStart = primaryInitial.start;
        let newEnd = primaryInitial.end;
        if (stageDrag.type === "resize-start") {
          newStart = addDays(primaryInitial.start, deltaDays);
          if (newStart > primaryInitial.end) newStart = primaryInitial.end;
        } else {
          newEnd = addDays(primaryInitial.end, deltaDays);
          if (newEnd < primaryInitial.start) newEnd = primaryInitial.start;
        }
        nextRanges = { [stageDrag.primaryStage]: { start: newStart, end: newEnd } };
      }

      const prevPreview = stageDragPreviewRef.current;
      if (prevPreview && areRangesEqual(prevPreview.ranges, nextRanges)) {
        return;
      }
      stageDragPreviewRef.current = { deltaDays, ranges: nextRanges };
      setStageDragDeltaDays(deltaDays);
      applyStageRangesToLocal(stageDrag.orderId, nextRanges);
    };

    const tickAutoScroll = (now: number) => {
      if (isDisposed) return;
      const dt = lastFrameTime === null ? 0 : Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
      lastFrameTime = now;

      const container = scrollContainerRef.current;
      if (container) {
        const rect = container.getBoundingClientRect();
        const speed = getEdgeScrollSpeed(
          pointerRef.clientX,
          stageDrag.startX,
          rect.left + leftColWidth,
          rect.right,
        );
        if (stepContainerEdgeScroll(container, speed, dt, scrollRemainderRef, checkTimelineEdges)) {
          hasMoved = true;
          applyStageDragAt(pointerRef.clientX);
        }
      }

      rafId = window.requestAnimationFrame(tickAutoScroll);
    };

    rafId = window.requestAnimationFrame(tickAutoScroll);

    const handleMouseMove = (e: MouseEvent) => {
      if (!hasMoved && Math.hypot(e.clientX - stageDrag.startX, e.clientY - stageDrag.startY) >= 4) {
        hasMoved = true;
      }
      pointerRef.clientX = e.clientX;
      applyStageDragAt(e.clientX);
    };

    const handleContainerScroll = () => {
      hasMoved = true;
      applyStageDragAt(pointerRef.clientX);
    };

    const handleMouseUp = async () => {
      const { primaryStage, orderId, initialRanges, type, shiftKey } = stageDrag;
      const preview = stageDragPreviewRef.current ?? { deltaDays: 0, ranges: initialRanges };
      const finalRanges = preview.ranges;
      const finalDeltaDays = preview.deltaDays;

      isDisposed = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      setStageDragDeltaDays(0);
      setStageDrag(null);
      stageDragPreviewRef.current = null;
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("blur", handleMouseUp);
      scrollContainerRef.current?.removeEventListener("scroll", handleContainerScroll);

      // Treat click without movement on a bar body as stage selection toggle
      if (!hasMoved && type === "move") {
        handleBarClickSelectRef.current(orderId, primaryStage, shiftKey);
        return;
      }

      const changedStages = (Object.keys(finalRanges) as StageKind[]).filter((stageKey) => {
        const prev = initialRanges[stageKey];
        const next = finalRanges[stageKey];
        return prev && next && (prev.start !== next.start || prev.end !== next.end);
      });

      if (changedStages.length === 0) {
        return;
      }

      setMutatingStages({ orderId, stages: changedStages });
      try {
        await updateDates(buildUpdateDatesPayload(orderId, finalRanges));
        if (changedStages.length === 1) {
          toast.success(`Zaktualizowano termin: ${STAGE_META[changedStages[0]].label}`);
        } else {
          toast.success(`Przesunięto ${changedStages.length} etapy (${formatShiftDeltaPl(finalDeltaDays)})`);
        }
      } catch {
        applyStageRangesToLocal(orderId, initialRanges);
        if (changedStages.length === 1) {
          toast.error(`Błąd aktualizacji terminu (${STAGE_META[changedStages[0]].label})`);
        } else {
          toast.error(`Błąd przesunięcia zaznaczonych etapów`);
        }
      } finally {
        setMutatingStages(null);
      }
    };

    const containerEl = scrollContainerRef.current;
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    window.addEventListener("blur", handleMouseUp);
    containerEl?.addEventListener("scroll", handleContainerScroll);
    return () => {
      isDisposed = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      restoreBodyStyle();
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("blur", handleMouseUp);
      containerEl?.removeEventListener("scroll", handleContainerScroll);
    };
  }, [stageDrag, updateDates]);

  const marqueeRef = useRef<MarqueeState | null>(null);
  const getOrderedVisibleStagesRef = useRef<(orderId: Id<"orders">) => StageKind[]>(() => []);
  useEffect(() => {
    getOrderedVisibleStagesRef.current = getOrderedVisibleStagesForOrder;
  });

  const handleOrderRowMarqueeStart = (
    e: React.MouseEvent<HTMLDivElement>,
    orderId: Id<"orders">,
  ) => {
    if (e.button !== 0 || e.altKey || stageDrag || axisPlan) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-gantt-interactive="true"], button, a, input, select')) {
      return;
    }
    const container = scrollContainerRef.current;
    if (!container) return;

    e.preventDefault();
    e.stopPropagation();
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    setHoveredOrder(null);
    setHoveredType(null);
    setTooltipPos(null);

    const rect = container.getBoundingClientRect();
    const startContentX = Math.max(leftColWidth, e.clientX - rect.left + container.scrollLeft);
    const startContentY = Math.max(0, e.clientY - rect.top + container.scrollTop);
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    const baseStages =
      additive && activeStageSelection?.orderId === orderId ? activeStageSelection.stages : [];

    const initialMarquee: MarqueeState = {
      orderId,
      rowEl: e.currentTarget,
      startContentX,
      startContentY,
      currentContentX: startContentX,
      currentContentY: startContentY,
      startClientX: e.clientX,
      startClientY: e.clientY,
      additive,
      baseStages,
    };
    marqueeRef.current = initialMarquee;
    setMarquee(initialMarquee);
  };

  const isMarqueeActive = Boolean(marquee);
  useEffect(() => {
    if (!isMarqueeActive) return;

    const restoreBodyStyle = setBodyDragStyle("crosshair");
    const initialMarquee = marqueeRef.current;
    if (!initialMarquee) {
      restoreBodyStyle();
      return;
    }

    const pointerRef = { clientX: initialMarquee.startClientX, clientY: initialMarquee.startClientY };
    let rafId: number | null = null;
    let lastFrameTime: number | null = null;
    const scrollRemainderRef = { current: 0 };
    let isDisposed = false;
    let hasMoved = false;

    const updateMarqueeAt = (clientX: number, clientY: number) => {
      const m = marqueeRef.current;
      const container = scrollContainerRef.current;
      if (!m || !container) return;

      const rect = container.getBoundingClientRect();
      const currentContentX = Math.max(leftColWidth, clientX - rect.left + container.scrollLeft);
      const currentContentY = Math.max(0, clientY - rect.top + container.scrollTop);

      if (!hasMoved && Math.hypot(clientX - m.startClientX, clientY - m.startClientY) >= 4) {
        hasMoved = true;
      }

      const nextMarquee: MarqueeState = { ...m, currentContentX, currentContentY };
      marqueeRef.current = nextMarquee;
      setMarquee(nextMarquee);

      if (!hasMoved) return;

      const boxLeft = Math.min(m.startContentX, currentContentX);
      const boxRight = Math.max(m.startContentX, currentContentX);
      const boxTop = Math.min(m.startContentY, currentContentY);
      const boxBottom = Math.max(m.startContentY, currentContentY);

      const boxViewportRect: RectBox = {
        left: boxLeft - container.scrollLeft + rect.left,
        right: boxRight - container.scrollLeft + rect.left,
        top: boxTop - container.scrollTop + rect.top,
        bottom: boxBottom - container.scrollTop + rect.top,
      };

      const hitStages: StageKind[] = [];
      const barEls = m.rowEl.querySelectorAll<HTMLElement>("[data-marquee-stage]");
      for (const barEl of barEls) {
        const stageName = barEl.dataset.marqueeStage as StageKind | undefined;
        if (!stageName) continue;
        const barRect = barEl.getBoundingClientRect();
        if (rectsIntersect(boxViewportRect, barRect)) {
          hitStages.push(stageName);
        }
      }

      const orderedStages = getOrderedVisibleStagesRef.current(m.orderId);
      const merged = mergeStageSelection(orderedStages, m.baseStages, hitStages, m.additive);
      if (merged.length === 0) {
        setStageSelection(null);
      } else {
        setStageSelection({
          orderId: m.orderId,
          stages: merged,
          lastClickedStage: merged[merged.length - 1],
        });
      }
    };

    const tickAutoScroll = (now: number) => {
      if (isDisposed) return;
      const dt = lastFrameTime === null ? 0 : Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
      lastFrameTime = now;

      const m = marqueeRef.current;
      const container = scrollContainerRef.current;
      if (m && container && hasMoved) {
        const rect = container.getBoundingClientRect();
        const speed = getEdgeScrollSpeed(
          pointerRef.clientX,
          m.startClientX,
          rect.left + leftColWidth,
          rect.right,
        );
        if (stepContainerEdgeScroll(container, speed, dt, scrollRemainderRef, checkTimelineEdges)) {
          updateMarqueeAt(pointerRef.clientX, pointerRef.clientY);
        }
      }

      rafId = window.requestAnimationFrame(tickAutoScroll);
    };

    rafId = window.requestAnimationFrame(tickAutoScroll);

    const handleMouseMove = (e: MouseEvent) => {
      pointerRef.clientX = e.clientX;
      pointerRef.clientY = e.clientY;
      updateMarqueeAt(e.clientX, e.clientY);
    };

    const handleScroll = () => {
      updateMarqueeAt(pointerRef.clientX, pointerRef.clientY);
    };

    const handleMouseUp = () => {
      const m = marqueeRef.current;
      isDisposed = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      marqueeRef.current = null;
      setMarquee(null);
      if (!hasMoved && m && !m.additive) {
        setStageSelection(null);
      }
    };

    const containerEl = scrollContainerRef.current;
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    window.addEventListener("blur", handleMouseUp);
    containerEl?.addEventListener("scroll", handleScroll);
    return () => {
      isDisposed = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      restoreBodyStyle();
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("blur", handleMouseUp);
      containerEl?.removeEventListener("scroll", handleScroll);
    };
  }, [isMarqueeActive]);

  const handleTimelinePanStart = (e: React.MouseEvent<HTMLDivElement>) => {
    const isPanButton = e.button === 1 || e.button === 2 || e.button === 0;
    if (!isPanButton || stageDrag || axisPlan || marqueeRef.current) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-gantt-interactive="true"], button, a, input, select')) {
      return;
    }
    const container = scrollContainerRef.current;
    if (!container) return;

    e.preventDefault();
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    setHoveredOrder(null);
    setHoveredType(null);
    setTooltipPos(null);

    panStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialScrollLeft: container.scrollLeft,
      hasMoved: false,
      button: e.button,
    };
    setIsPanning(true);
  };

  return (
    <>
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: "var(--bg-base)", color: "var(--text-secondary)" }}>
      {/* Active Axis-Planning Banner */}
      {axisPlan && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            padding: "8px 16px",
            background: "var(--bg-surface)",
            borderBottom: `2px solid ${STAGE_META[axisPlan.stage].border}`,
            zIndex: 30,
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12.5, minWidth: 0 }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: "50%",
                background: STAGE_META[axisPlan.stage].border,
                boxShadow: `0 0 8px ${STAGE_META[axisPlan.stage].border}`,
                flexShrink: 0,
              }}
            />
            <span style={{ fontWeight: 700, color: "var(--text-primary)", whiteSpace: "nowrap" }}>
              Planowanie: {STAGE_META[axisPlan.stage].label}
            </span>
            <span style={{ color: "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              dla <strong style={{ color: "var(--text-secondary)" }}>{axisPlan.orderLabel}</strong> —{" "}
              {axisPlan.stage === "delivery"
                ? "kliknij dzień odbioru na podświetlonym wierszu osi czasu."
                : !axisPlan.anchorDate
                  ? "kliknij dzień rozpoczęcia (lub przeciągnij myszką po dniach) na podświetlonym wierszu."
                  : `start: ${formatShortDayMonth(axisPlan.anchorDate)} — kliknij dzień zakończenia na osi.`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAxisPlan(null)}
            style={{
              background: "var(--bg-elevated)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 6,
              color: "var(--text-primary)",
              padding: "4px 10px",
              fontSize: 11.5,
              fontWeight: 600,
              cursor: "pointer",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            Anuluj (Esc)
          </button>
        </div>
      )}

      {/* Active Multi-Stage Selection Banner */}
      {activeStageSelection && (() => {
        const selOrder = productionOrders.find((o) => o._id === activeStageSelection.orderId);
        if (!selOrder) return null;
        const allVisibleStages = getOrderedVisibleStagesForOrder(activeStageSelection.orderId);
        const orderLabel = selOrder.customLabel || selOrder.orderNumber;
        const isDraggingSelection =
          stageDrag?.orderId === activeStageSelection.orderId && stageDrag.type === "move" && stageDragDeltaDays !== 0;

        return (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              padding: "8px 16px",
              background: "var(--bg-surface)",
              borderBottom: "2px solid #38bdf8",
              zIndex: 30,
              flexShrink: 0,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, minWidth: 0, flexWrap: "wrap" }}>
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: "50%",
                  background: "#38bdf8",
                  boxShadow: "0 0 8px #38bdf8",
                  flexShrink: 0,
                }}
              />
              <span style={{ fontWeight: 700, color: "var(--text-primary)", whiteSpace: "nowrap" }}>
                Zaznaczone etapy ({activeStageSelection.stages.length}/{allVisibleStages.length})
              </span>
              <span style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                dla <strong style={{ color: "var(--text-secondary)" }}>{orderLabel}</strong>:
              </span>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                {activeStageSelection.stages.map((s) => {
                  const meta = STAGE_META[s];
                  return (
                    <span
                      key={s}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        padding: "2px 7px",
                        borderRadius: 999,
                        background: "var(--bg-elevated)",
                        border: `1px solid ${meta.border}`,
                        color: "var(--text-primary)",
                        fontSize: 11,
                        fontWeight: 600,
                      }}
                    >
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: meta.isSingleDay ? "50%" : 2,
                          background: meta.border,
                        }}
                      />
                      <span>{meta.label}</span>
                      <button
                        type="button"
                        aria-label={`Odznacz etap ${meta.label}`}
                        onClick={() =>
                          setStageSelection((prev) => {
                            if (!prev) return null;
                            const next = prev.stages.filter((item) => item !== s);
                            return next.length === 0 ? null : { ...prev, stages: next };
                          })
                        }
                        style={{
                          background: "transparent",
                          border: "none",
                          color: "var(--text-muted)",
                          cursor: "pointer",
                          padding: 0,
                          display: "inline-flex",
                          alignItems: "center",
                        }}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  );
                })}
              </div>
              {isDraggingSelection ? (
                <span
                  style={{
                    padding: "2px 8px",
                    borderRadius: 999,
                    background: "rgba(56, 189, 248, 0.2)",
                    border: "1px solid rgba(56, 189, 248, 0.5)",
                    color: "var(--tone-info)",
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  Przesunięcie: {formatShiftDeltaPl(stageDragDeltaDays)}
                </span>
              ) : (
                <span style={{ color: "var(--text-muted)", fontSize: 11.5 }}>
                  — zaznacz ramką na osi lub klikaj etapy i przeciągnij dowolny zaznaczony pasek po osi.
                </span>
              )}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
              {activeStageSelection.stages.length < allVisibleStages.length && (
                <button
                  type="button"
                  onClick={() =>
                    setStageSelection({
                      orderId: activeStageSelection.orderId,
                      stages: allVisibleStages,
                      lastClickedStage: allVisibleStages[allVisibleStages.length - 1] ?? null,
                    })
                  }
                  style={{
                    background: "rgba(56, 189, 248, 0.14)",
                    border: "1px solid rgba(56, 189, 248, 0.4)",
                    borderRadius: 6,
                    color: "var(--tone-info)",
                    padding: "4px 10px",
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                  }}
                >
                  Zaznacz wszystkie ({allVisibleStages.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setStageSelection(null)}
                style={{
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 6,
                  color: "var(--text-primary)",
                  padding: "4px 10px",
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                Odznacz (Esc)
              </button>
            </div>
          </div>
        );
      })()}

      {/* Main Content Area */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
        
        {/* Unified Table-Chart Wrapper */}
        <div
          ref={scrollContainerRef}
          onScroll={checkTimelineEdges}
          style={{ flex: 1, display: "flex", overflow: "auto", position: "relative" }}
        >
          {/* Windows-style Marquee Selection Rectangle */}
          {marquee &&
            Math.hypot(
              marquee.currentContentX - marquee.startContentX,
              marquee.currentContentY - marquee.startContentY,
            ) >= 4 && (
              <div
                style={{
                  position: "absolute",
                  left: Math.min(marquee.startContentX, marquee.currentContentX),
                  top: Math.min(marquee.startContentY, marquee.currentContentY),
                  width: Math.abs(marquee.currentContentX - marquee.startContentX),
                  height: Math.abs(marquee.currentContentY - marquee.startContentY),
                  background: "rgba(56, 189, 248, 0.16)",
                  border: "1px solid rgba(56, 189, 248, 0.9)",
                  borderRadius: 2,
                  pointerEvents: "none",
                  zIndex: 25,
                }}
              />
            )}
          
          {/* Left Columns (Fixed Side) */}
          <div style={{ width: leftColWidth, flexShrink: 0, minHeight: "100%", height: "max-content", borderRight: "1px solid var(--border-subtle)", background: "var(--bg-surface)", zIndex: 20, position: "sticky", left: 0 }}>
            {/* Header Row */}
            <div
              ref={filterPopoverRef}
              style={{
                height: 54,
                borderBottom: "2px solid var(--border-subtle)",
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                padding: "5px 12px 5px 14px",
                fontWeight: 600,
                fontSize: 11,
                color: "var(--text-muted)",
                textTransform: "uppercase",
                letterSpacing: "0.5px",
                gap: 5,
                position: "sticky",
                top: 0,
                zIndex: 15,
                background: "var(--bg-surface)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                  minWidth: 0,
                }}
              >
                <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  Zlecenie / Klient
                </span>

                <div style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
                  {orderIdsWithStages.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleAllOrderStagesCollapse}
                      title={allOrdersCollapsed ? "Rozwiń etapy wszystkich zleceń" : "Zwiń etapy wszystkich zleceń"}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "3px 8px",
                        borderRadius: 6,
                        fontSize: 11,
                        fontWeight: 600,
                        textTransform: "none",
                        letterSpacing: 0,
                        whiteSpace: "nowrap",
                        cursor: "pointer",
                        background: allOrdersCollapsed ? "rgba(56, 189, 248, 0.16)" : "var(--bg-elevated)",
                        color: allOrdersCollapsed ? "var(--tone-info)" : "var(--text-primary)",
                        border: `1px solid ${allOrdersCollapsed ? "rgba(56, 189, 248, 0.45)" : "var(--border-subtle)"}`,
                        transition: "all 0.15s ease",
                      }}
                    >
                      {allOrdersCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                      <span>{allOrdersCollapsed ? "Rozwiń etapy" : "Zwiń etapy"}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsFilterOpen((v) => !v)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "3px 9px",
                      borderRadius: 6,
                      fontSize: 11,
                      fontWeight: 600,
                      textTransform: "none",
                      letterSpacing: 0,
                      whiteSpace: "nowrap",
                      cursor: "pointer",
                      background: isFilterOpen || activeFilterCount > 0 ? "var(--accent-primary, #d41d3c)" : "var(--bg-elevated)",
                      color: isFilterOpen || activeFilterCount > 0 ? "#ffffff" : "var(--text-primary)",
                      border: `1px solid ${isFilterOpen || activeFilterCount > 0 ? "transparent" : "var(--border-subtle)"}`,
                      boxShadow: isFilterOpen || activeFilterCount > 0 ? "0 2px 10px rgba(212, 29, 60, 0.35)" : "none",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <SlidersHorizontal size={12} />
                    <span>Filtr</span>
                    {activeFilterCount > 0 && (
                      <span
                        style={{
                          minWidth: 16,
                          height: 16,
                        padding: "0 4px",
                        borderRadius: 999,
                        background: "rgba(255, 255, 255, 0.22)",
                        color: "#ffffff",
                        fontSize: 10,
                        fontWeight: 700,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      {activeFilterCount}
                    </span>
                  )}
                </button>
                {onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    style={{ background: "transparent", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: 16, padding: "2px 4px" }}
                    title="Zamknij"
                  >
                    ✕
                  </button>
                )}
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  fontSize: 9.5,
                  fontWeight: 500,
                  textTransform: "none",
                  letterSpacing: 0,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 7, height: 7, borderRadius: 2, background: "#ea580c", display: "inline-block" }} />
                  Produkcja
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 7, height: 7, borderRadius: 2, background: "#0d9488", display: "inline-block" }} />
                  Gotowe do wydania
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <span style={{ width: 7, height: 7, borderRadius: 2, background: "#059669", display: "inline-block" }} />
                  Montaż
                </span>
              </div>

              {/* Filter Popover */}
              {isFilterOpen && (
                <div
                  style={{
                    position: "absolute",
                    top: "calc(100% + 6px)",
                    left: 12,
                    width: 320,
                    background: "var(--bg-surface)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 10,
                    padding: 14,
                    boxShadow: "0 16px 40px rgba(0, 0, 0, 0.65)",
                    zIndex: 60,
                    display: "flex",
                    flexDirection: "column",
                    gap: 14,
                    textTransform: "none",
                    letterSpacing: 0,
                    fontWeight: 400,
                    color: "var(--text-secondary)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: "var(--text-primary)" }}>Filtry harmonogramu</span>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={clearAllFilters}
                        style={{
                          background: "transparent",
                          border: "none",
                          color: "var(--tone-danger)",
                          fontSize: 11,
                          fontWeight: 600,
                          cursor: "pointer",
                          padding: "2px 4px",
                        }}
                      >
                        Wyczyść ({activeFilterCount})
                      </button>
                    )}
                  </div>

                  {/* Search */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <span style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600 }}>Wyszukaj</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--bg-base)", borderRadius: 6, padding: "6px 10px", border: "1px solid var(--border-subtle)" }}>
                      <Search size={13} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                      <input
                        type="text"
                        placeholder="Nazwa, numer zlecenia, klient..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        autoFocus
                        style={{ background: "transparent", border: "none", color: "white", outline: "none", fontSize: 12.5, width: "100%" }}
                      />
                      {search && (
                        <button
                          type="button"
                          onClick={() => setSearch("")}
                          style={{ background: "transparent", border: "none", color: "var(--text-muted)", cursor: "pointer", display: "flex", padding: 0 }}
                          aria-label="Wyczyść wyszukiwanie"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Client Multi-Select Dropdown */}
                  {availableClients.length > 0 && (
                    <div className="gantt-multiselect">
                      <div className="gantt-multiselect-label-row">
                        <span style={{ fontSize: 11, color: "var(--text-muted, #8b949e)", fontWeight: 600 }}>Klient</span>
                        {selectedClients.length > 0 && (
                          <button
                            type="button"
                            className="gantt-multiselect-clear"
                            onClick={() => setSelectedClients([])}
                          >
                            Odznacz ({selectedClients.length})
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        className={`gantt-multiselect-trigger${isClientDropdownOpen ? " is-open" : ""}${selectedClients.length > 0 ? " has-value" : ""}`}
                        onClick={() => setIsClientDropdownOpen((v) => !v)}
                        aria-expanded={isClientDropdownOpen}
                      >
                        <span className="gantt-multiselect-trigger-text">
                          {selectedClients.length === 0
                            ? "Wszyscy klienci"
                            : selectedClients.length === 1
                              ? selectedClients[0]
                              : `${selectedClients[0]} +${selectedClients.length - 1}`}
                        </span>
                        <ChevronDown
                          size={14}
                          className={`gantt-multiselect-chevron${isClientDropdownOpen ? " is-open" : ""}`}
                        />
                      </button>

                      {isClientDropdownOpen && (
                        <div className="gantt-multiselect-menu">
                          <div className="gantt-multiselect-search">
                            <Search size={12} style={{ color: "var(--text-muted, #8b949e)", flexShrink: 0 }} />
                            <input
                              type="text"
                              placeholder="Filtruj klientów..."
                              value={clientQuery}
                              onChange={(e) => setClientQuery(e.target.value)}
                            />
                            {clientQuery && (
                              <button
                                type="button"
                                className="gantt-multiselect-search-clear"
                                onClick={() => setClientQuery("")}
                                aria-label="Wyczyść filtr klientów"
                              >
                                <X size={12} />
                              </button>
                            )}
                          </div>
                          <div className="gantt-multiselect-list" role="listbox" aria-multiselectable="true">
                            {visibleClients.length === 0 ? (
                              <div className="gantt-multiselect-empty">Brak pasujących klientów</div>
                            ) : (
                              visibleClients.map((client) => {
                                const isChecked = selectedClients.includes(client.name);
                                return (
                                  <button
                                    key={client.name}
                                    type="button"
                                    role="option"
                                    aria-selected={isChecked}
                                    className={`gantt-multiselect-option${isChecked ? " is-selected" : ""}`}
                                    onClick={() => {
                                      setSelectedClients((prev) =>
                                        prev.includes(client.name)
                                          ? prev.filter((c) => c !== client.name)
                                          : [...prev, client.name]
                                      );
                                    }}
                                  >
                                    <span className={`gantt-multiselect-check${isChecked ? " is-checked" : ""}`} aria-hidden>
                                      {isChecked && <Check size={10} strokeWidth={3} />}
                                    </span>
                                    <span className="gantt-multiselect-option-name" title={client.name}>
                                      {client.name}
                                    </span>
                                    <span className="gantt-multiselect-count">{client.count}</span>
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Project Type */}
                  {projectTypes.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <span style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600 }}>Typ projektu</span>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {projectTypes.map((type) => {
                          const isActive = selectedTypes.includes(type.name);
                          return (
                            <button
                              key={type.name}
                              type="button"
                              onClick={() => {
                                setSelectedTypes((prev) =>
                                  prev.includes(type.name)
                                    ? prev.filter((t) => t !== type.name)
                                    : [...prev, type.name]
                                );
                              }}
                              style={{
                                background: isActive ? type.color || "#2563eb" : "var(--bg-elevated)",
                                color: isActive ? "#ffffff" : "var(--text-secondary)",
                                border: `1px solid ${isActive ? "transparent" : "var(--border-subtle)"}`,
                                borderRadius: 12,
                                padding: "3px 10px",
                                fontSize: 11,
                                cursor: "pointer",
                                fontWeight: 500,
                                transition: "all 0.15s",
                              }}
                            >
                              {type.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Status zlecenia */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <span style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600 }}>Status zlecenia</span>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {ALL_ORDER_STATUSES.map((st) => {
                        const isActive = selectedStatuses.includes(st.id);
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => toggleStatus(st.id)}
                            style={{
                              background: isActive ? st.color : "var(--bg-elevated)",
                              color: isActive ? "#ffffff" : "var(--text-secondary)",
                              border: `1px solid ${isActive ? "transparent" : "var(--border-subtle)"}`,
                              borderRadius: 12,
                              padding: "3px 10px",
                              fontSize: 11,
                              cursor: "pointer",
                              fontWeight: 600,
                              transition: "all 0.15s",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                            }}
                          >
                            <span style={{ width: 6, height: 6, borderRadius: "50%", background: isActive ? "#ffffff" : st.color }} />
                            {st.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Obszar realizacji */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <span style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 600 }}>Obszar realizacji</span>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {[
                        { id: "all", label: "Wszystkie" },
                        { id: "kompletacja", label: "Kompletacja", color: "#ca8a04" },
                        { id: "production", label: "Produkcja", color: "#ea580c" },
                        { id: "readyForRelease", label: "Gotowe do wydania", color: "#0d9488" },
                        { id: "delivery", label: "Odbiór", color: "#0284c7" },
                        { id: "assembly", label: "Montaż", color: "#059669" },
                      ].map((chip) => {
                        const isActive = barMode === chip.id;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => setBarMode(chip.id as any)}
                            style={{
                              background: isActive ? chip.color || "#2563eb" : "var(--bg-elevated)",
                              color: isActive ? "#ffffff" : "var(--text-secondary)",
                              border: `1px solid ${isActive ? "transparent" : "var(--border-subtle)"}`,
                              borderRadius: 12,
                              padding: "3px 10px",
                              fontSize: 11,
                              cursor: "pointer",
                              fontWeight: 600,
                              transition: "all 0.15s",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                            }}
                          >
                            {chip.color && (
                              <span style={{ width: 6, height: 6, borderRadius: "50%", background: isActive ? "#ffffff" : chip.color }} />
                            )}
                            {chip.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Grouped Client and Order Rows */}
            {rows.map((row, idx) => {
              if (row.type === "client") {
                return (
                  <div
                    key={`client-${row.clientName}-${idx}`}
                    style={{
                      height: 28,
                      background: "var(--bg-surface)",
                      borderTop: idx === 0 ? "none" : "2px solid var(--border-subtle)",
                      borderBottom: "1px solid var(--border-default)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "0 12px",
                      fontSize: 11,
                      fontWeight: 700,
                      color: "var(--tone-info)",
                      letterSpacing: "0.3px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {row.clientName}
                      </span>
                    </div>
                    <span style={{ fontSize: 10, color: "var(--text-muted)", fontWeight: 500 }}>
                      {row.orderCount} {row.orderCount === 1 ? "zlecenie" : "zlecenia"}
                    </span>
                  </div>
                );
              }

              if (row.type === "itemStage") {
                const itemStage = row.itemStage!;
                const stageOrder = row.order!;
                const color = itemStage.color || "#0ea5e9";
                const phases = localItemStagePhases[itemStage._id] ?? {};
                const earliestPhaseDate =
                  phases.kompletacja?.start ||
                  phases.production?.start ||
                  phases.readyForRelease?.start ||
                  phases.delivery?.start ||
                  phases.assembly?.start ||
                  null;
                const isPlanning = itemStageAxisPlan?.stageId === itemStage._id;
                return (
                  <div
                    key={`left-item-stage-${itemStage._id}`}
                    style={{
                      height: ITEM_STAGE_ROW_HEIGHT,
                      background: isPlanning ? "var(--tone-info-bg)" : "var(--bg-nested)",
                      borderBottom: "1px solid var(--border-default)",
                      borderLeft: isPlanning
                        ? `3px solid ${STAGE_META[itemStageAxisPlan!.phase].border}`
                        : `3px solid ${color}66`,
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "center",
                      gap: 4,
                      padding: "0 10px 0 24px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}>
                        <span style={{ color: "var(--text-dim)", fontSize: 11, flexShrink: 0 }}>↳</span>
                        <span
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: "50%",
                            background: color,
                            flexShrink: 0,
                          }}
                        />
                        <span
                          title={itemStage.name}
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: "var(--text-primary)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {itemStage.name}
                        </span>
                        <span
                          style={{
                            fontSize: 10,
                            color: "var(--text-muted)",
                            background: "var(--bg-surface)",
                            border: "1px solid var(--border-subtle)",
                            borderRadius: 999,
                            padding: "0 5px",
                            flexShrink: 0,
                          }}
                        >
                          {itemStage.itemLps.length} poz.
                        </span>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
                        <button
                          type="button"
                          title="Wybierz fazę do zaplanowania na osi czasu"
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            setItemStagePlanMenu((prev) =>
                              prev?.stageId === itemStage._id
                                ? null
                                : {
                                    stageId: itemStage._id,
                                    orderId: stageOrder._id,
                                    name: itemStage.name,
                                    x: Math.min(window.innerWidth - 230, rect.left),
                                    y: Math.min(window.innerHeight - 230, rect.bottom + 4),
                                  }
                            );
                          }}
                          style={{
                            background:
                              itemStagePlanMenu?.stageId === itemStage._id || isPlanning
                                ? "#ea580c"
                                : "var(--tone-orange-bg)",
                            border: "1px solid var(--tone-orange-border)",
                            borderRadius: 3,
                            padding: "1px 6px",
                            cursor: "pointer",
                            color:
                              itemStagePlanMenu?.stageId === itemStage._id || isPlanning
                                ? "#fff"
                                : "var(--tone-orange)",
                            fontSize: 9,
                            fontWeight: 600,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {isPlanning ? `Planuj: ${STAGE_META[itemStageAxisPlan!.phase].shortLabel}` : "+ Zaplanuj"}
                        </button>
                        {earliestPhaseDate && (
                          <button
                            type="button"
                            title="Pokaż na osi"
                            onClick={() => centerTimelineOn(addDays(earliestPhaseDate, -4))}
                            style={{
                              background: "transparent",
                              border: "none",
                              cursor: "pointer",
                              fontSize: 10,
                              padding: "1px 3px",
                              color: "#475569",
                              fontWeight: 600,
                            }}
                          >
                            Pokaż
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              }

              const order = row.order!;
              const customLabel = order.customLabel;
              const kompDates = localKompletacjaDates[order._id];
              const prodDates = localDates[order._id];
              const asmDates = localAssemblyDates[order._id];
              const readyDates = localReadyDates[order._id];
              const delivDate = localDeliveryDates[order._id];
              const earliestStageDate =
                kompDates?.start || prodDates?.start || readyDates?.start || delivDate || asmDates?.start || null;
              const isAxisTarget = axisPlan?.orderId === order._id;
              const isAxisOther = Boolean(axisPlan && axisPlan.orderId !== order._id);
              const isSelectionTarget = activeStageSelection?.orderId === order._id;
              const isGroupHighlighted = Boolean(order.groupId && activeGroupId === order.groupId);
              const isGroupDimmed = Boolean(activeGroupId && order.groupId !== activeGroupId);
              const groupSiblings = order.groupId ? groupSiblingsMap.get(order.groupId) ?? [] : [];
              return (
                <div
                  key={`left-${order._id}`}
                  style={{
                    height: rowHeight,
                    borderBottom: "1px solid var(--border-default)",
                    borderLeft: isAxisTarget
                      ? `3px solid ${STAGE_META[axisPlan!.stage].border}`
                      : isSelectionTarget
                        ? "3px solid #38bdf8"
                        : isGroupHighlighted
                          ? "3px solid #58a6ff"
                          : "3px solid transparent",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    padding: "0 10px 0 15px",
                    background: isAxisTarget
                      ? "rgba(249, 115, 22, 0.12)"
                      : isSelectionTarget
                        ? "rgba(56, 189, 248, 0.12)"
                        : isGroupHighlighted
                          ? "rgba(88, 166, 255, 0.12)"
                          : "var(--bg-base)",
                    opacity: isAxisOther ? 0.4 : isGroupDimmed ? 0.55 : 1,
                    cursor: "pointer",
                    transition: "background 0.15s, opacity 0.15s, border-color 0.15s",
                    gap: 4,
                  }}
                  onClick={() => onOpenOrder(order._id)}
                  onMouseEnter={(e) => {
                    if (order.groupId) setHoveredRowGroupId(order.groupId);
                    if (!isGroupHighlighted && !isAxisTarget && !isSelectionTarget) e.currentTarget.style.background = "var(--bg-surface)";
                  }}
                  onMouseLeave={(e) => {
                    if (order.groupId) setHoveredRowGroupId((prev) => (prev === order.groupId ? null : prev));
                    if (!isGroupHighlighted && !isAxisTarget && !isSelectionTarget) e.currentTarget.style.background = "var(--bg-base)";
                  }}
                >
                  {/* Top line: custom label (primary) or order number + group badge + CTA */}
                  <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                    {customLabel ? (
                      <KanbanCustomLabel
                        text={customLabel}
                        className=""
                        style={{
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: "var(--text-primary)",
                          borderLeft: "2.5px solid #d41d3c",
                          paddingLeft: 6,
                          lineHeight: 1.25,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          flex: 1,
                          minWidth: 0,
                        }}
                      />
                    ) : (
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          color: "var(--text-secondary)",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          flex: 1,
                          minWidth: 0,
                        }}
                      >
                        #{order.orderNumber}
                      </span>
                    )}
                    {order.groupId && (
                      <button
                        type="button"
                        title={
                          pinnedGroupId === order.groupId
                            ? `Odepnij podświetlenie grupy: ${order.groupName || "Powiązane"}`
                            : `Podświetl powiązane zlecenia (${groupSiblings.length}): ${order.groupName || "Powiązane"}`
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          setPinnedGroupId((prev) => (prev === order.groupId ? null : order.groupId));
                        }}
                        style={{
                          flexShrink: 0,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                          padding: "1px 6px",
                          borderRadius: 999,
                          fontSize: 9.5,
                          fontWeight: 600,
                          cursor: "pointer",
                          maxWidth: 110,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          border:
                            pinnedGroupId === order.groupId
                              ? "1px solid #58a6ff"
                              : "1px solid rgba(56, 139, 253, 0.4)",
                          background:
                            pinnedGroupId === order.groupId
                              ? "rgba(56, 139, 253, 0.3)"
                              : "rgba(56, 139, 253, 0.14)",
                          color: "#79c0ff",
                        }}
                      >
                        <Link2 size={10} style={{ flexShrink: 0 }} />
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                          {order.groupName || "Grupa"}
                        </span>
                        {groupSiblings.length > 1 && (
                          <span style={{ opacity: 0.85, flexShrink: 0 }}>({groupSiblings.length})</span>
                        )}
                      </button>
                    )}
                    {/* CTA: open order detail */}
                    <button
                      type="button"
                      title="Otwórz szczegóły zlecenia"
                      onClick={(e) => { e.stopPropagation(); onOpenOrder(order._id); }}
                      style={{ flexShrink: 0, background: "transparent", border: "none", padding: "1px 3px", cursor: "pointer", color: "var(--text-muted)", borderRadius: 3 }}
                      onMouseEnter={e => { e.currentTarget.style.color = "#58a6ff"; }}
                      onMouseLeave={e => { e.currentTarget.style.color = "var(--text-muted)"; }}
                    >
                      ↗
                    </button>
                  </div>
                  {/* Bottom line: subtle order number (when customLabel exists) + actions */}
                  <div style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0 }}>
                    {customLabel && (
                      <span
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 9.5,
                          fontWeight: 500,
                          color: "var(--text-dim)",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {order.orderNumber}
                      </span>
                    )}
                    {/* Actions */}
                    <div style={{ marginLeft: "auto", display: "flex", gap: 4, alignItems: "center", flexShrink: 0 }}>
                      {(() => {
                        const orderStagesCount = (stagesByOrder.get(order._id) ?? []).length;
                        if (orderStagesCount === 0) return null;
                        const isCollapsed = Boolean(collapsedOrderStages[order._id]);
                        return (
                          <button
                            type="button"
                            title={isCollapsed ? "Rozwiń etapy pozycji" : "Zwiń etapy pozycji"}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleOrderStagesCollapse(order._id);
                            }}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 2,
                              background: isCollapsed ? "rgba(56, 189, 248, 0.14)" : "var(--bg-surface)",
                              border: `1px solid ${isCollapsed ? "rgba(56, 189, 248, 0.45)" : "var(--border-subtle)"}`,
                              borderRadius: 4,
                              padding: "1px 5px",
                              cursor: "pointer",
                              color: isCollapsed ? "var(--tone-info)" : "var(--text-muted)",
                              fontSize: 9.5,
                              fontWeight: 600,
                              whiteSpace: "nowrap",
                            }}
                          >
                            {isCollapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
                            {orderStagesCount} {orderStagesCount === 1 ? "etap" : orderStagesCount < 5 ? "etapy" : "etapów"}
                          </button>
                        );
                      })()}
                      {isSelectionTarget && activeStageSelection && (
                        <span
                          style={{
                            padding: "1px 5px",
                            borderRadius: 999,
                            background: "rgba(56, 189, 248, 0.16)",
                            border: "1px solid rgba(56, 189, 248, 0.45)",
                            color: "var(--tone-info)",
                            fontSize: 9,
                            fontWeight: 700,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {activeStageSelection.stages.length} zazn.
                        </span>
                      )}
                      <button
                        type="button"
                        title="Wybierz etap do zaplanowania na osi czasu"
                        onClick={(e) => handleOpenPlanMenu(e, order._id)}
                        style={{
                          background: planMenu?.orderId === order._id || isAxisTarget ? "#ea580c" : "var(--tone-orange-bg)",
                          border: "1px solid var(--tone-orange-border)",
                          borderRadius: 3,
                          padding: "1px 6px",
                          cursor: "pointer",
                          color: planMenu?.orderId === order._id || isAxisTarget ? "#fff" : "var(--tone-orange)",
                          fontSize: 9,
                          fontWeight: 600,
                          whiteSpace: "nowrap",
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = "#ea580c";
                          e.currentTarget.style.color = "#fff";
                        }}
                        onMouseLeave={(e) => {
                          if (planMenu?.orderId !== order._id && !isAxisTarget) {
                            e.currentTarget.style.background = "var(--tone-orange-bg)";
                            e.currentTarget.style.color = "var(--tone-orange)";
                          }
                        }}
                      >
                        + Zaplanuj
                      </button>
                      {earliestStageDate && (
                        <button
                          type="button"
                          title="Pokaż na osi"
                          onClick={(e) => { e.stopPropagation(); centerTimelineOn(addDays(earliestStageDate, -5)); }}
                          style={{ background: "transparent", border: "none", cursor: "pointer", fontSize: 10, padding: "1px 3px", color: "var(--text-muted)", fontWeight: 600 }}
                          onMouseEnter={(ev) => (ev.currentTarget.style.color = "#38bdf8")}
                          onMouseLeave={(ev) => (ev.currentTarget.style.color = "var(--text-muted)")}
                        >
                          Pokaż
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Empty state */}
            {filteredOrders.length === 0 && (
              <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", fontSize: 12 }}>
                Brak zleceń w produkcji.
              </div>
            )}
          </div>

          {/* Right Gantt Chart Area */}
          <div
            onMouseDown={handleTimelinePanStart}
            onContextMenu={(e) => {
              if (suppressContextMenuRef.current) {
                e.preventDefault();
                suppressContextMenuRef.current = false;
              }
            }}
            style={{
              flex: 1,
              minHeight: "100%",
              height: "max-content",
              display: "flex",
              flexDirection: "column",
              position: "relative",
              cursor: isPanning ? "grabbing" : marquee ? "crosshair" : "default",
            }}
          >
            
            {/* Timeline Headers */}
            <div style={{ display: "flex", flexDirection: "column", height: 54, borderBottom: "2px solid var(--border-subtle)", background: "var(--bg-surface)", position: "sticky", top: 0, zIndex: 10 }}>
              {/* Row 1: Month Headers */}
              <div style={{ display: "flex", height: 22, borderBottom: "1px solid var(--border-subtle)", background: "var(--bg-base)" }}>
                {monthHeaderGroups.map((m, idx) => (
                  <div
                    key={`month-hdr-${idx}`}
                    style={{
                      width: m.count * dayWidth,
                      flexShrink: 0,
                      borderRight: "1px solid var(--border-subtle)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 11,
                      fontWeight: 700,
                      color: "var(--tone-info)",
                      letterSpacing: "0.5px",
                      textTransform: "uppercase",
                      padding: "0 4px",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap"
                    }}
                  >
                    📅 {m.monthLabel}
                  </div>
                ))}
              </div>

              {/* Row 2: Days Header */}
              <div style={{ display: "flex", height: 32 }}>
                {days.map((day) => (
                    <div
                      key={day.dateStr}
                      style={{
                        width: dayWidth,
                        flexShrink: 0,
                        borderRight: "1px solid var(--border-default)",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        background: "transparent",
                        color: day.isToday ? "var(--tone-info)" : day.isWeekend ? "#475569" : "#94a3b8",
                        position: "relative"
                      }}
                      title={day.dateStr}
                    >
                      <span style={{ fontSize: 9, textTransform: "uppercase", fontWeight: day.isToday ? 700 : 500 }}>{day.label}</span>
                      <span style={{ fontSize: 12, fontWeight: day.isToday ? 700 : 500 }}>{day.dayNum}</span>
                    </div>
                ))}
              </div>
            </div>

            {/* Timeline Grid Rows & Bars */}
            <div style={{ display: "flex", flexDirection: "column", position: "relative" }}>
              
              {/* Today Vertical Line Indicator */}
              {(() => {
                const todayIndex = days.findIndex((d) => d.isToday);
                if (todayIndex !== -1) {
                  return (
                    <div
                      style={{
                        position: "absolute",
                        top: 0,
                        bottom: 0,
                        left: todayIndex * dayWidth + (dayWidth / 2) - 1,
                        width: 2,
                        background: "#38bdf8",
                        boxShadow: "0 0 6px rgba(56, 189, 248, 0.4)",
                        zIndex: 2,
                        pointerEvents: "none",
                      }}
                    />
                  );
                }
                return null;
              })()}

              {/* Rows grouped by client in right grid */}
              {rows.map((row, idx) => {
                if (row.type === "client") {
                  return (
                    <div
                      key={`grid-client-${row.clientName}-${idx}`}
                      style={{
                        height: 28,
                        width: totalTimelineDays * dayWidth,
                        backgroundColor: "var(--bg-surface)",
                        backgroundImage: `repeating-linear-gradient(to right, transparent 0px, transparent ${dayWidth - 1}px, var(--bg-elevated) ${dayWidth - 1}px, var(--bg-elevated) ${dayWidth}px)`,
                        borderTop: idx === 0 ? "none" : "2px solid var(--border-subtle)",
                        borderBottom: "1px solid var(--border-default)",
                        position: "relative",
                      }}
                    />
                  );
                }

                if (row.type === "itemStage") {
                  const itemStage = row.itemStage!;
                  const stageOrder = row.order!;
                  const phases = localItemStagePhases[itemStage._id] ?? {};
                  const isPlanning = itemStageAxisPlan?.stageId === itemStage._id;
                  const planningPhase = isPlanning ? itemStageAxisPlan!.phase : null;

                  type StageBarItem = {
                    phase: StageKind;
                    start: string;
                    end: string;
                    left: number;
                    width: number;
                    lane: number;
                    clusterLanes: number;
                  };
                  const orderedPhaseList: StageKind[] = [
                    "kompletacja",
                    "production",
                    "readyForRelease",
                    "delivery",
                    "assembly",
                  ];
                  const rawStageBars: Array<Omit<StageBarItem, "lane" | "clusterLanes">> = [];
                  for (const pk of orderedPhaseList) {
                    const r = phases[pk];
                    if (!r) continue;
                    if (barMode !== "all" && barMode !== pk) continue;
                    rawStageBars.push({
                      phase: pk,
                      start: r.start,
                      end: r.end,
                      left: getDaysDiff(timelineStart, r.start) * dayWidth,
                      width: Math.max(dayWidth, (getDaysDiff(r.start, r.end) + 1) * dayWidth),
                    });
                  }

                  rawStageBars.sort((a, b) => a.left - b.left);
                  const laneEnds: number[] = [];
                  const stageBarsWithLane: Array<Omit<StageBarItem, "clusterLanes">> = rawStageBars.map((b) => {
                    let lane = 0;
                    while (lane < laneEnds.length && laneEnds[lane] > b.left + 1) {
                      lane++;
                    }
                    laneEnds[lane] = b.left + b.width;
                    return { ...b, lane };
                  });

                  const totalStageLanes = Math.max(1, laneEnds.length);
                  const stageBars: StageBarItem[] = stageBarsWithLane.map((b) => ({
                    ...b,
                    clusterLanes: totalStageLanes,
                  }));

                  const getStageBarTopHeight = (lane: number, clusterLanes: number) => {
                    if (clusterLanes <= 1) return { top: 15, height: 30, radius: 5, fontSize: 10.5 };
                    if (clusterLanes === 2) return { top: 6 + lane * 26, height: 22, radius: 4, fontSize: 9.5 };
                    const step = Math.floor(50 / clusterLanes);
                    return { top: 4 + lane * step, height: Math.max(12, step - 3), radius: 3, fontSize: 9 };
                  };

                  const stageConnectors: Array<{ left: number; top: number; width: number; color: string }> = [];
                  for (let i = 0; i < stageBars.length - 1; i++) {
                    const curr = stageBars[i];
                    const next = stageBars[i + 1];
                    const gapLeft = curr.left + curr.width;
                    const gapWidth = next.left - gapLeft;
                    if (gapWidth > 2) {
                      const gCurr = getStageBarTopHeight(curr.lane, curr.clusterLanes);
                      stageConnectors.push({
                        left: gapLeft,
                        top: gCurr.top + gCurr.height / 2,
                        width: gapWidth,
                        color: STAGE_META[curr.phase].border,
                      });
                    }
                  }

                  const ghostRange =
                    isPlanning && itemStageAxisPlan?.hoverDate
                      ? itemStageAxisPlan.phase === "delivery"
                        ? { start: itemStageAxisPlan.hoverDate, end: itemStageAxisPlan.hoverDate }
                        : itemStageAxisPlan.anchorDate
                          ? {
                              start:
                                itemStageAxisPlan.anchorDate <= itemStageAxisPlan.hoverDate
                                  ? itemStageAxisPlan.anchorDate
                                  : itemStageAxisPlan.hoverDate,
                              end:
                                itemStageAxisPlan.anchorDate <= itemStageAxisPlan.hoverDate
                                  ? itemStageAxisPlan.hoverDate
                                  : itemStageAxisPlan.anchorDate,
                            }
                          : {
                              start: itemStageAxisPlan.hoverDate,
                              end: addDays(itemStageAxisPlan.hoverDate, 4),
                            }
                      : null;

                  const commitStagePhaseRange = (phase: StageKind, range: DateRange) => {
                    setLocalItemStagePhases((prev) => ({
                      ...prev,
                      [itemStage._id]: {
                        ...(prev[itemStage._id] ?? {}),
                        [phase]: range,
                      },
                    }));
                    setItemStageAxisPlan(null);
                    setMutatingItemStageId(itemStage._id);
                    const payload = buildUpdateDatesPayload(itemStage._id, { [phase]: range });
                    void updateItemStageDatesMut(payload)
                      .catch((err) => {
                        toast.error(err instanceof Error ? err.message : "Błąd zapisu terminu fazy");
                      })
                      .finally(() => setMutatingItemStageId(null));
                  };

                  return (
                    <div
                      key={`grid-item-stage-${itemStage._id}`}
                      style={{
                        height: ITEM_STAGE_ROW_HEIGHT,
                        width: totalTimelineDays * dayWidth,
                        borderBottom: "1px solid var(--border-default)",
                        backgroundColor: isPlanning ? "var(--tone-info-bg)" : "var(--bg-nested)",
                        backgroundImage: `repeating-linear-gradient(to right, transparent 0px, transparent ${dayWidth - 1}px, var(--bg-elevated) ${dayWidth - 1}px, var(--bg-elevated) ${dayWidth}px)`,
                        display: "flex",
                        position: "relative",
                        cursor: isPlanning ? "crosshair" : "default",
                      }}
                      onMouseDown={(e) => {
                        if (e.button !== 0 || !isPlanning || !planningPhase) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const dayIdx = Math.max(
                          0,
                          Math.min(totalTimelineDays - 1, Math.floor((e.clientX - rect.left) / dayWidth))
                        );
                        const clickedDate = addDays(timelineStart, dayIdx);
                        if (planningPhase === "delivery") {
                          commitStagePhaseRange("delivery", { start: clickedDate, end: clickedDate });
                          return;
                        }
                        setItemStageAxisPlan((prev) =>
                          prev && prev.stageId === itemStage._id
                            ? { ...prev, anchorDate: clickedDate, hoverDate: clickedDate, isDragging: true }
                            : prev
                        );
                      }}
                      onMouseMove={(e) => {
                        if (!isPlanning) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const dayIdx = Math.max(
                          0,
                          Math.min(totalTimelineDays - 1, Math.floor((e.clientX - rect.left) / dayWidth))
                        );
                        const hoverDate = addDays(timelineStart, dayIdx);
                        setItemStageAxisPlan((prev) =>
                          prev && prev.stageId === itemStage._id && prev.hoverDate !== hoverDate
                            ? { ...prev, hoverDate }
                            : prev
                        );
                      }}
                      onMouseUp={() => {
                        if (isPlanning && planningPhase && itemStageAxisPlan?.isDragging && itemStageAxisPlan.anchorDate && itemStageAxisPlan.hoverDate) {
                          const start =
                            itemStageAxisPlan.anchorDate <= itemStageAxisPlan.hoverDate
                              ? itemStageAxisPlan.anchorDate
                              : itemStageAxisPlan.hoverDate;
                          const end =
                            itemStageAxisPlan.anchorDate <= itemStageAxisPlan.hoverDate
                              ? itemStageAxisPlan.hoverDate
                              : itemStageAxisPlan.anchorDate;
                          commitStagePhaseRange(planningPhase, { start, end });
                        }
                      }}
                    >
                      {stageConnectors.map((conn, cIdx) => (
                        <div
                          key={`item-stage-conn-${cIdx}`}
                          style={{
                            position: "absolute",
                            left: conn.left,
                            top: conn.top,
                            width: conn.width,
                            height: 2,
                            borderBottom: `2px dashed ${conn.color}`,
                            opacity: 0.65,
                            pointerEvents: "none",
                            zIndex: 1,
                          }}
                        />
                      ))}

                      {ghostRange && planningPhase && (
                        <div
                          style={{
                            position: "absolute",
                            left: getDaysDiff(timelineStart, ghostRange.start) * dayWidth,
                            width: (getDaysDiff(ghostRange.start, ghostRange.end) + 1) * dayWidth,
                            top: 15,
                            height: 30,
                            borderRadius: 5,
                            background: STAGE_META[planningPhase].gradient,
                            border: "2px dashed #ffffff",
                            opacity: 0.85,
                            display: "flex",
                            alignItems: "center",
                            padding: "0 8px",
                            color: STAGE_META[planningPhase].barTextColor || "#ffffff",
                            fontSize: 10.5,
                            fontWeight: 700,
                            pointerEvents: "none",
                            zIndex: 7,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                          }}
                        >
                          {STAGE_META[planningPhase].label}: {formatShortDayMonth(ghostRange.start)}
                          {planningPhase !== "delivery" ? `–${formatShortDayMonth(ghostRange.end)}` : ""}
                        </div>
                      )}

                      {stageBars.map((bar) => {
                        const meta = STAGE_META[bar.phase];
                        const geom = getStageBarTopHeight(bar.lane, bar.clusterLanes);
                        const isSingle = Boolean(meta.isSingleDay);
                        const isDraggingThis =
                          itemStageDrag?.stageId === itemStage._id && itemStageDrag.phase === bar.phase;
                        const rangeForBar: DateRange = { start: bar.start, end: bar.end };

                        return (
                          <div
                            key={`item-stage-bar-${bar.phase}`}
                            data-item-stage-bar="1"
                            title={
                              bar.phase === "kompletacja"
                                ? "Kliknij, aby otworzyć elementy kompletacji etapu"
                                : bar.phase === "production"
                                  ? "Kliknij, aby oznaczyć wyprodukowane pozycje etapu"
                                  : bar.phase === "assembly"
                                    ? "Kliknij, aby otworzyć checklistę przygotowania na montaż"
                                    : undefined
                            }
                            onMouseDown={(e) => {
                              if (e.button !== 0 || isPlanning) return;
                              e.stopPropagation();
                              setHoveredItemStage(null);
                              if (
                                bar.phase === "kompletacja" ||
                                bar.phase === "production" ||
                                bar.phase === "assembly"
                              ) {
                                kompletacjaClickRef.current = {
                                  x: e.clientX,
                                  y: e.clientY,
                                  phase: bar.phase,
                                };
                              } else {
                                kompletacjaClickRef.current = null;
                              }
                              setItemStageDrag({
                                stageId: itemStage._id,
                                phase: bar.phase,
                                mode: "move",
                                startX: e.clientX,
                                initialRange: rangeForBar,
                              });
                            }}
                            onMouseUp={(e) => {
                              if (
                                (bar.phase === "kompletacja" ||
                                  bar.phase === "production" ||
                                  bar.phase === "assembly") &&
                                kompletacjaClickRef.current &&
                                kompletacjaClickRef.current.phase === bar.phase
                              ) {
                                const dx = Math.abs(e.clientX - kompletacjaClickRef.current.x);
                                const dy = Math.abs(e.clientY - kompletacjaClickRef.current.y);
                                const clickedPhase = kompletacjaClickRef.current.phase;
                                kompletacjaClickRef.current = null;
                                if (dx < 4 && dy < 4) {
                                  setHoveredItemStage(null);
                                  if (clickedPhase === "kompletacja") {
                                    setKompletacjaDrawer({ stage: itemStage, order: stageOrder });
                                  } else if (clickedPhase === "production") {
                                    setProductionDrawer({ stage: itemStage, order: stageOrder });
                                  } else {
                                    setAssemblyDrawer({ stage: itemStage, order: stageOrder });
                                  }
                                }
                              }
                            }}
                            onMouseEnter={(e) => {
                              if (itemStageDrag || isPlanning || editingTooltipPhaseRef.current) return;
                              if (itemStageCloseTimeoutRef.current) {
                                clearTimeout(itemStageCloseTimeoutRef.current);
                              }
                              setHoveredItemStage({
                                stage: itemStage,
                                order: stageOrder,
                                activePhase: bar.phase,
                                rect: e.currentTarget.getBoundingClientRect(),
                              });
                            }}
                            onMouseLeave={() => {
                              itemStageCloseTimeoutRef.current = setTimeout(() => {
                                if (!editingTooltipPhaseRef.current) {
                                  setHoveredItemStage(null);
                                }
                              }, 220);
                            }}
                            style={{
                              position: "absolute",
                              left: bar.left,
                              width: bar.width,
                              top: geom.top,
                              height: geom.height,
                              borderRadius: geom.radius,
                              background: meta.gradient,
                              boxShadow: meta.shadow,
                              opacity: isPlanning && planningPhase === bar.phase ? 0.25 : 1,
                              display: "flex",
                              alignItems: "center",
                              padding: isSingle ? "0 4px" : "0 7px",
                              color: meta.barTextColor || "#ffffff",
                              fontSize: geom.fontSize,
                              fontWeight: 700,
                              cursor: isPlanning ? "crosshair" : isDraggingThis ? "grabbing" : "grab",
                              pointerEvents: isPlanning ? "none" : "auto",
                              zIndex: 4,
                              userSelect: "none",
                              overflow: "hidden",
                              transition: isDraggingThis ? "none" : "left 0.1s, width 0.1s",
                            }}
                          >
                            {!isSingle && (
                              <div
                                onMouseDown={(e) => {
                                  e.stopPropagation();
                                  setHoveredItemStage(null);
                                  setItemStageDrag({
                                    stageId: itemStage._id,
                                    phase: bar.phase,
                                    mode: "resize-start",
                                    startX: e.clientX,
                                    initialRange: rangeForBar,
                                  });
                                }}
                                style={{
                                  position: "absolute",
                                  left: 0,
                                  top: 0,
                                  bottom: 0,
                                  width: 7,
                                  cursor: "ew-resize",
                                }}
                              />
                            )}
                            <span
                              style={{
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                pointerEvents: "none",
                              }}
                            >
                              {(() => {
                                const useFull = bar.width >= 90;
                                const baseLabel = useFull ? meta.label : meta.shortLabel;
                                if (bar.phase === "kompletacja") {
                                  const sum = kompletacjaSummary[itemStage._id];
                                  if (sum && sum.total > 0) {
                                    return `${baseLabel} ${sum.ready}/${sum.total}`;
                                  }
                                }
                                if (bar.phase === "production") {
                                  const prog = getStageProductionProgress(itemStage);
                                  if (prog.total > 0) {
                                    return `${baseLabel} ${prog.produced}/${prog.total}`;
                                  }
                                }
                                if (bar.phase === "assembly") {
                                  const sum = assemblyChecklistSummary[itemStage._id];
                                  if (sum && sum.total > 0) {
                                    return `${baseLabel} ${sum.checked}/${sum.total}`;
                                  }
                                }
                                return baseLabel;
                              })()}
                            </span>
                            {bar.phase === "production" && (() => {
                              const prog = getStageProductionProgress(itemStage);
                              return renderStageBarProgressStrip(prog.produced, prog.total);
                            })()}
                            {bar.phase === "assembly" && (() => {
                              const sum = assemblyChecklistSummary[itemStage._id];
                              return sum ? renderStageBarProgressStrip(sum.checked, sum.total) : null;
                            })()}
                            {!isSingle && (
                              <div
                                onMouseDown={(e) => {
                                  e.stopPropagation();
                                  setHoveredItemStage(null);
                                  setItemStageDrag({
                                    stageId: itemStage._id,
                                    phase: bar.phase,
                                    mode: "resize-end",
                                    startX: e.clientX,
                                    initialRange: rangeForBar,
                                  });
                                }}
                                style={{
                                  position: "absolute",
                                  right: 0,
                                  top: 0,
                                  bottom: 0,
                                  width: 7,
                                  cursor: "ew-resize",
                                }}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                }

                const order = row.order!;
                const kompDates = localKompletacjaDates[order._id];
                const prodDates = localDates[order._id];
                const asmDates = localAssemblyDates[order._id];
                const delivDate = localDeliveryDates[order._id];

                const isAxisTarget = axisPlan?.orderId === order._id;
                const isAxisOther = Boolean(axisPlan && axisPlan.orderId !== order._id);
                const isSelectionTarget = activeStageSelection?.orderId === order._id;

                // Collect visible stage bars for this order
                type VisibleBar = {
                  stage: StageKind;
                  start: string;
                  end: string;
                  left: number;
                  width: number;
                  lane: number;
                };
                const rawBars: Omit<VisibleBar, "lane">[] = [];
                if (kompDates && (barMode === "all" || barMode === "kompletacja")) {
                  rawBars.push({
                    stage: "kompletacja",
                    start: kompDates.start,
                    end: kompDates.end,
                    left: getDaysDiff(timelineStart, kompDates.start) * dayWidth,
                    width: (getDaysDiff(kompDates.start, kompDates.end) + 1) * dayWidth,
                  });
                }
                if (prodDates && (barMode === "all" || barMode === "production")) {
                  rawBars.push({
                    stage: "production",
                    start: prodDates.start,
                    end: prodDates.end,
                    left: getDaysDiff(timelineStart, prodDates.start) * dayWidth,
                    width: (getDaysDiff(prodDates.start, prodDates.end) + 1) * dayWidth,
                  });
                }
                const readyDates = localReadyDates[order._id];
                if (readyDates && (barMode === "all" || barMode === "readyForRelease")) {
                  rawBars.push({
                    stage: "readyForRelease",
                    start: readyDates.start,
                    end: readyDates.end,
                    left: getDaysDiff(timelineStart, readyDates.start) * dayWidth,
                    width: (getDaysDiff(readyDates.start, readyDates.end) + 1) * dayWidth,
                  });
                }
                if (delivDate && (barMode === "all" || barMode === "delivery")) {
                  rawBars.push({
                    stage: "delivery",
                    start: delivDate,
                    end: delivDate,
                    left: getDaysDiff(timelineStart, delivDate) * dayWidth,
                    width: dayWidth,
                  });
                }
                if (asmDates && (barMode === "all" || barMode === "assembly")) {
                  rawBars.push({
                    stage: "assembly",
                    start: asmDates.start,
                    end: asmDates.end,
                    left: getDaysDiff(timelineStart, asmDates.start) * dayWidth,
                    width: (getDaysDiff(asmDates.start, asmDates.end) + 1) * dayWidth,
                  });
                }

                // Sort chronologically first, then assign vertical lanes only where dates actually overlap
                const sortedRawBars = [...rawBars].sort((a, b) =>
                  a.start !== b.start ? a.start.localeCompare(b.start) : a.end.localeCompare(b.end),
                );

                // Group into connected overlap clusters so non-overlapping bars always stay dead-center!
                const visibleBars: Array<VisibleBar & { clusterLanes: number }> = [];
                let clusterStartIdx = 0;
                while (clusterStartIdx < sortedRawBars.length) {
                  let clusterMaxEnd = sortedRawBars[clusterStartIdx].end;
                  let clusterEndIdx = clusterStartIdx + 1;
                  while (
                    clusterEndIdx < sortedRawBars.length &&
                    sortedRawBars[clusterEndIdx].start <= clusterMaxEnd
                  ) {
                    if (sortedRawBars[clusterEndIdx].end > clusterMaxEnd) {
                      clusterMaxEnd = sortedRawBars[clusterEndIdx].end;
                    }
                    clusterEndIdx++;
                  }

                  const clusterSlice = sortedRawBars.slice(clusterStartIdx, clusterEndIdx);
                  const clusterLaneEnds: string[] = [];
                  const assigned = clusterSlice.map((b) => {
                    let laneIdx = clusterLaneEnds.findIndex((lastEnd) => lastEnd < b.start);
                    if (laneIdx === -1) {
                      laneIdx = clusterLaneEnds.length;
                      clusterLaneEnds.push(b.end);
                    } else {
                      clusterLaneEnds[laneIdx] = b.end;
                    }
                    return { ...b, lane: laneIdx };
                  });

                  const clusterLanes = Math.max(1, clusterLaneEnds.length);
                  for (const item of assigned) {
                    visibleBars.push({ ...item, clusterLanes });
                  }
                  clusterStartIdx = clusterEndIdx;
                }

                const getBarGeometry = (lane: number, clusterLanes: number) => {
                  if (clusterLanes === 1) {
                    const height = 26;
                    return { top: Math.round((rowHeight - height) / 2), height, fontSize: 10, radius: 4 };
                  }
                  if (clusterLanes === 2) {
                    const height = 20;
                    const gap = 4;
                    const totalH = 2 * height + gap;
                    const startTop = Math.round((rowHeight - totalH) / 2);
                    return { top: startTop + lane * (height + gap), height, fontSize: 9.5, radius: 3 };
                  }
                  const gap = 2;
                  const height = Math.max(11, Math.floor((rowHeight - 6 - (clusterLanes - 1) * gap) / clusterLanes));
                  const totalH = clusterLanes * height + (clusterLanes - 1) * gap;
                  const startTop = Math.round((rowHeight - totalH) / 2);
                  return { top: startTop + lane * (height + gap), height, fontSize: 8.5, radius: 3 };
                };

                // Connectors between consecutive non-overlapping bars/clusters when barMode === "all"
                const connectors: Array<{ left: number; width: number; top: number; color: string }> = [];
                if (barMode === "all" && visibleBars.length > 1) {
                  const centerTop = Math.round(rowHeight / 2) - 1;
                  for (let i = 0; i < visibleBars.length - 1; i++) {
                    const curr = visibleBars[i];
                    const next = visibleBars[i + 1];
                    const endX = curr.left + curr.width;
                    if (next.left > endX) {
                      connectors.push({
                        left: endX,
                        width: next.left - endX,
                        top: centerTop,
                        color: STAGE_META[next.stage].border,
                      });
                    }
                  }
                }

                // Live preview ("ghost bar") when axisPlan targets this row
                let ghostPreview: { left: number; width: number; label: string; stage: StageKind } | null = null;
                if (isAxisTarget && axisPlan && (axisPlan.anchorDate || axisPlan.hoverDate)) {
                  const d1 = axisPlan.anchorDate ?? axisPlan.hoverDate!;
                  const d2 = axisPlan.stage === "delivery" ? d1 : (axisPlan.hoverDate ?? d1);
                  const pStart = d1 <= d2 ? d1 : d2;
                  const pEnd = d1 <= d2 ? d2 : d1;
                  const daysCount = getDaysDiff(pStart, pEnd) + 1;
                  ghostPreview = {
                    stage: axisPlan.stage,
                    left: getDaysDiff(timelineStart, pStart) * dayWidth,
                    width: daysCount * dayWidth,
                    label:
                      axisPlan.stage === "delivery"
                        ? `Odbiór: ${formatShortDayMonth(pStart)}`
                        : `${STAGE_META[axisPlan.stage].label}: ${formatShortDayMonth(pStart)} – ${formatShortDayMonth(pEnd)} (${daysCount}d)`,
                  };
                }

                return (
                  <div
                    key={`grid-row-${order._id}`}
                    onMouseDown={(e) => handleOrderRowMarqueeStart(e, order._id)}
                    style={{
                      height: rowHeight,
                      borderBottom: "1px solid var(--border-default)",
                      boxShadow: isAxisTarget
                        ? `inset 0 0 0 1px ${STAGE_META[axisPlan!.stage].border}`
                        : isSelectionTarget
                          ? "inset 0 0 0 1px rgba(56, 189, 248, 0.35)"
                          : undefined,
                      display: "flex",
                      position: "relative",
                      width: totalTimelineDays * dayWidth,
                      backgroundColor: isAxisTarget
                        ? "rgba(56, 189, 248, 0.05)"
                        : isSelectionTarget
                          ? "rgba(56, 189, 248, 0.035)"
                          : "var(--bg-base)",
                      backgroundImage: isAxisTarget
                        ? undefined
                        : `repeating-linear-gradient(to right, transparent 0px, transparent ${dayWidth - 1}px, var(--bg-elevated) ${dayWidth - 1}px, var(--bg-elevated) ${dayWidth}px)`,
                      opacity: isAxisOther ? 0.35 : 1,
                      overflow: "hidden",
                      transition: "opacity 0.15s, background 0.15s",
                    }}
                  >
                    {/* Background day columns (rendered as DOM only when axisPlan targets this row) */}
                    {isAxisTarget && days.map((day) => (
                      <div
                        key={day.dateStr}
                        data-gantt-interactive={isAxisTarget ? "true" : undefined}
                        onMouseEnter={
                          isAxisTarget
                            ? () =>
                                setAxisPlan((prev) =>
                                  prev && prev.orderId === order._id
                                    ? { ...prev, hoverDate: day.dateStr }
                                    : prev,
                                )
                            : undefined
                        }
                        onMouseDown={
                          isAxisTarget
                            ? (e) => {
                                if (e.button !== 0 || !axisPlan) return;
                                e.preventDefault();
                                e.stopPropagation();
                                if (axisPlan.stage === "delivery") {
                                  const { orderId, stage } = axisPlan;
                                  setAxisPlan(null);
                                  void commitStageDates(orderId, stage, day.dateStr, day.dateStr);
                                  return;
                                }
                                if (!axisPlan.anchorDate) {
                                  axisPointerRef.current = { clientX: e.clientX, clientY: e.clientY };
                                  axisDragStartXRef.current = e.clientX;
                                  setAxisPlan({
                                    ...axisPlan,
                                    anchorDate: day.dateStr,
                                    hoverDate: day.dateStr,
                                    isDragging: true,
                                  });
                                } else {
                                  const { orderId, stage, anchorDate } = axisPlan;
                                  setAxisPlan(null);
                                  void commitStageDates(orderId, stage, anchorDate, day.dateStr);
                                }
                              }
                            : undefined
                        }
                        style={{
                          width: dayWidth,
                          height: "100%",
                          flexShrink: 0,
                          borderRight: day.isWeekend ? "1px solid var(--border-default)" : "1px solid var(--bg-surface)",
                          background: day.isWeekend ? "rgba(255,255,255,0.015)" : "transparent",
                          cursor: isAxisTarget ? "crosshair" : undefined,
                          pointerEvents: isAxisTarget ? "auto" : "none",
                        }}
                      />
                    ))}

                    {/* Connectors between consecutive stages */}
                    {connectors.map((conn, cIdx) => (
                      <div
                        key={`conn-${cIdx}`}
                        style={{
                          position: "absolute",
                          left: conn.left,
                          top: conn.top,
                          width: conn.width,
                          height: 2,
                          borderBottom: `2px dashed ${conn.color}`,
                          opacity: 0.7,
                          pointerEvents: "none",
                          zIndex: 1,
                        }}
                      />
                    ))}

                    {/* Stage bars (Kompletacja, Produkcja, Odbiór, Montaż) */}
                    {visibleBars.map((bar) => {
                      const meta = STAGE_META[bar.stage];
                      const geom = getBarGeometry(bar.lane, bar.clusterLanes);
                      const isSelectedBar =
                        isSelectionTarget && Boolean(activeStageSelection?.stages.includes(bar.stage));
                      const isDraggingThis =
                        stageDrag?.orderId === order._id && Boolean(stageDrag.initialRanges[bar.stage]);
                      const isMutatingThis =
                        mutatingStages?.orderId === order._id && mutatingStages.stages.includes(bar.stage);
                      const isSingle = Boolean(meta.isSingleDay);

                      return (
                        <div
                          key={`bar-${bar.stage}`}
                          data-gantt-interactive="true"
                          data-marquee-stage={bar.stage}
                          aria-selected={isSelectedBar}
                          style={{
                            position: "absolute",
                            left: bar.left,
                            width: bar.width,
                            height: geom.height,
                            top: geom.top,
                            borderRadius: geom.radius,
                            background: meta.gradient,
                            boxShadow: isSelectedBar
                              ? "0 0 0 2px #ffffff, 0 0 12px rgba(56, 189, 248, 0.75)"
                              : order.groupId && activeGroupId === order.groupId
                                ? "0 0 0 2px #58a6ff, 0 0 14px rgba(88, 166, 255, 0.55)"
                                : meta.shadow,
                            opacity:
                              isAxisTarget && axisPlan?.stage === bar.stage
                                ? 0.25
                                : activeGroupId && order.groupId !== activeGroupId
                                  ? 0.35
                                  : 1,
                            display: "flex",
                            alignItems: "center",
                            padding: isSingle ? "0 4px" : "0 7px",
                            color: meta.barTextColor || "white",
                            fontSize: geom.fontSize,
                            fontWeight: 700,
                            cursor: isAxisTarget ? "crosshair" : "grab",
                            pointerEvents: isAxisTarget ? "none" : "auto",
                            userSelect: "none",
                            zIndex: isSelectedBar
                              ? 6
                              : order.groupId && activeGroupId === order.groupId
                                ? 5
                                : 2,
                            transition: isDraggingThis
                              ? "none"
                              : "left 0.1s, width 0.1s, opacity 0.15s, box-shadow 0.15s",
                            overflow: "hidden",
                          }}
                          onMouseDown={(e) => handleStageBarMouseDown(e, bar.stage, "move", order._id)}
                          onMouseEnter={(e) => {
                            if (!axisPlan && !stageDrag) {
                              openBarTooltip(e.currentTarget.getBoundingClientRect(), order, bar.stage);
                            }
                          }}
                          onMouseLeave={() => {
                            closeTimeoutRef.current = setTimeout(() => {
                              setHoveredOrder(null);
                              setHoveredType(null);
                              setTooltipPos(null);
                            }, 250);
                          }}
                        >
                          {!isSingle && (
                            <div
                              style={{
                                position: "absolute",
                                left: 0,
                                top: 0,
                                bottom: 0,
                                width: 6,
                                cursor: "ew-resize",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                              onMouseDown={(e) => {
                                e.stopPropagation();
                                handleStageBarMouseDown(e, bar.stage, "resize-start", order._id);
                              }}
                            >
                              <div style={{ width: 2, height: 8, background: "rgba(255,255,255,0.4)", borderRadius: 1 }} />
                            </div>
                          )}
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: 5,
                              overflow: "hidden",
                              whiteSpace: "nowrap",
                              flex: 1,
                              minWidth: 0,
                              pointerEvents: "none",
                            }}
                          >
                            {isMutatingThis ? (
                              "⏳"
                            ) : isSingle ? (
                              <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: "0.03em" }}>
                                ODBIÓR
                              </span>
                            ) : bar.width < 130 ? (
                              <>
                                {isSelectedBar && bar.width >= 60 && (
                                  <Check size={10} strokeWidth={3} style={{ flexShrink: 0 }} />
                                )}
                                <span
                                  style={{
                                    fontSize: 9.5,
                                    fontWeight: 800,
                                    letterSpacing: "0.03em",
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                  }}
                                >
                                  {meta.label.toUpperCase()}
                                </span>
                              </>
                            ) : (
                              <>
                                {isSelectedBar && (
                                  <Check size={11} strokeWidth={3} style={{ flexShrink: 0 }} />
                                )}
                                <span
                                  style={{
                                    padding: "1px 5px",
                                    borderRadius: 3,
                                    fontSize: 8.5,
                                    fontWeight: 800,
                                    letterSpacing: "0.04em",
                                    background: meta.barTextColor
                                      ? "rgba(0, 0, 0, 0.16)"
                                      : "rgba(0, 0, 0, 0.28)",
                                    flexShrink: 0,
                                  }}
                                >
                                  {meta.label.toUpperCase()}
                                </span>
                                <span
                                  style={{
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {order.customLabel || order.orderNumber}
                                </span>
                              </>
                            )}
                          </span>
                          {!isSingle && (
                            <div
                              style={{
                                position: "absolute",
                                right: 0,
                                top: 0,
                                bottom: 0,
                                width: 6,
                                cursor: "ew-resize",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                              onMouseDown={(e) => {
                                e.stopPropagation();
                                handleStageBarMouseDown(e, bar.stage, "resize-end", order._id);
                              }}
                            >
                              <div style={{ width: 2, height: 8, background: "rgba(255,255,255,0.4)", borderRadius: 1 }} />
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Collapsed item stages markers (first stage start & last stage start/end) */}
                    {Boolean(collapsedOrderStages[order._id]) && (() => {
                      const orderStages = stagesByOrder.get(order._id) ?? [];
                      const stageBounds: Array<{ name: string; color: string; minStart: string; maxEnd: string }> = [];
                      for (const st of orderStages) {
                        const ph = localItemStagePhases[st._id] ?? {};
                        const ranges = Object.values(ph).filter((r): r is DateRange => Boolean(r));
                        if (ranges.length === 0) continue;
                        let minStart = ranges[0].start;
                        let maxEnd = ranges[0].end;
                        for (const r of ranges) {
                          if (r.start < minStart) minStart = r.start;
                          if (r.end > maxEnd) maxEnd = r.end;
                        }
                        stageBounds.push({
                          name: st.name,
                          color: st.color || "var(--tone-info)",
                          minStart,
                          maxEnd,
                        });
                      }
                      if (stageBounds.length === 0) return null;

                      const sortedByStart = [...stageBounds].sort((a, b) => a.minStart.localeCompare(b.minStart));
                      const firstStage = sortedByStart[0];
                      const lastStage = sortedByStart[sortedByStart.length - 1];

                      const firstLeft = getDaysDiff(timelineStart, firstStage.minStart) * dayWidth;
                      const lastLeft = getDaysDiff(timelineStart, lastStage.minStart) * dayWidth;
                      const sameStart = firstStage.minStart === lastStage.minStart;

                      return (
                        <>
                          {!sameStart && (
                            <div
                              style={{
                                position: "absolute",
                                left: firstLeft + 4,
                                width: Math.max(2, lastLeft - firstLeft),
                                bottom: 4,
                                height: 2,
                                background: "linear-gradient(90deg, rgba(52, 211, 153, 0.75) 0%, rgba(251, 146, 60, 0.75) 100%)",
                                pointerEvents: "none",
                                zIndex: 4,
                              }}
                            />
                          )}

                          {/* First stage start marker */}
                          <div
                            title={`Start pierwszego etapu (${firstStage.name}): ${formatTooltipDate(firstStage.minStart)}`}
                            style={{
                              position: "absolute",
                              left: firstLeft,
                              top: 0,
                              bottom: 0,
                              width: 2,
                              background: "#34d399",
                              zIndex: 6,
                              pointerEvents: "auto",
                            }}
                          >
                            <div
                              style={{
                                position: "absolute",
                                bottom: 2,
                                left: -4,
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 3,
                                background: "#064e3b",
                                border: "1px solid #34d399",
                                color: "#a7f3d0",
                                borderRadius: 999,
                                padding: "0 5px",
                                fontSize: 9,
                                fontWeight: 700,
                                whiteSpace: "nowrap",
                                lineHeight: "14px",
                                boxShadow: "0 1px 4px rgba(0,0,0,0.45)",
                              }}
                            >
                              <span>◆</span>
                              <span>
                                {sameStart
                                  ? `Etapy: ${formatShortDayMonth(firstStage.minStart)}`
                                  : `1. etap: ${formatShortDayMonth(firstStage.minStart)}`}
                              </span>
                            </div>
                          </div>

                          {/* Last stage start marker */}
                          {!sameStart && (
                            <div
                              title={`Start ostatniego etapu (${lastStage.name}): ${formatTooltipDate(lastStage.minStart)} (koniec: ${formatTooltipDate(lastStage.maxEnd)})`}
                              style={{
                                position: "absolute",
                                left: lastLeft,
                                top: 0,
                                bottom: 0,
                                width: 2,
                                background: "#fb923c",
                                zIndex: 6,
                                pointerEvents: "auto",
                              }}
                            >
                              <div
                                style={{
                                  position: "absolute",
                                  bottom: 2,
                                  left: -4,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 3,
                                  background: "#7c2d12",
                                  border: "1px solid #fb923c",
                                  color: "#fed7aa",
                                  borderRadius: 999,
                                  padding: "0 5px",
                                  fontSize: 9,
                                  fontWeight: 700,
                                  whiteSpace: "nowrap",
                                  lineHeight: "14px",
                                  boxShadow: "0 1px 4px rgba(0,0,0,0.45)",
                                }}
                              >
                                <span>◆</span>
                                <span>Ost. etap: {formatShortDayMonth(lastStage.minStart)}</span>
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}

                    {/* Ghost preview bar during axis date selection */}
                    {ghostPreview && (
                      <div
                        style={{
                          position: "absolute",
                          left: ghostPreview.left,
                          width: ghostPreview.width,
                          top: 14,
                          height: 30,
                          borderRadius: 5,
                          background: STAGE_META[ghostPreview.stage].gradient,
                          border: "2px dashed #ffffff",
                          boxShadow: `0 0 14px ${STAGE_META[ghostPreview.stage].border}`,
                          opacity: 0.9,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: "0 8px",
                          color: STAGE_META[ghostPreview.stage].barTextColor || "#ffffff",
                          fontSize: 10.5,
                          fontWeight: 700,
                          pointerEvents: "none",
                          zIndex: 8,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {ghostPreview.label}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

          </div>

        </div>

      </div>

      {/* Item Stage Plan Menu (5 phases) */}
      {itemStagePlanMenu && (() => {
        const phases = localItemStagePhases[itemStagePlanMenu.stageId] ?? {};
        const menuPhases: StageKind[] = [
          "kompletacja",
          "production",
          "readyForRelease",
          "assembly",
          "delivery",
        ];
        const todayFallback = localDateStr(new Date());
        return (
          <div
            data-item-stage-plan-menu="1"
            style={{
              position: "fixed",
              left: itemStagePlanMenu.x,
              top: itemStagePlanMenu.y,
              width: 300,
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              boxShadow: "0 12px 32px rgba(0, 0, 0, 0.55)",
              padding: 6,
              zIndex: 1300,
              color: "var(--text-primary)",
              fontSize: 12,
              display: "flex",
              flexDirection: "column",
              gap: 2,
            }}
          >
            <div style={{ padding: "4px 8px 6px", fontSize: 10.5, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.04em", borderBottom: "1px solid var(--border-default)", marginBottom: 2 }}>
              Zaplanuj fazę: {itemStagePlanMenu.name}
            </div>
            {menuPhases.map((pk) => {
              const meta = STAGE_META[pk];
              const existing = phases[pk];
              const isEditingThis = itemStageMenuDateEdit?.phase === pk;
              return (
                <div
                  key={pk}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    borderRadius: 6,
                    background: isEditingThis ? "var(--overlay-subtle)" : "transparent",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 6,
                      padding: "6px 8px",
                      borderRadius: 6,
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
                      <span
                        style={{
                          width: 9,
                          height: 9,
                          borderRadius: meta.isSingleDay ? "50%" : 2,
                          background: meta.border,
                          flexShrink: 0,
                        }}
                      />
                      <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-primary)", whiteSpace: "nowrap" }}>
                        {meta.label}
                      </span>
                    </span>
                    {existing && (
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: 500,
                          fontFamily: "var(--mono)",
                          color: meta.color,
                          whiteSpace: "nowrap",
                          flexShrink: 0,
                        }}
                      >
                        {pk === "delivery"
                          ? formatShortDayMonth(existing.start)
                          : `${formatShortDayMonth(existing.start)} – ${formatShortDayMonth(existing.end)}`}
                      </span>
                    )}
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 3, flexShrink: 0 }}>
                      <button
                        type="button"
                        title={`Wskaż termin na osi (${meta.label})`}
                        onClick={() => {
                          setItemStageAxisPlan({
                            stageId: itemStagePlanMenu.stageId,
                            orderId: itemStagePlanMenu.orderId,
                            name: itemStagePlanMenu.name,
                            phase: pk,
                            anchorDate: null,
                            hoverDate: null,
                            isDragging: false,
                          });
                          setItemStageMenuDateEdit(null);
                          setItemStagePlanMenu(null);
                        }}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          width: 24,
                          height: 24,
                          borderRadius: 5,
                          border: "1px solid var(--overlay-border)",
                          background: "var(--overlay-subtle)",
                          color: "var(--text-muted)",
                          cursor: "pointer",
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = "rgba(56, 139, 253, 0.16)";
                          e.currentTarget.style.borderColor = "rgba(56, 139, 253, 0.4)";
                          e.currentTarget.style.color = "#79c0ff";
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = "var(--overlay-subtle)";
                          e.currentTarget.style.borderColor = "var(--overlay-border)";
                          e.currentTarget.style.color = "var(--text-muted)";
                        }}
                      >
                        <Crosshair size={13} />
                      </button>
                      <button
                        type="button"
                        title={`Ustaw czas ręcznie (${meta.label})`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isEditingThis) {
                            setItemStageMenuDateEdit(null);
                          } else {
                            setItemStageMenuDateEdit({
                              phase: pk,
                              start: existing?.start || todayFallback,
                              end: existing?.end || existing?.start || todayFallback,
                            });
                          }
                        }}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          width: 24,
                          height: 24,
                          borderRadius: 5,
                          border: `1px solid ${
                            isEditingThis ? "rgba(56, 139, 253, 0.45)" : "rgba(255, 255, 255, 0.08)"
                          }`,
                          background: isEditingThis
                            ? "rgba(56, 139, 253, 0.18)"
                            : "rgba(255, 255, 255, 0.03)",
                          color: isEditingThis ? "#79c0ff" : "var(--text-muted)",
                          cursor: "pointer",
                        }}
                        onMouseEnter={(e) => {
                          if (!isEditingThis) {
                            e.currentTarget.style.background = "rgba(56, 139, 253, 0.16)";
                            e.currentTarget.style.borderColor = "rgba(56, 139, 253, 0.4)";
                            e.currentTarget.style.color = "#79c0ff";
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (!isEditingThis) {
                            e.currentTarget.style.background = "var(--overlay-subtle)";
                            e.currentTarget.style.borderColor = "var(--overlay-border)";
                            e.currentTarget.style.color = "var(--text-muted)";
                          }
                        }}
                      >
                        <Calendar size={13} />
                      </button>
                      {existing && (
                        <button
                          type="button"
                          title={`Wyczyść fazę ${meta.label}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            clearItemStagePhase(itemStagePlanMenu.stageId, pk);
                            setItemStageMenuDateEdit(null);
                          }}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            width: 24,
                            height: 24,
                            borderRadius: 5,
                            border: "none",
                            background: "transparent",
                            color: "var(--text-muted)",
                            fontSize: 12,
                            cursor: "pointer",
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.background = "rgba(248, 81, 73, 0.14)";
                            e.currentTarget.style.color = "#f85149";
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.background = "transparent";
                            e.currentTarget.style.color = "var(--text-muted)";
                          }}
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                  {isEditingThis && itemStageMenuDateEdit && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        padding: "6px 8px 8px",
                        borderTop: "1px solid var(--overlay-border)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <label
                          style={{
                            flex: 1,
                            display: "flex",
                            flexDirection: "column",
                            gap: 2,
                            fontSize: 10,
                            color: "var(--text-muted)",
                          }}
                        >
                          <span>{meta.isSingleDay ? "Data" : "Od"}</span>
                          <input
                            type="date"
                            value={itemStageMenuDateEdit.start}
                            onClick={(e) => {
                              try {
                                (e.currentTarget as HTMLInputElement).showPicker?.();
                              } catch {}
                            }}
                            onChange={(e) => {
                              const v = e.target.value;
                              setItemStageMenuDateEdit((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      start: v,
                                      end:
                                        meta.isSingleDay || (prev.end && v && prev.end < v)
                                          ? v
                                          : prev.end,
                                    }
                                  : null
                              );
                            }}
                            style={{
                              width: "100%",
                              background: "var(--bg-base)",
                              border: "1px solid var(--border-subtle)",
                              color: "var(--text-primary)",
                              borderRadius: 5,
                              padding: "3px 6px",
                              fontSize: 11.5,
                              
                              cursor: "pointer",
                            }}
                          />
                        </label>
                        {!meta.isSingleDay && (
                          <label
                            style={{
                              flex: 1,
                              display: "flex",
                              flexDirection: "column",
                              gap: 2,
                              fontSize: 10,
                              color: "var(--text-muted)",
                            }}
                          >
                            <span>Do</span>
                            <input
                              type="date"
                              value={itemStageMenuDateEdit.end}
                              onClick={(e) => {
                                try {
                                  (e.currentTarget as HTMLInputElement).showPicker?.();
                                } catch {}
                              }}
                              onChange={(e) => {
                                const v = e.target.value;
                                setItemStageMenuDateEdit((prev) =>
                                  prev ? { ...prev, end: v } : null
                                );
                              }}
                              style={{
                                width: "100%",
                                background: "var(--bg-base)",
                                border: "1px solid var(--border-subtle)",
                                color: "var(--text-primary)",
                                borderRadius: 5,
                                padding: "3px 6px",
                                fontSize: 11.5,
                                
                                cursor: "pointer",
                              }}
                            />
                          </label>
                        )}
                      </div>
                      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => setItemStageMenuDateEdit(null)}
                          style={{
                            padding: "3px 8px",
                            borderRadius: 5,
                            border: "1px solid var(--border-subtle)",
                            background: "transparent",
                            color: "var(--text-muted)",
                            fontSize: 11,
                            fontWeight: 500,
                            cursor: "pointer",
                          }}
                        >
                          Anuluj
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const s = itemStageMenuDateEdit.start;
                            const endVal = meta.isSingleDay ? s : itemStageMenuDateEdit.end || s;
                            if (!s) {
                              toast.error("Wybierz datę.");
                              return;
                            }
                            if (endVal < s) {
                              toast.error("Data końcowa nie może być wcześniejsza niż początkowa.");
                              return;
                            }
                            saveItemStagePhase(itemStagePlanMenu.stageId, pk, s, endVal);
                            setItemStageMenuDateEdit(null);
                            setItemStagePlanMenu(null);
                          }}
                          style={{
                            padding: "3px 10px",
                            borderRadius: 5,
                            border: "1px solid var(--overlay-border)",
                            background: "var(--text-primary)",
                            color: "var(--bg-base)",
                            fontSize: 11,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Zapisz
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* "+ Zaplanuj" Stage Picker Popover */}
      {planMenu && (() => {
        const targetOrder = productionOrders.find((o) => o._id === planMenu.orderId);
        if (!targetOrder) return null;
        const kD = localKompletacjaDates[targetOrder._id];
        const pD = localDates[targetOrder._id];
        const rD = localReadyDates[targetOrder._id];
        const aD = localAssemblyDates[targetOrder._id];
        const dD = localDeliveryDates[targetOrder._id];

        const stageRows: Array<{
          stage: StageKind;
          sub: string | null;
          range: { start: string; end: string } | null;
        }> = [
          {
            stage: "kompletacja",
            sub: kD ? `${formatShortDayMonth(kD.start)} – ${formatShortDayMonth(kD.end)}` : null,
            range: kD ? { start: kD.start, end: kD.end } : null,
          },
          {
            stage: "production",
            sub: pD ? `${formatShortDayMonth(pD.start)} – ${formatShortDayMonth(pD.end)}` : null,
            range: pD ? { start: pD.start, end: pD.end } : null,
          },
          {
            stage: "readyForRelease",
            sub: rD ? `${formatShortDayMonth(rD.start)} – ${formatShortDayMonth(rD.end)}` : null,
            range: rD ? { start: rD.start, end: rD.end } : null,
          },
          {
            stage: "assembly",
            sub: aD ? `${formatShortDayMonth(aD.start)} – ${formatShortDayMonth(aD.end)}` : null,
            range: aD ? { start: aD.start, end: aD.end } : null,
          },
          {
            stage: "delivery",
            sub: dD ? formatShortDayMonth(dD) : null,
            range: dD ? { start: dD, end: dD } : null,
          },
        ];

        const todayFallback = localDateStr(new Date());

        return (
          <div
            ref={planMenuRef}
            style={{
              position: "fixed",
              left: planMenu.x,
              top: planMenu.y,
              width: 300,
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              padding: 6,
              boxShadow: "0 12px 32px rgba(0, 0, 0, 0.65)",
              zIndex: 1100,
              display: "flex",
              flexDirection: "column",
              gap: 2,
            }}
          >
            <div
              style={{
                padding: "4px 8px 6px",
                fontSize: 10.5,
                fontWeight: 700,
                color: "var(--text-muted)",
                textTransform: "uppercase",
                letterSpacing: "0.04em",
                borderBottom: "1px solid var(--border-default)",
                marginBottom: 2,
              }}
            >
              Zaplanuj etap
            </div>
            {stageRows.map(({ stage, sub, range }) => {
              const meta = STAGE_META[stage];
              const isEditingThis = planMenuDateEdit?.stage === stage;
              return (
                <div
                  key={stage}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    borderRadius: 6,
                    background: isEditingThis ? "var(--overlay-subtle)" : "transparent",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 6,
                      padding: "6px 8px",
                      borderRadius: 6,
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        minWidth: 0,
                        flex: 1,
                      }}
                    >
                      <span
                        style={{
                          width: 9,
                          height: 9,
                          borderRadius: meta.isSingleDay ? "50%" : 2,
                          background: meta.border,
                          flexShrink: 0,
                        }}
                      />
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          color: "var(--text-primary)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {meta.label}
                      </span>
                    </span>

                    {sub && (
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: 500,
                          fontFamily: "var(--mono)",
                          color: meta.color,
                          whiteSpace: "nowrap",
                          flexShrink: 0,
                        }}
                      >
                        {sub}
                      </span>
                    )}

                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                        flexShrink: 0,
                      }}
                    >
                      <button
                        type="button"
                        title={`Wskaż termin na osi (${meta.label})`}
                        onClick={() => handleSelectStageToPlan(targetOrder, stage)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          width: 24,
                          height: 24,
                          borderRadius: 5,
                          border: "1px solid var(--overlay-border)",
                          background: "var(--overlay-subtle)",
                          color: "var(--text-muted)",
                          cursor: "pointer",
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = "rgba(56, 139, 253, 0.16)";
                          e.currentTarget.style.borderColor = "rgba(56, 139, 253, 0.4)";
                          e.currentTarget.style.color = "#79c0ff";
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = "var(--overlay-subtle)";
                          e.currentTarget.style.borderColor = "var(--overlay-border)";
                          e.currentTarget.style.color = "var(--text-muted)";
                        }}
                      >
                        <Crosshair size={13} />
                      </button>

                      <button
                        type="button"
                        title={`Ustaw czas ręcznie (${meta.label})`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isEditingThis) {
                            setPlanMenuDateEdit(null);
                          } else {
                            setPlanMenuDateEdit({
                              stage,
                              start: range?.start || todayFallback,
                              end: range?.end || range?.start || todayFallback,
                            });
                          }
                        }}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          width: 24,
                          height: 24,
                          borderRadius: 5,
                          border: `1px solid ${
                            isEditingThis ? "rgba(56, 139, 253, 0.45)" : "rgba(255, 255, 255, 0.08)"
                          }`,
                          background: isEditingThis
                            ? "rgba(56, 139, 253, 0.18)"
                            : "rgba(255, 255, 255, 0.03)",
                          color: isEditingThis ? "#79c0ff" : "var(--text-muted)",
                          cursor: "pointer",
                        }}
                        onMouseEnter={(e) => {
                          if (!isEditingThis) {
                            e.currentTarget.style.background = "rgba(56, 139, 253, 0.16)";
                            e.currentTarget.style.borderColor = "rgba(56, 139, 253, 0.4)";
                            e.currentTarget.style.color = "#79c0ff";
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (!isEditingThis) {
                            e.currentTarget.style.background = "var(--overlay-subtle)";
                            e.currentTarget.style.borderColor = "var(--overlay-border)";
                            e.currentTarget.style.color = "var(--text-muted)";
                          }
                        }}
                      >
                        <Calendar size={13} />
                      </button>

                      {sub && (
                        <button
                          type="button"
                          title={`Usuń termin (${meta.label})`}
                          onClick={(e) => {
                            void handleRemoveStageDates(e, targetOrder._id, stage);
                            setPlanMenu(null);
                          }}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            width: 24,
                            height: 24,
                            borderRadius: 5,
                            border: "none",
                            background: "transparent",
                            color: "var(--text-muted)",
                            fontSize: 12,
                            cursor: "pointer",
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.background = "rgba(248, 81, 73, 0.14)";
                            e.currentTarget.style.color = "#f85149";
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.background = "transparent";
                            e.currentTarget.style.color = "var(--text-muted)";
                          }}
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditingThis && planMenuDateEdit && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        padding: "6px 8px 8px",
                        borderTop: "1px solid var(--overlay-border)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <label
                          style={{
                            flex: 1,
                            display: "flex",
                            flexDirection: "column",
                            gap: 2,
                            fontSize: 10,
                            color: "var(--text-muted)",
                          }}
                        >
                          <span>{meta.isSingleDay ? "Data" : "Od"}</span>
                          <input
                            type="date"
                            value={planMenuDateEdit.start}
                            onClick={(e) => {
                              try {
                                (e.currentTarget as HTMLInputElement).showPicker?.();
                              } catch {}
                            }}
                            onChange={(e) => {
                              const v = e.target.value;
                              setPlanMenuDateEdit((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      start: v,
                                      end:
                                        meta.isSingleDay || (prev.end && v && prev.end < v)
                                          ? v
                                          : prev.end,
                                    }
                                  : null
                              );
                            }}
                            style={{
                              width: "100%",
                              background: "var(--bg-base)",
                              border: "1px solid var(--border-subtle)",
                              color: "var(--text-primary)",
                              borderRadius: 5,
                              padding: "3px 6px",
                              fontSize: 11.5,
                              
                              cursor: "pointer",
                            }}
                          />
                        </label>
                        {!meta.isSingleDay && (
                          <label
                            style={{
                              flex: 1,
                              display: "flex",
                              flexDirection: "column",
                              gap: 2,
                              fontSize: 10,
                              color: "var(--text-muted)",
                            }}
                          >
                            <span>Do</span>
                            <input
                              type="date"
                              value={planMenuDateEdit.end}
                              onClick={(e) => {
                                try {
                                  (e.currentTarget as HTMLInputElement).showPicker?.();
                                } catch {}
                              }}
                              onChange={(e) => {
                                const v = e.target.value;
                                setPlanMenuDateEdit((prev) =>
                                  prev ? { ...prev, end: v } : null
                                );
                              }}
                              style={{
                                width: "100%",
                                background: "var(--bg-base)",
                                border: "1px solid var(--border-subtle)",
                                color: "var(--text-primary)",
                                borderRadius: 5,
                                padding: "3px 6px",
                                fontSize: 11.5,
                                
                                cursor: "pointer",
                              }}
                            />
                          </label>
                        )}
                      </div>
                      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => setPlanMenuDateEdit(null)}
                          style={{
                            padding: "3px 8px",
                            borderRadius: 5,
                            border: "1px solid var(--border-subtle)",
                            background: "transparent",
                            color: "var(--text-muted)",
                            fontSize: 11,
                            fontWeight: 500,
                            cursor: "pointer",
                          }}
                        >
                          Anuluj
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const s = planMenuDateEdit.start;
                            const endVal = meta.isSingleDay ? s : planMenuDateEdit.end || s;
                            if (!s) {
                              toast.error("Wybierz datę.");
                              return;
                            }
                            if (endVal < s) {
                              toast.error("Data końcowa nie może być wcześniejsza niż początkowa.");
                              return;
                            }
                            void commitStageDates(targetOrder._id, stage, s, endVal);
                            setPlanMenuDateEdit(null);
                            setPlanMenu(null);
                          }}
                          style={{
                            padding: "3px 10px",
                            borderRadius: 5,
                            border: "1px solid var(--overlay-border)",
                            background: "var(--text-primary)",
                            color: "var(--bg-base)",
                            fontSize: 11,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          Zapisz
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })()}
    </div>

    {/* Kompletacja per-item drawer for stage */}
    {kompletacjaDrawer && (
      <StageKompletacjaDrawer
        stage={kompletacjaDrawer.stage}
        order={kompletacjaDrawer.order}
        onClose={() => setKompletacjaDrawer(null)}
      />
    )}

    {/* Assembly checklist drawer for stage */}
    {assemblyDrawer && (
      <StageAssemblyChecklistDrawer
        stage={assemblyDrawer.stage}
        order={assemblyDrawer.order}
        onClose={() => setAssemblyDrawer(null)}
      />
    )}

    {/* Production checklist drawer for stage */}
    {productionDrawer && (
      <StageProductionDrawer
        stage={
          productionStages.find((s) => s._id === productionDrawer.stage._id) ??
          productionDrawer.stage
        }
        order={productionDrawer.order}
        onClose={() => setProductionDrawer(null)}
      />
    )}
    </>
  );
}
