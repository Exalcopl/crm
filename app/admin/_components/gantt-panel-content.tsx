"use client";

import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { BarChart3, ChevronLeft, ChevronRight, ChevronDown, Check, Plus, Search, Calendar, Landmark, User, Clock, UserCheck, Coins, Truck, SlidersHorizontal, X, Link2 } from "lucide-react";
import { useMemo } from "react";
import { OrderPreProdGantt } from "./order-pre-prod-gantt";
import { KanbanCustomLabel } from "./kanban-custom-label";

// Local date formatting – uses date components to avoid UTC timezone shift.
// toISOString() converts local midnight → UTC, which in UTC+2 gives the previous day.
function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatDateStr(date: Date): string {
  return localDateStr(date);
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + days);
  return localDateStr(d);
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

function getDaysDiff(startStr: string, endStr: string): number {
  const s = new Date(startStr + "T00:00:00");
  const e = new Date(endStr + "T00:00:00");
  return Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24));
}

function formatTooltipDate(dateStr: string): string {
  if (!dateStr) return "—";
  const dateObj = new Date(dateStr + "T00:00:00");
  return dateObj.toLocaleDateString("pl-PL", { day: "numeric", month: "short", year: "numeric" });
}

function formatCurrency(val: number): string {
  return val.toLocaleString("pl-PL", { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + " zł";
}

interface DragState {
  type: "move" | "resize-start" | "resize-end";
  orderId: Id<"orders">;
  startX: number;
  initialStart: string;
  initialEnd: string;
}

export function GanttPanelContent({
  onClose,
  onOpenOrder,
}: {
  onClose?: () => void;
  onOpenOrder: (id: Id<"orders">) => void;
}) {
  const orders = useQuery(api.orders.list) ?? [];
  const quotes = useQuery(api.quotes.list) ?? [];
  const updateDates = useMutation(api.orders.updateDates);
  const projectTypes = useQuery(api.projectTypes.list) ?? [];
  const allUsers = useQuery(api.users.listAllAssignable) ?? [];
  const usersMap = useMemo(() => new Map(allUsers.map((u: any) => [u._id, u.name])), [allUsers]);

  const quotesMap = useMemo(() => new Map(quotes.map((q: any) => [q._id, q])), [quotes]);

  // Status filter — domyślnie "produkcja", ale można wybrać wiele
  const ALL_ORDER_STATUSES = [
    { id: "nowe", label: "Nowe", color: "#6b7280" },
    { id: "akceptacja", label: "Akceptacja", color: "#f59e0b" },
    { id: "kompletacja", label: "Kompletacja", color: "#3b82f6" },
    { id: "produkcja", label: "Produkcja", color: "#10b981" },
    { id: "montaz", label: "Montaż", color: "#f97316" },
    { id: "gotowe", label: "Gotowe", color: "#8b5cf6" },
  ];
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(["produkcja"]);

  function toggleStatus(s: string) {
    setSelectedStatuses(prev =>
      prev.includes(s) ? (prev.length > 1 ? prev.filter(x => x !== s) : prev) : [...prev, s]
    );
  }

  // Gantt per zlecenie — otwierany po kliknięciu w wiersz
  const [preProdOrder, setPreProdOrder] = useState<{ id: Id<"orders">; orderNumber: string; clientName: string } | null>(null);

  // Filter orders by selected statuses (excluding hidden) and resolve projectTypes from quote/order in a robust way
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
  const [barMode, setBarMode] = useState<"all" | "production" | "assembly">("all");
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
  const [hoveredType, setHoveredType] = useState<"production" | "assembly" | "delivery" | null>(null);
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

  const activeFilterCount =
    (search.trim() ? 1 : 0) +
    selectedTypes.length +
    selectedClients.length +
    (barMode !== "all" ? 1 : 0);

  const clearAllFilters = () => {
    setSearch("");
    setSelectedTypes([]);
    setSelectedClients([]);
    setBarMode("all");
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

  const openBarTooltip = (rect: DOMRect, order: any, type: "production" | "assembly" | "delivery") => {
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
  const PAST_BUFFER_DAYS = 30;
  const TOTAL_TIMELINE_DAYS = 120;
  const EDGE_THRESHOLD_DAYS = 10;
  const SHIFT_CHUNK_DAYS = 30;

  const lastShiftRef = useRef<number>(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const panStateRef = useRef<{ startX: number; initialScrollLeft: number } | null>(null);
  const isAdjustingTimelineRef = useRef(false);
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

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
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
    isAdjustingTimelineRef.current = false;
  }, [timelineStart]);

  const checkTimelineEdges = () => {
    const container = scrollContainerRef.current;
    if (!container || isAdjustingTimelineRef.current) return;

    const thresholdPx = EDGE_THRESHOLD_DAYS * dayWidth;
    const shiftPx = SHIFT_CHUNK_DAYS * dayWidth;
    const maxScrollLeft = container.scrollWidth - container.clientWidth;

    if (container.scrollLeft < thresholdPx) {
      isAdjustingTimelineRef.current = true;
      pendingScrollRef.current = { type: "delta", delta: shiftPx };
      if (panStateRef.current) {
        panStateRef.current.initialScrollLeft += shiftPx;
      }
      setTimelineStart((prev) => addDays(prev, -SHIFT_CHUNK_DAYS));
    } else if (maxScrollLeft > thresholdPx * 2 && maxScrollLeft - container.scrollLeft < thresholdPx) {
      isAdjustingTimelineRef.current = true;
      pendingScrollRef.current = { type: "delta", delta: -shiftPx };
      if (panStateRef.current) {
        panStateRef.current.initialScrollLeft -= shiftPx;
      }
      setTimelineStart((prev) => addDays(prev, SHIFT_CHUNK_DAYS));
    }
  };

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
      container.scrollLeft = pan.initialScrollLeft - dx;
      checkTimelineEdges();
    };

    const stopPanning = () => {
      panStateRef.current = null;
      setIsPanning(false);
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

  const [drag, setDrag] = useState<DragState | null>(null);
  const [localDates, setLocalDates] = useState<Record<string, { start: string; end: string }>>({});
  const [isMutatingId, setIsMutatingId] = useState<Id<"orders"> | null>(null);

  const [dragAssembly, setDragAssembly] = useState<DragState | null>(null);
  const [localAssemblyDates, setLocalAssemblyDates] = useState<Record<string, { start: string; end: string }>>({});
  const [isMutatingAssemblyId, setIsMutatingAssemblyId] = useState<Id<"orders"> | null>(null);

  // Sync DB production dates to local drag state
  useEffect(() => {
    const dates: Record<string, { start: string; end: string }> = {};
    for (const order of productionOrders) {
      const isUserInteracting = (drag && drag.orderId === order._id) || (isMutatingId === order._id);
      if (isUserInteracting && localDates[order._id]) {
        dates[order._id] = localDates[order._id];
      } else if (order.productionStartDate && order.productionEndDate) {
        dates[order._id] = {
          start: order.productionStartDate,
          end: order.productionEndDate,
        };
      }
    }
    setLocalDates(dates);
  }, [orders, drag, isMutatingId]);

  // Sync DB assembly dates to local drag state
  useEffect(() => {
    const aDates: Record<string, { start: string; end: string }> = {};
    for (const order of productionOrders) {
      const isUserInteracting = (dragAssembly && dragAssembly.orderId === order._id) || (isMutatingAssemblyId === order._id);
      if (isUserInteracting && localAssemblyDates[order._id]) {
        aDates[order._id] = localAssemblyDates[order._id];
      } else if (order.assemblyStartDate && order.assemblyEndDate) {
        aDates[order._id] = {
          start: order.assemblyStartDate,
          end: order.assemblyEndDate,
        };
      }
    }
    setLocalAssemblyDates(aDates);
  }, [orders, dragAssembly, isMutatingAssemblyId]);

  // Generate timeline days (past buffer + future window)
  const days: { dateStr: string; label: string; dayNum: number; isWeekend: boolean; isToday: boolean }[] = [];
  const todayStr = formatDateStr(new Date());
  for (let i = 0; i < TOTAL_TIMELINE_DAYS; i++) {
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

  const getEffectiveProdDate = (o: { productionStartDate?: string; productionEndDate?: string }): string | null =>
    o.productionStartDate || o.productionEndDate || null;

  const compareByNearestProductionDate = (
    a: typeof filteredOrders[0],
    b: typeof filteredOrders[0],
  ): number => {
    const aDate = getEffectiveProdDate(a);
    const bDate = getEffectiveProdDate(b);
    if (aDate && !bDate) return -1;
    if (!aDate && bDate) return 1;
    if (aDate && bDate && aDate !== bDate) {
      return aDate.localeCompare(bDate);
    }
    return a.orderNumber.localeCompare(b.orderNumber);
  };

  // Group orders by clientName and sort orders within each client by nearest production date
  const grouped: Record<string, typeof filteredOrders> = {};
  for (const o of filteredOrders) {
    if (!grouped[o.clientName]) {
      grouped[o.clientName] = [];
    }
    grouped[o.clientName].push(o);
  }
  for (const clientName of Object.keys(grouped)) {
    grouped[clientName].sort(compareByNearestProductionDate);
  }

  const sortedClients = Object.keys(grouped).sort((a, b) => {
    const aMinDate = grouped[a][0] ? getEffectiveProdDate(grouped[a][0]) : null;
    const bMinDate = grouped[b][0] ? getEffectiveProdDate(grouped[b][0]) : null;
    if (aMinDate && !bMinDate) return -1;
    if (!aMinDate && bMinDate) return 1;
    if (aMinDate && bMinDate && aMinDate !== bMinDate) {
      return aMinDate.localeCompare(bMinDate);
    }
    return a.localeCompare(b, "pl");
  });

  interface RowItem {
    type: "client" | "order";
    clientName?: string;
    orderCount?: number;
    order?: typeof filteredOrders[0];
  }

  const rows: RowItem[] = [];
  for (const clientName of sortedClients) {
    const clientOrders = grouped[clientName];
    rows.push({ type: "client", clientName, orderCount: clientOrders.length });
    for (const order of clientOrders) {
      rows.push({ type: "order", order });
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

  // Schedule default ranges for unplanned orders
  const handleScheduleDefault = async (orderId: Id<"orders">) => {
    const start = todayStr;
    const end = addDays(start, 3); // 3 days default duration
    const delivery = addWorkingDays(end, 2); // Automatically +2 working days!
    const asmStart = delivery; // Assembly starts on delivery/pickup day
    const asmEnd = addDays(asmStart, 2); // 3 days default assembly duration
    try {
      await updateDates({ 
        id: orderId, 
        productionStartDate: start, 
        productionEndDate: end,
        deliveryDate: delivery,
        assemblyStartDate: asmStart,
        assemblyEndDate: asmEnd,
      });
      toast.success("Zaplanowano produkcję, odbiór oraz montaż");
    } catch (e) {
      toast.error("Błąd planowania zlecenia");
    }
  };

  // Add default assembly dates to an order
  const handleAddAssemblyDefault = async (orderId: Id<"orders">) => {
    const order = productionOrders.find((o) => o._id === orderId);
    const prodDates = localDates[orderId];
    const delivery = prodDates?.end ? addWorkingDays(prodDates.end, 2) : order?.deliveryDate || todayStr;
    const asmStart = delivery;
    const asmEnd = addDays(asmStart, 2);
    try {
      await updateDates({
        id: orderId,
        assemblyStartDate: asmStart,
        assemblyEndDate: asmEnd,
      });
      toast.success("Dodano termin montażu");
    } catch (err) {
      toast.error("Błąd dodawania terminu montażu");
    }
  };

  // Remove assembly dates
  const handleRemoveAssemblyDates = async (e: React.MouseEvent, orderId: Id<"orders">) => {
    e.stopPropagation();
    try {
      await updateDates({
        id: orderId,
        assemblyStartDate: null,
        assemblyEndDate: null,
      });
      toast.success("Usunięto termin montażu");
      setHoveredOrder(null);
      setTooltipPos(null);
    } catch (err) {
      toast.error("Błąd usuwania terminu montażu");
    }
  };

  // Remove production dates (unplan order)
  const handleRemoveDates = async (e: React.MouseEvent, orderId: Id<"orders">) => {
    e.stopPropagation();
    try {
      await updateDates({ 
        id: orderId, 
        productionStartDate: null, 
        productionEndDate: null,
        deliveryDate: null // Clear delivery date as well!
      });
      toast.success("Usunięto terminy produkcji i odbioru");
      setHoveredOrder(null);
      setTooltipPos(null);
    } catch (err) {
      toast.error("Błąd usuwania terminu produkcji");
    }
  };
  // Drag handlers
  const handleMouseDown = (
    e: React.MouseEvent,
    type: "move" | "resize-start" | "resize-end",
    orderId: Id<"orders">
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const dates = localDates[orderId];
    if (!dates) return;

    setDrag({
      type,
      orderId,
      startX: e.clientX,
      initialStart: dates.start,
      initialEnd: dates.end,
    });
  };

  useEffect(() => {
    if (!drag) return;

    const dayWidth = 48;

    const handleMouseMove = (e: MouseEvent) => {
      const deltaX = e.clientX - drag.startX;
      const deltaDays = Math.round(deltaX / dayWidth);

      let newStart = drag.initialStart;
      let newEnd = drag.initialEnd;

      if (drag.type === "move") {
        newStart = addDays(drag.initialStart, deltaDays);
        newEnd = addDays(drag.initialEnd, deltaDays);
      } else if (drag.type === "resize-start") {
        newStart = addDays(drag.initialStart, deltaDays);
        if (newStart > drag.initialEnd) {
          newStart = drag.initialEnd;
        }
      } else if (drag.type === "resize-end") {
        newEnd = addDays(drag.initialEnd, deltaDays);
        if (newEnd < drag.initialStart) {
          newEnd = drag.initialStart;
        }
      }

      const current = localDates[drag.orderId];
      if (current && current.start === newStart && current.end === newEnd) {
        return;
      }

      const dates = { ...localDates };
      dates[drag.orderId] = { start: newStart, end: newEnd };
      setLocalDates(dates);
    };

    const handleMouseUp = async (e: MouseEvent) => {
      const finalDates = localDates[drag.orderId];
      const mutatingId = drag.orderId;
      setIsMutatingId(mutatingId);
      setDrag(null);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);

      if (finalDates && (finalDates.start !== drag.initialStart || finalDates.end !== drag.initialEnd)) {
        try {
          // Auto-compute deliveryDate as +2 working days from the new production end
          const newDelivery = addWorkingDays(finalDates.end, 2);
          const order = productionOrders.find((o) => o._id === mutatingId);
          const existingAsmStart = order?.assemblyStartDate;
          const existingAsmEnd = order?.assemblyEndDate;

          // If assembly dates don't exist yet, auto-schedule assembly right after delivery
          const newAsmStart = existingAsmStart || newDelivery;
          const newAsmEnd = existingAsmEnd || addDays(newAsmStart, 2);

          await updateDates({
            id: mutatingId,
            productionStartDate: finalDates.start,
            productionEndDate: finalDates.end,
            deliveryDate: newDelivery,
            assemblyStartDate: newAsmStart,
            assemblyEndDate: newAsmEnd,
          });
          toast.success("Zaktualizowano termin produkcji, odbioru i montażu");
        } catch (err) {
          // Revert to initial dates on failure
          setLocalDates(prev => ({
            ...prev,
            [mutatingId]: { start: drag.initialStart, end: drag.initialEnd }
          }));
          toast.error("Błąd aktualizacji terminu produkcji");
        } finally {
          setIsMutatingId(null);
        }
      } else {
        setIsMutatingId(null);
      }
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [drag, localDates, updateDates, isMutatingId]);

  // Assembly drag handler
  const handleAssemblyMouseDown = (
    e: React.MouseEvent,
    type: "move" | "resize-start" | "resize-end",
    orderId: Id<"orders">
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const aDates = localAssemblyDates[orderId];
    if (!aDates) return;
    setDragAssembly({
      type,
      orderId,
      startX: e.clientX,
      initialStart: aDates.start,
      initialEnd: aDates.end,
    });
  };

  const handleTimelinePanStart = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag || dragAssembly) return;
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
      initialScrollLeft: container.scrollLeft,
    };
    setIsPanning(true);
  };

  useEffect(() => {
    if (!dragAssembly) return;
    const dayWidth = 48;

    const handleMouseMove = (e: MouseEvent) => {
      const deltaX = e.clientX - dragAssembly.startX;
      const deltaDays = Math.round(deltaX / dayWidth);
      let newStart = dragAssembly.initialStart;
      let newEnd = dragAssembly.initialEnd;

      if (dragAssembly.type === "move") {
        newStart = addDays(dragAssembly.initialStart, deltaDays);
        newEnd = addDays(dragAssembly.initialEnd, deltaDays);
      } else if (dragAssembly.type === "resize-start") {
        newStart = addDays(dragAssembly.initialStart, deltaDays);
        if (newStart > dragAssembly.initialEnd) newStart = dragAssembly.initialEnd;
      } else if (dragAssembly.type === "resize-end") {
        newEnd = addDays(dragAssembly.initialEnd, deltaDays);
        if (newEnd < dragAssembly.initialStart) newEnd = dragAssembly.initialStart;
      }

      const current = localAssemblyDates[dragAssembly.orderId];
      if (current && current.start === newStart && current.end === newEnd) return;
      setLocalAssemblyDates(prev => ({ ...prev, [dragAssembly.orderId]: { start: newStart, end: newEnd } }));
    };

    const handleMouseUp = async () => {
      const finalDates = localAssemblyDates[dragAssembly.orderId];
      const mutatingId = dragAssembly.orderId;
      setIsMutatingAssemblyId(mutatingId);
      setDragAssembly(null);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);

      if (finalDates && (finalDates.start !== dragAssembly.initialStart || finalDates.end !== dragAssembly.initialEnd)) {
        try {
          await updateDates({
            id: mutatingId,
            assemblyStartDate: finalDates.start,
            assemblyEndDate: finalDates.end,
          });
          toast.success("Zaktualizowano termin montażu");
        } catch (err) {
          setLocalAssemblyDates(prev => ({
            ...prev,
            [mutatingId]: { start: dragAssembly.initialStart, end: dragAssembly.initialEnd },
          }));
          toast.error("Błąd aktualizacji terminu montażu");
        } finally {
          setIsMutatingAssemblyId(null);
        }
      } else {
        setIsMutatingAssemblyId(null);
      }
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [dragAssembly, localAssemblyDates, updateDates, isMutatingAssemblyId]);

  // Layout parameters
  const leftColWidth = 320;
  const rowHeight = 58; // single row with two stacked bars

  return (
    <>
    <div style={{ display: "flex", flexDirection: "column", height: "100%", background: "#0d1117", color: "#c9d1d9" }}>
      {/* Main Content Area */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
        
        {/* Unified Table-Chart Wrapper */}
        <div
          ref={scrollContainerRef}
          onScroll={checkTimelineEdges}
          style={{ flex: 1, display: "flex", overflow: "auto", position: "relative" }}
        >
          
          {/* Left Columns (Fixed Side) */}
          <div style={{ width: leftColWidth, flexShrink: 0, borderRight: "1px solid #30363d", background: "#161b22", zIndex: 10, position: "sticky", left: 0 }}>
            {/* Header Row */}
            <div
              ref={filterPopoverRef}
              style={{
                height: 54,
                borderBottom: "2px solid #30363d",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "0 12px 0 16px",
                fontWeight: 600,
                fontSize: 11,
                color: "#8b949e",
                textTransform: "uppercase",
                letterSpacing: "0.5px",
                gap: 8,
                position: "sticky",
                top: 0,
                zIndex: 15,
                background: "#161b22",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                <span>Zlecenie / Klient</span>
                <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 9.5, fontWeight: 500, textTransform: "none", letterSpacing: 0 }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <span style={{ width: 7, height: 7, borderRadius: 2, background: "#ea580c", display: "inline-block" }} />
                    Produkcja
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <span style={{ width: 7, height: 7, borderRadius: 2, background: "#059669", display: "inline-block" }} />
                    Montaż
                  </span>
                </span>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => setIsFilterOpen((v) => !v)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "6px 11px",
                    borderRadius: 7,
                    fontSize: 12,
                    fontWeight: 600,
                    textTransform: "none",
                    letterSpacing: 0,
                    cursor: "pointer",
                    background: isFilterOpen || activeFilterCount > 0 ? "var(--accent-primary, #d41d3c)" : "#21262d",
                    color: isFilterOpen || activeFilterCount > 0 ? "#ffffff" : "#e6edf3",
                    border: `1px solid ${isFilterOpen || activeFilterCount > 0 ? "transparent" : "#30363d"}`,
                    boxShadow: isFilterOpen || activeFilterCount > 0 ? "0 2px 10px rgba(212, 29, 60, 0.35)" : "none",
                    transition: "all 0.15s ease",
                  }}
                >
                  <SlidersHorizontal size={13} />
                  <span>Filtr</span>
                  {activeFilterCount > 0 && (
                    <span
                      style={{
                        minWidth: 17,
                        height: 17,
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
                    style={{ background: "transparent", border: "none", color: "#8b949e", cursor: "pointer", fontSize: 16, padding: "2px 4px" }}
                    title="Zamknij"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Filter Popover */}
              {isFilterOpen && (
                <div
                  style={{
                    position: "absolute",
                    top: "calc(100% + 6px)",
                    left: 12,
                    width: 320,
                    background: "#161b22",
                    border: "1px solid #30363d",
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
                    color: "#c9d1d9",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: "#f0f6fc" }}>Filtry harmonogramu</span>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={clearAllFilters}
                        style={{
                          background: "transparent",
                          border: "none",
                          color: "#f85149",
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
                    <span style={{ fontSize: 11, color: "#8b949e", fontWeight: 600 }}>Wyszukaj</span>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, background: "#0d1117", borderRadius: 6, padding: "6px 10px", border: "1px solid #30363d" }}>
                      <Search size={13} style={{ color: "#8b949e", flexShrink: 0 }} />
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
                          style={{ background: "transparent", border: "none", color: "#8b949e", cursor: "pointer", display: "flex", padding: 0 }}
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
                      <span style={{ fontSize: 11, color: "#8b949e", fontWeight: 600 }}>Typ projektu</span>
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
                                background: isActive ? type.color || "#2563eb" : "#21262d",
                                color: isActive ? "#ffffff" : "#c9d1d9",
                                border: `1px solid ${isActive ? "transparent" : "#30363d"}`,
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

                  {/* Obszar realizacji */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <span style={{ fontSize: 11, color: "#8b949e", fontWeight: 600 }}>Obszar realizacji</span>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {[
                        { id: "all", label: "Wszystkie" },
                        { id: "production", label: "Produkcja", color: "#ea580c" },
                        { id: "assembly", label: "Montaż", color: "#059669" },
                      ].map((chip) => {
                        const isActive = barMode === chip.id;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => setBarMode(chip.id as any)}
                            style={{
                              background: isActive ? chip.color || "#2563eb" : "#21262d",
                              color: isActive ? "#ffffff" : "#c9d1d9",
                              border: `1px solid ${isActive ? "transparent" : "#30363d"}`,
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
                      background: "#161b22",
                      borderTop: idx === 0 ? "none" : "2px solid #30363d",
                      borderBottom: "1px solid #21262d",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "0 12px",
                      fontSize: 11,
                      fontWeight: 700,
                      color: "#38bdf8",
                      letterSpacing: "0.3px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {row.clientName}
                      </span>
                    </div>
                    <span style={{ fontSize: 10, color: "#8b949e", fontWeight: 500 }}>
                      {row.orderCount} {row.orderCount === 1 ? "zlecenie" : "zlecenia"}
                    </span>
                  </div>
                );
              }

              const order = row.order!;
              const customLabel = order.customLabel;
              const prodDates = localDates[order._id];
              const asmDates = localAssemblyDates[order._id];
              const isPlanned = !!prodDates;
              const isGroupHighlighted = Boolean(order.groupId && activeGroupId === order.groupId);
              const isGroupDimmed = Boolean(activeGroupId && order.groupId !== activeGroupId);
              const groupSiblings = order.groupId ? groupSiblingsMap.get(order.groupId) ?? [] : [];
              return (
                <div
                  key={`left-${order._id}`}
                  style={{
                    height: rowHeight,
                    borderBottom: "1px solid #21262d",
                    borderLeft: isGroupHighlighted ? "3px solid #58a6ff" : "3px solid transparent",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    padding: "0 12px 0 17px",
                    background: isGroupHighlighted ? "rgba(56, 139, 253, 0.14)" : "#0d1117",
                    opacity: isGroupDimmed ? 0.55 : 1,
                    cursor: "pointer",
                    transition: "background 0.15s, opacity 0.15s, border-color 0.15s",
                    gap: 4,
                  }}
                  onClick={() => setPreProdOrder({ id: order._id, orderNumber: order.orderNumber, clientName: order.clientName })}
                  onMouseEnter={(e) => {
                    if (order.groupId) setHoveredRowGroupId(order.groupId);
                    if (!isGroupHighlighted) e.currentTarget.style.background = "#161b22";
                  }}
                  onMouseLeave={(e) => {
                    if (order.groupId) setHoveredRowGroupId((prev) => (prev === order.groupId ? null : prev));
                    if (!isGroupHighlighted) e.currentTarget.style.background = "#0d1117";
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
                          color: "#f0f6fc",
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
                          color: "#c9d1d9",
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
                      style={{ flexShrink: 0, background: "transparent", border: "none", padding: "1px 3px", cursor: "pointer", color: "#374151", borderRadius: 3 }}
                      onMouseEnter={e => { e.currentTarget.style.color = "#58a6ff"; }}
                      onMouseLeave={e => { e.currentTarget.style.color = "#374151"; }}
                    >
                      ↗
                    </button>
                  </div>
                  {/* Bottom line: subtle order number (when customLabel exists) + dates + actions */}
                  <div style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0 }}>
                    {customLabel && (
                      <>
                        <span
                          style={{
                            fontFamily: "var(--mono)",
                            fontSize: 9.5,
                            fontWeight: 500,
                            color: "#6e7681",
                            whiteSpace: "nowrap",
                            flexShrink: 0,
                          }}
                        >
                          {order.orderNumber}
                        </span>
                        <span style={{ color: "#30363d", fontSize: 10 }}>·</span>
                      </>
                    )}
                    {/* Prod indicator */}
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 9, color: prodDates ? "#fb923c" : "#475569", fontWeight: 600, whiteSpace: "nowrap" }}>
                      <span style={{ width: 6, height: 6, borderRadius: 1, background: prodDates ? "#ea580c" : "#374151", display: "inline-block" }} />
                      {prodDates ? `${getDaysDiff(prodDates.start, prodDates.end) + 1}d prod.` : "brak prod."}
                    </span>
                    <span style={{ color: "#30363d", fontSize: 10 }}>·</span>
                    {/* Assembly indicator */}
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 3, fontSize: 9, color: asmDates ? "#34d399" : "#475569", fontWeight: 600, whiteSpace: "nowrap" }}>
                      <span style={{ width: 6, height: 6, borderRadius: 1, background: asmDates ? "#059669" : "#374151", display: "inline-block" }} />
                      {asmDates ? `${getDaysDiff(asmDates.start, asmDates.end) + 1}d mont.` : "brak mont."}
                    </span>
                    {/* Actions */}
                    <div style={{ marginLeft: "auto", display: "flex", gap: 3, alignItems: "center" }}>
                      {!isPlanned ? (
                        <button
                          type="button"
                          title="Zaplanuj produkcję i montaż"
                          onClick={(e) => { e.stopPropagation(); handleScheduleDefault(order._id); }}
                          style={{ background: "#431407", border: "1px solid #ea580c", borderRadius: 3, padding: "1px 6px", cursor: "pointer", color: "#ffedd5", fontSize: 9, fontWeight: 600 }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = "#ea580c"; e.currentTarget.style.color = "#fff"; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = "#431407"; e.currentTarget.style.color = "#ffedd5"; }}
                        >
                          + Zaplanuj
                        </button>
                      ) : (
                        <>
                          {!asmDates && (
                            <button
                              type="button"
                              title="Dodaj termin montażu"
                              onClick={(e) => { e.stopPropagation(); handleAddAssemblyDefault(order._id); }}
                              style={{ background: "#064e3b", border: "1px solid #059669", borderRadius: 3, padding: "1px 6px", cursor: "pointer", color: "#6ee7b7", fontSize: 9, fontWeight: 600 }}
                              onMouseEnter={(e) => { e.currentTarget.style.background = "#059669"; e.currentTarget.style.color = "#fff"; }}
                              onMouseLeave={(e) => { e.currentTarget.style.background = "#064e3b"; e.currentTarget.style.color = "#6ee7b7"; }}
                            >
                              + Montaż
                            </button>
                          )}
                          <button
                            type="button"
                            title="Centruj na produkcji"
                            onClick={(e) => { e.stopPropagation(); centerTimelineOn(addDays(prodDates.start, -5)); }}
                            style={{ background: "transparent", border: "none", cursor: "pointer", fontSize: 10, padding: "1px 4px", color: "#475569", fontWeight: 600 }}
                            onMouseEnter={(ev) => (ev.currentTarget.style.color = "#38bdf8")}
                            onMouseLeave={(ev) => (ev.currentTarget.style.color = "#475569")}
                          >
                            Pokaż
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Empty state */}
            {filteredOrders.length === 0 && (
              <div style={{ padding: 24, textAlign: "center", color: "#8b949e", fontSize: 12 }}>
                Brak zleceń w produkcji.
              </div>
            )}
          </div>

          {/* Right Gantt Chart Area */}
          <div
            onMouseDown={handleTimelinePanStart}
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              position: "relative",
              cursor: isPanning ? "grabbing" : "default",
            }}
          >
            
            {/* Timeline Headers */}
            <div style={{ display: "flex", flexDirection: "column", height: 54, borderBottom: "2px solid #30363d", background: "#161b22", position: "sticky", top: 0, zIndex: 10 }}>
              {/* Row 1: Month Headers */}
              <div style={{ display: "flex", height: 22, borderBottom: "1px solid #30363d", background: "#0d1117" }}>
                {monthHeaderGroups.map((m, idx) => (
                  <div
                    key={`month-hdr-${idx}`}
                    style={{
                      width: m.count * dayWidth,
                      flexShrink: 0,
                      borderRight: "1px solid #30363d",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 11,
                      fontWeight: 700,
                      color: "#58a6ff",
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
                        borderRight: "1px solid #21262d",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        background: "transparent",
                        color: day.isToday ? "#38bdf8" : day.isWeekend ? "#475569" : "#94a3b8",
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
                        background: "#161b22",
                        borderTop: idx === 0 ? "none" : "2px solid #30363d",
                        borderBottom: "1px solid #21262d",
                        display: "flex",
                        position: "relative",
                      }}
                    >
                      {days.map((day) => (
                        <div
                          key={day.dateStr}
                          style={{
                            width: dayWidth,
                            height: "100%",
                            flexShrink: 0,
                            borderRight: "1px solid #21262d",
                            background: "transparent",
                            pointerEvents: "none",
                          }}
                        />
                      ))}
                    </div>
                  );
                }

                const order = row.order!;
                const prodDates = localDates[order._id];
                const asmDates = localAssemblyDates[order._id];

                // Production bar (fixed orange)
                let prodBarLeft = 0;
                let prodBarWidth = 0;
                let hasProdBar = false;
                if (prodDates) {
                  prodBarLeft = getDaysDiff(timelineStart, prodDates.start) * dayWidth;
                  prodBarWidth = (getDaysDiff(prodDates.start, prodDates.end) + 1) * dayWidth;
                  hasProdBar = true;
                }

                const prodGradient = "linear-gradient(135deg, #f97316 0%, #ea580c 100%)";
                const prodShadow = "0 2px 6px rgba(234, 88, 12, 0.3)";

                // Assembly bar (fixed green)
                let asmBarLeft = 0;
                let asmBarWidth = 0;
                let hasAsmBar = false;
                if (asmDates) {
                  asmBarLeft = getDaysDiff(timelineStart, asmDates.start) * dayWidth;
                  asmBarWidth = (getDaysDiff(asmDates.start, asmDates.end) + 1) * dayWidth;
                  hasAsmBar = true;
                }

                const asmGradient = "linear-gradient(135deg, #10b981 0%, #059669 100%)";
                const asmShadow = "0 2px 6px rgba(16, 185, 129, 0.25)";

                const showProdBar = hasProdBar && (barMode === "all" || barMode === "production");
                const showAsmBar = hasAsmBar && (barMode === "all" || barMode === "assembly");

                const barsOverlap =
                  barMode === "all" &&
                  showProdBar &&
                  showAsmBar &&
                  !!prodDates &&
                  !!asmDates &&
                  asmDates.start <= prodDates.end &&
                  asmDates.end >= prodDates.start;

                const PROD_TOP = barsOverlap ? 4 : 16;
                const PROD_H = barsOverlap ? 22 : 26;
                const ASM_TOP = barsOverlap ? 32 : 16;
                const ASM_H = barsOverlap ? 20 : 26;

                // Connector between Production end and Assembly start
                const prodEndX = prodBarLeft + prodBarWidth;
                const showAssemblyConnector =
                  barMode === "all" && showProdBar && showAsmBar && !barsOverlap && asmBarLeft > prodEndX;
                const connectorCenterY = ASM_TOP + ASM_H / 2;

                return (
                  <div
                    key={`grid-row-${order._id}`}
                    style={{
                      height: rowHeight,
                      borderBottom: "1px solid #21262d",
                      display: "flex",
                      position: "relative",
                      background: "#0d1117",
                      overflow: "hidden",
                    }}
                  >
                    {/* Background day columns */}
                    {days.map((day) => (
                      <div
                        key={day.dateStr}
                        style={{
                          width: dayWidth,
                          height: "100%",
                          flexShrink: 0,
                          borderRight: day.isWeekend ? "1px solid #21262d" : "1px solid #161b22",
                          background: day.isWeekend ? "rgba(255,255,255,0.015)" : "transparent",
                          pointerEvents: "none",
                        }}
                      />
                    ))}

                    {/* Connector line between Production end and Assembly start */}
                    {showAssemblyConnector && (
                      <div
                        style={{
                          position: "absolute",
                          left: prodEndX,
                          top: connectorCenterY - 1,
                          width: asmBarLeft - prodEndX,
                          height: 2,
                          borderBottom: "2px dashed #10b981",
                          opacity: 0.7,
                          pointerEvents: "none",
                          zIndex: 1,
                        }}
                      />
                    )}

                    {/* Production bar */}
                    {showProdBar && (
                      <div
                        data-gantt-interactive="true"
                        style={{
                          position: "absolute",
                          left: prodBarLeft,
                          width: prodBarWidth,
                          height: PROD_H,
                          top: PROD_TOP,
                          borderRadius: 4,
                          background: prodGradient,
                          boxShadow:
                            order.groupId && activeGroupId === order.groupId
                              ? "0 0 0 2px #58a6ff, 0 0 14px rgba(88, 166, 255, 0.55)"
                              : prodShadow,
                          opacity: activeGroupId && order.groupId !== activeGroupId ? 0.35 : 1,
                          display: "flex",
                          alignItems: "center",
                          padding: "0 8px",
                          color: "white",
                          fontSize: 10,
                          fontWeight: 600,
                          cursor: "grab",
                          userSelect: "none",
                          zIndex: order.groupId && activeGroupId === order.groupId ? 5 : 2,
                          transition: drag?.orderId === order._id ? "none" : "left 0.1s, width 0.1s, opacity 0.15s, box-shadow 0.15s",
                          overflow: "hidden",
                        }}
                        onMouseDown={(e) => handleMouseDown(e, "move", order._id)}
                        onMouseEnter={(e) => {
                          openBarTooltip(e.currentTarget.getBoundingClientRect(), order, "production");
                        }}
                        onMouseLeave={() => {
                          closeTimeoutRef.current = setTimeout(() => {
                            setHoveredOrder(null); setHoveredType(null); setTooltipPos(null);
                          }, 250);
                        }}
                      >
                        {/* Resize left */}
                        <div
                          style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 6, cursor: "ew-resize", display: "flex", alignItems: "center", justifyContent: "center" }}
                          onMouseDown={(e) => { e.stopPropagation(); handleMouseDown(e, "resize-start", order._id); }}
                        >
                          <div style={{ width: 2, height: 10, background: "rgba(255,255,255,0.4)", borderRadius: 1 }} />
                        </div>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, textAlign: "center", pointerEvents: "none", fontSize: 10 }}>
                          {isMutatingId === order._id ? "⏳" : (order.customLabel || `${order.orderNumber} · ${order.clientName}`)}
                        </span>
                        {/* Resize right */}
                        <div
                          style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 6, cursor: "ew-resize", display: "flex", alignItems: "center", justifyContent: "center" }}
                          onMouseDown={(e) => { e.stopPropagation(); handleMouseDown(e, "resize-end", order._id); }}
                        >
                          <div style={{ width: 2, height: 10, background: "rgba(255,255,255,0.4)", borderRadius: 1 }} />
                        </div>
                      </div>
                    )}

                    {/* Assembly bar */}
                    {showAsmBar && (
                      <div
                        data-gantt-interactive="true"
                        style={{
                          position: "absolute",
                          left: asmBarLeft,
                          width: asmBarWidth,
                          height: ASM_H,
                          top: ASM_TOP,
                          borderRadius: barsOverlap ? 3 : 4,
                          background: asmGradient,
                          boxShadow:
                            order.groupId && activeGroupId === order.groupId
                              ? "0 0 0 2px #58a6ff, 0 0 14px rgba(88, 166, 255, 0.55)"
                              : asmShadow,
                          opacity: activeGroupId && order.groupId !== activeGroupId ? 0.35 : 1,
                          display: "flex",
                          alignItems: "center",
                          padding: barsOverlap ? "0 6px" : "0 8px",
                          color: "white",
                          fontSize: barsOverlap ? 9 : 10,
                          fontWeight: 600,
                          cursor: "grab",
                          userSelect: "none",
                          zIndex: order.groupId && activeGroupId === order.groupId ? 5 : 2,
                          transition: dragAssembly?.orderId === order._id ? "none" : "left 0.1s, width 0.1s, opacity 0.15s, box-shadow 0.15s",
                          overflow: "hidden",
                        }}
                        onMouseDown={(e) => handleAssemblyMouseDown(e, "move", order._id)}
                        onMouseEnter={(e) => {
                          openBarTooltip(e.currentTarget.getBoundingClientRect(), order, "assembly");
                        }}
                        onMouseLeave={() => {
                          closeTimeoutRef.current = setTimeout(() => {
                            setHoveredOrder(null); setHoveredType(null); setTooltipPos(null);
                          }, 250);
                        }}
                      >
                        {/* Resize left */}
                        <div
                          style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 5, cursor: "ew-resize", display: "flex", alignItems: "center", justifyContent: "center" }}
                          onMouseDown={(e) => { e.stopPropagation(); handleAssemblyMouseDown(e, "resize-start", order._id); }}
                        >
                          <div style={{ width: 2, height: 8, background: "rgba(255,255,255,0.4)", borderRadius: 1 }} />
                        </div>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, textAlign: "center", pointerEvents: "none" }}>
                          {isMutatingAssemblyId === order._id ? "⏳" : (order.customLabel || order.orderNumber)}
                        </span>
                        {/* Resize right */}
                        <div
                          style={{ position: "absolute", right: 0, top: 0, bottom: 0, width: 5, cursor: "ew-resize", display: "flex", alignItems: "center", justifyContent: "center" }}
                          onMouseDown={(e) => { e.stopPropagation(); handleAssemblyMouseDown(e, "resize-end", order._id); }}
                        >
                          <div style={{ width: 2, height: 8, background: "rgba(255,255,255,0.4)", borderRadius: 1 }} />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

          </div>

        </div>

      </div>

      {/* Hover Tooltip / Popover */}
      {hoveredOrder && tooltipPos && (() => {
        const ownerName = hoveredOrder.ownerId ? usersMap.get(hoveredOrder.ownerId) || "" : "";
        const dates = localDates[hoveredOrder._id] || { start: hoveredOrder.productionStartDate, end: hoveredOrder.productionEndDate };
        const duration = (dates.start && dates.end) ? getDaysDiff(dates.start, dates.end) + 1 : 0;
        
        return (
          <div
            ref={tooltipRef}
            onMouseEnter={() => {
              if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
            }}
            onMouseLeave={() => {
              setHoveredOrder(null);
              setHoveredType(null);
              setTooltipPos(null);
            }}
            style={{
              position: "fixed",
              left: tooltipPos.x,
              top: tooltipPos.y,
              transform: tooltipPos.placement === "top" ? "translateY(-100%)" : undefined,
              maxHeight: "calc(100vh - 24px)",
              overflowY: "auto",
              background: "rgba(22, 27, 34, 0.95)",
              backdropFilter: "blur(8px)",
              border: "1px solid #30363d",
              borderRadius: 8,
              padding: "12px 14px",
              boxShadow: "0 8px 32px rgba(0, 0, 0, 0.5)",
              zIndex: 1000,
              minWidth: 260,
              maxWidth: 320,
              pointerEvents: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 8,
              fontSize: 12,
              color: "#c9d1d9",
              fontFamily: "inherit"
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, borderBottom: "1px solid #21262d", paddingBottom: 6 }}>
              {hoveredOrder.customLabel ? (
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontSize: 13.5,
                      fontWeight: 700,
                      color: "#f0f6fc",
                      borderLeft: "2.5px solid #d41d3c",
                      paddingLeft: 7,
                      lineHeight: 1.3,
                      wordBreak: "break-word",
                    }}
                  >
                    {hoveredOrder.customLabel}
                  </div>
                  <div
                    style={{
                      fontFamily: "var(--mono)",
                      fontSize: 11,
                      fontWeight: 500,
                      color: "#8b949e",
                      marginTop: 2,
                      paddingLeft: 9.5,
                    }}
                  >
                    {hoveredOrder.orderNumber}
                  </div>
                </div>
              ) : (
                <span style={{ fontSize: 13, fontWeight: 700, color: "#58a6ff" }}>{hoveredOrder.orderNumber}</span>
              )}
              {duration > 0 && (
                <span style={{ flexShrink: 0, background: "rgba(245, 158, 11, 0.15)", color: "#f59e0b", fontSize: 10, padding: "1px 6px", borderRadius: 4, fontWeight: 600 }}>
                  {duration} dni
                </span>
              )}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div>Klient: <strong style={{ color: "#f0f6fc" }}>{hoveredOrder.clientName}</strong></div>
              {dates.start && dates.end && (
                <div style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  color: hoveredType === "production" ? "#ffffff" : "#8b949e",
                  fontWeight: hoveredType === "production" ? 700 : 400,
                  background: hoveredType === "production" ? "rgba(249, 115, 22, 0.14)" : "transparent",
                  padding: hoveredType === "production" ? "2px 6px" : "0",
                  borderRadius: 4,
                }}>
                  <Calendar size={11} style={{ color: hoveredType === "production" ? "#fb923c" : "#8b949e" }} />
                  <span>Produkcja: <strong style={{ color: hoveredType === "production" ? "#fb923c" : "#f0f6fc", fontWeight: 700 }}>{formatTooltipDate(dates.start)} – {formatTooltipDate(dates.end)}</strong></span>
                </div>
              )}
              {hoveredOrder.deliveryDate && (() => {
                const diff = dates.end ? getDaysDiff(dates.end, hoveredOrder.deliveryDate) : -999;
                const isWarning = dates.end && (diff > 2 || diff < 0);
                const color = isWarning ? "#ef4444" : "#10b981";
                const isSelected = hoveredType === "delivery";
                return (
                  <div style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    color: isSelected ? "#ffffff" : "#8b949e",
                    fontWeight: isSelected ? 700 : 400,
                    background: isSelected ? (isWarning ? "rgba(239, 68, 68, 0.18)" : "rgba(16, 185, 129, 0.18)") : "transparent",
                    padding: isSelected ? "2px 6px" : "0",
                    borderRadius: 4,
                  }}>
                    <Truck size={11} style={{ color }} />
                    <span>
                      Odbiór produkcji: <strong style={{ color, fontWeight: 700 }}>{formatTooltipDate(hoveredOrder.deliveryDate)}</strong>
                      {dates.end && (
                        <span style={{ fontSize: 10, color: isWarning ? "#ff7b72" : "#8b949e", marginLeft: 4 }}>
                          ({diff >= 0 ? `+${diff}` : diff} dni)
                        </span>
                      )}
                    </span>
                  </div>
                );
              })()}
              {(() => {
                const aDates = localAssemblyDates[hoveredOrder._id] || (hoveredOrder.assemblyStartDate && hoveredOrder.assemblyEndDate ? { start: hoveredOrder.assemblyStartDate, end: hoveredOrder.assemblyEndDate } : null);
                if (!aDates) return null;
                const isSelected = hoveredType === "assembly";
                return (
                  <div style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    color: isSelected ? "#ffffff" : "#34d399",
                    fontWeight: isSelected ? 700 : 400,
                    background: isSelected ? "rgba(16, 185, 129, 0.16)" : "transparent",
                    padding: isSelected ? "2px 6px" : "0",
                    borderRadius: 4,
                  }}>
                    <Calendar size={11} style={{ color: isSelected ? "#34d399" : "#10b981" }} />
                    <span>Montaż: <strong style={{ color: isSelected ? "#6ee7b7" : "#34d399", fontWeight: 700 }}>{formatTooltipDate(aDates.start)} – {formatTooltipDate(aDates.end)}</strong></span>
                  </div>
                );
              })()}
              {ownerName && (
                <div style={{ display: "flex", alignItems: "center", gap: 4, color: "#8b949e" }}>
                  <UserCheck size={11} />
                  <span>Opiekun: <strong style={{ color: "#f0f6fc" }}>{ownerName}</strong></span>
                </div>
              )}
              <div style={{ display: "flex", alignItems: "center", gap: 4, color: "#8b949e" }}>
                <Coins size={11} />
                <span>Wartość Netto: <strong style={{ color: "#3fb950" }}>{formatCurrency(hoveredOrder.valueNetto || 0)}</strong></span>
              </div>
            </div>

            {hoveredOrder.projectType && hoveredOrder.projectType.length > 0 && (
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 2 }}>
                {hoveredOrder.projectType.map((t: string) => (
                  <span key={t} style={{ fontSize: 9, background: "#21262d", color: "#8b949e", padding: "1px 6px", borderRadius: 10, border: "1px solid #30363d" }}>
                    {t}
                  </span>
                ))}
              </div>
            )}

            {hoveredOrder.groupId && (() => {
              const siblings = (groupSiblingsMap.get(hoveredOrder.groupId) ?? []).filter(
                (s) => s._id !== hoveredOrder._id,
              );
              return (
                <div style={{ borderTop: "1px solid #21262d", paddingTop: 6, display: "flex", flexDirection: "column", gap: 4 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10.5, fontWeight: 600, color: "#79c0ff" }}>
                    <Link2 size={11} />
                    <span>Grupa: {hoveredOrder.groupName || "Powiązane zlecenia"}</span>
                  </div>
                  {siblings.length > 0 ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 2, paddingLeft: 16 }}>
                      {siblings.map((sib) => (
                        <div key={sib._id} style={{ fontSize: 10.5, color: "#c9d1d9", display: "flex", alignItems: "center", gap: 6 }}>
                          <span style={{ fontFamily: "var(--mono)", color: "#8b949e" }}>{sib.orderNumber}</span>
                          {sib.projectType.length > 0 && (
                            <span style={{ color: "#8b949e" }}>· {sib.projectType.join(", ")}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: 10, color: "#6e7681", paddingLeft: 16 }}>
                      Brak innych powiązanych zleceń w tym filtrze
                    </div>
                  )}
                </div>
              );
            })()}

            {hoveredOrder.notes && (
              <div style={{ borderTop: "1px solid #21262d", paddingTop: 6, fontSize: 11, color: "#8b949e", fontStyle: "italic", overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                {hoveredOrder.notes}
              </div>
            )}

            {/* Remove or add date buttons depending on hovered card */}
            <div style={{ borderTop: "1px solid #21262d", paddingTop: 8, marginTop: 2, display: "flex", flexDirection: "column", gap: 4 }}>
              {hoveredType === "assembly" ? (
                <button
                  type="button"
                  onClick={(e) => handleRemoveAssemblyDates(e, hoveredOrder._id)}
                  style={{
                    width: "100%",
                    background: "rgba(249, 115, 22, 0.1)",
                    color: "#fb923c",
                    border: "1px solid rgba(249, 115, 22, 0.3)",
                    borderRadius: 4,
                    padding: "5px 10px",
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    transition: "all 0.2s"
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = "#f97316";
                    e.currentTarget.style.color = "#ffffff";
                    e.currentTarget.style.borderColor = "transparent";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = "rgba(249, 115, 22, 0.1)";
                    e.currentTarget.style.color = "#fb923c";
                    e.currentTarget.style.borderColor = "rgba(249, 115, 22, 0.3)";
                  }}
                >
                  ✕ Usuń termin montażu
                </button>
              ) : (
                <button
                  type="button"
                  onClick={(e) => handleRemoveDates(e, hoveredOrder._id)}
                  style={{
                    width: "100%",
                    background: "rgba(248, 81, 73, 0.1)",
                    color: "#f85149",
                    border: "1px solid rgba(248, 81, 73, 0.2)",
                    borderRadius: 4,
                    padding: "5px 10px",
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    transition: "all 0.2s"
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = "#f85149";
                    e.currentTarget.style.color = "#ffffff";
                    e.currentTarget.style.borderColor = "transparent";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = "rgba(248, 81, 73, 0.1)";
                    e.currentTarget.style.color = "#f85149";
                    e.currentTarget.style.borderColor = "rgba(248, 81, 73, 0.2)";
                  }}
                >
                  ✕ Usuń termin produkcji
                </button>
              )}

              {/* If assembly dates are missing for this order, provide a quick button to add assembly */}
              {!localAssemblyDates[hoveredOrder._id] && (
                <button
                  type="button"
                  onClick={() => handleAddAssemblyDefault(hoveredOrder._id)}
                  style={{
                    width: "100%",
                    background: "#431407",
                    color: "#ffedd5",
                    border: "1px solid #ea580c",
                    borderRadius: 4,
                    padding: "4px 10px",
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 4,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = "#ea580c";
                    e.currentTarget.style.color = "#ffffff";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = "#431407";
                    e.currentTarget.style.color = "#ffedd5";
                  }}
                >
                  + Dodaj termin montażu
                </button>
              )}
            </div>
          </div>
        );
      })()}
    </div>

    {/* Pre-production Gantt overlay */}
    {preProdOrder && (
      <OrderPreProdGantt
        orderId={preProdOrder.id}
        orderNumber={preProdOrder.orderNumber}
        clientName={preProdOrder.clientName}
        onClose={() => setPreProdOrder(null)}
      />
    )}
    </>
  );
}
