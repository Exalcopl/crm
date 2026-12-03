"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Calendar, LogOut, Search, Truck, X } from "lucide-react";
import type { PublicClientOrder } from "@/convex/clientGantt";
import { addDays, getDaysDiff, localDateStr, type StageKind } from "@/app/admin/_components/gantt-stage-utils";

const STAGE_META: Record<
  StageKind,
  {
    label: string;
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
    color: "#facc15",
    border: "#eab308",
    gradient: "linear-gradient(135deg, #facc15 0%, #eab308 100%)",
    shadow: "0 2px 6px rgba(234, 179, 8, 0.35)",
    barTextColor: "#111827",
  },
  production: {
    label: "Produkcja",
    color: "#fb923c",
    border: "#ea580c",
    gradient: "linear-gradient(135deg, #f97316 0%, #ea580c 100%)",
    shadow: "0 2px 6px rgba(234, 88, 12, 0.3)",
  },
  readyForRelease: {
    label: "Gotowe do wydania",
    color: "#2dd4bf",
    border: "#0d9488",
    gradient: "linear-gradient(135deg, #14b8a6 0%, #0d9488 100%)",
    shadow: "0 2px 6px rgba(20, 184, 166, 0.3)",
  },
  assembly: {
    label: "Montaż",
    color: "#34d399",
    border: "#059669",
    gradient: "linear-gradient(135deg, #10b981 0%, #059669 100%)",
    shadow: "0 2px 6px rgba(16, 185, 129, 0.25)",
  },
  delivery: {
    label: "Odbiór",
    color: "#38bdf8",
    border: "#0284c7",
    gradient: "linear-gradient(135deg, #0ea5e9 0%, #0284c7 100%)",
    shadow: "0 2px 6px rgba(14, 165, 233, 0.3)",
    isSingleDay: true,
  },
};

function formatTooltipDate(dateStr: string): string {
  if (!dateStr) return "—";
  return new Date(dateStr + "T00:00:00").toLocaleDateString("pl-PL", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function ClientGanttView({
  clientName,
  visibleStages,
  orders,
  onLogout,
}: {
  clientName: string;
  visibleStages: StageKind[];
  orders: PublicClientOrder[];
  onLogout: () => void;
}) {
  const [search, setSearch] = useState("");
  const [hoveredOrder, setHoveredOrder] = useState<PublicClientOrder | null>(null);
  const [hoveredStage, setHoveredStage] = useState<StageKind | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{
    x: number;
    y: number;
    anchorTop: number;
    anchorBottom: number;
    placement: "top" | "bottom";
  } | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dayWidth = 48;
  const leftColWidth = 320;
  const rowHeight = 58;
  const PAST_BUFFER_DAYS = 30;
  const TOTAL_TIMELINE_DAYS = 120;
  const EDGE_THRESHOLD_DAYS = 10;
  const SHIFT_CHUNK_DAYS = 30;

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const panStateRef = useRef<{ startX: number; initialScrollLeft: number } | null>(null);
  const isAdjustingTimelineRef = useRef(false);
  const pendingScrollRef = useRef<
    | { type: "absolute"; scrollLeft: number }
    | { type: "delta"; delta: number }
    | null
  >({ type: "absolute", scrollLeft: PAST_BUFFER_DAYS * dayWidth });
  const [isPanning, setIsPanning] = useState(false);

  const todayStr = localDateStr(new Date());
  const [timelineStart, setTimelineStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - (5 + PAST_BUFFER_DAYS));
    return localDateStr(d);
  });

  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    };
  }, []);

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
      if (panStateRef.current) panStateRef.current.initialScrollLeft += shiftPx;
      setTimelineStart((prev) => addDays(prev, -SHIFT_CHUNK_DAYS));
    } else if (maxScrollLeft > thresholdPx * 2 && maxScrollLeft - container.scrollLeft < thresholdPx) {
      isAdjustingTimelineRef.current = true;
      pendingScrollRef.current = { type: "delta", delta: -shiftPx };
      if (panStateRef.current) panStateRef.current.initialScrollLeft -= shiftPx;
      setTimelineStart((prev) => addDays(prev, SHIFT_CHUNK_DAYS));
    }
  };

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
      container.scrollLeft = pan.initialScrollLeft - (e.clientX - pan.startX);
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

  const sortedOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? orders.filter(
          (o) =>
            o.orderNumber.toLowerCase().includes(q) ||
            (o.customLabel && o.customLabel.toLowerCase().includes(q)),
        )
      : orders;

    return [...filtered].sort((a, b) => {
      const aEnd = a.productionEndDate || a.productionStartDate || null;
      const bEnd = b.productionEndDate || b.productionStartDate || null;
      const aBucket = !aEnd ? 2 : aEnd >= todayStr ? 0 : 1;
      const bBucket = !bEnd ? 2 : bEnd >= todayStr ? 0 : 1;
      if (aBucket !== bBucket) return aBucket - bBucket;
      if (aBucket === 0 && aEnd && bEnd) {
        const aStart = a.productionStartDate || aEnd;
        const bStart = b.productionStartDate || bEnd;
        const aEff = aStart > todayStr ? aStart : todayStr;
        const bEff = bStart > todayStr ? bStart : todayStr;
        if (aEff !== bEff) return aEff.localeCompare(bEff);
        if (aEnd !== bEnd) return aEnd.localeCompare(bEnd);
      }
      return a.orderNumber.localeCompare(b.orderNumber);
    });
  }, [orders, search, todayStr]);

  const days = useMemo(() => {
    const weekdayNames = ["Nd", "Pn", "Wt", "Śr", "Cz", "Pt", "Sb"];
    const result: Array<{ dateStr: string; label: string; dayNum: number; isWeekend: boolean; isToday: boolean }> = [];
    for (let i = 0; i < TOTAL_TIMELINE_DAYS; i++) {
      const ds = addDays(timelineStart, i);
      const d = new Date(ds + "T00:00:00");
      const dow = d.getDay();
      result.push({
        dateStr: ds,
        label: weekdayNames[dow],
        dayNum: d.getDate(),
        isWeekend: dow === 0 || dow === 6,
        isToday: ds === todayStr,
      });
    }
    return result;
  }, [timelineStart, todayStr]);

  const monthHeaderGroups = useMemo(() => {
    const groups: Array<{ monthLabel: string; count: number }> = [];
    for (const day of days) {
      const d = new Date(day.dateStr + "T00:00:00");
      const monthName = d.toLocaleDateString("pl-PL", { month: "long", year: "numeric" });
      const label = monthName.charAt(0).toUpperCase() + monthName.slice(1);
      if (groups.length > 0 && groups[groups.length - 1].monthLabel === label) {
        groups[groups.length - 1].count++;
      } else {
        groups.push({ monthLabel: label, count: 1 });
      }
    }
    return groups;
  }, [days]);

  const openBarTooltip = (rect: DOMRect, order: PublicClientOrder, stage: StageKind) => {
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    const margin = 12;
    const estWidth = 280;
    const estHeight = 220;
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const placement: "top" | "bottom" =
      spaceBelow < estHeight + margin && spaceAbove > spaceBelow ? "top" : "bottom";
    const x = Math.max(
      margin,
      Math.min(rect.left + rect.width / 2 - estWidth / 2, window.innerWidth - estWidth - margin),
    );
    setHoveredOrder(order);
    setHoveredStage(stage);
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
    const margin = 12;
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const spaceBelow = window.innerHeight - tooltipPos.anchorBottom - 8;
    const spaceAbove = tooltipPos.anchorTop - 8;
    let nextPlacement = tooltipPos.placement;
    if (tooltipPos.placement === "bottom" && h > spaceBelow - margin && spaceAbove > spaceBelow) {
      nextPlacement = "top";
    } else if (tooltipPos.placement === "top" && h > spaceAbove - margin && spaceBelow > spaceAbove) {
      nextPlacement = "bottom";
    }
    const nextY = nextPlacement === "top" ? tooltipPos.anchorTop - 8 : tooltipPos.anchorBottom + 8;
    const nextX = Math.max(margin, Math.min(tooltipPos.x, window.innerWidth - w - margin));
    if (nextPlacement !== tooltipPos.placement || nextY !== tooltipPos.y || nextX !== tooltipPos.x) {
      setTooltipPos({ ...tooltipPos, x: nextX, y: nextY, placement: nextPlacement });
    }
  }, [hoveredOrder, hoveredStage, tooltipPos]);

  const handleTimelinePanStart = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-gantt-interactive="true"], button, a, input')) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    e.preventDefault();
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    setHoveredOrder(null);
    setHoveredStage(null);
    setTooltipPos(null);
    panStateRef.current = { startX: e.clientX, initialScrollLeft: container.scrollLeft };
    setIsPanning(true);
  };

  return (
    <div
      style={
        {
          display: "flex",
          flexDirection: "column",
          height: "100vh",
          background: "#0d1117",
          color: "#c9d1d9",
          fontFamily: '"Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
          "--mono": 'ui-monospace, "Cascadia Code", "SF Mono", Menlo, monospace',
        } as React.CSSProperties
      }
    >
      {/* Top Bar */}
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          padding: "10px 18px",
          background: "#161b22",
          borderBottom: "1px solid #30363d",
          flexShrink: 0,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <span
            style={{
              width: 28,
              height: 28,
              borderRadius: 7,
              background: "rgba(212, 29, 60, 0.14)",
              border: "1px solid rgba(212, 29, 60, 0.35)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#d41d3c",
              flexShrink: 0,
            }}
          >
            <Calendar size={15} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: "#f0f6fc", lineHeight: 1.2 }}>
              Harmonogram realizacji — {clientName}
            </div>
            <div style={{ fontSize: 11, color: "#8b949e" }}>
              Podgląd wyłącznie do odczytu · {orders.length}{" "}
              {orders.length === 1 ? "zlecenie" : orders.length >= 2 && orders.length <= 4 ? "zlecenia" : "zleceń"}
            </div>
          </div>
        </div>

        {/* Legend + Controls */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 11, color: "#8b949e", flexWrap: "wrap" }}>
            {visibleStages.map((stageKey) => (
              <span key={stageKey} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: STAGE_META[stageKey].isSingleDay ? "50%" : 2,
                    background: STAGE_META[stageKey].border,
                  }}
                />
                {STAGE_META[stageKey].label}
              </span>
            ))}
          </div>

          {orders.length > 1 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                background: "#0d1117",
                border: "1px solid #30363d",
                borderRadius: 6,
                padding: "4px 8px",
              }}
            >
              <Search size={13} style={{ color: "#8b949e" }} />
              <input
                type="text"
                placeholder="Szukaj zlecenia…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{
                  background: "transparent",
                  border: "none",
                  outline: "none",
                  color: "#f0f6fc",
                  fontSize: 12,
                  width: 140,
                }}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  style={{ background: "transparent", border: "none", color: "#8b949e", cursor: "pointer", padding: 0, display: "flex" }}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => centerTimelineOn(addDays(todayStr, -5))}
            style={{
              background: "#21262d",
              border: "1px solid #30363d",
              borderRadius: 6,
              color: "#f0f6fc",
              padding: "5px 10px",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Dziś
          </button>

          <button
            type="button"
            onClick={onLogout}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              background: "#21262d",
              border: "1px solid #30363d",
              borderRadius: 6,
              color: "#c9d1d9",
              padding: "5px 10px",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <LogOut size={13} />
            Wyloguj
          </button>
        </div>
      </header>

      {/* Main Gantt Area */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
        <div
          ref={scrollContainerRef}
          onScroll={checkTimelineEdges}
          style={{ flex: 1, display: "flex", overflow: "auto", position: "relative" }}
        >
          {/* Sticky Left Column */}
          <div
            style={{
              width: leftColWidth,
              flexShrink: 0,
              borderRight: "1px solid #30363d",
              background: "#161b22",
              zIndex: 10,
              position: "sticky",
              left: 0,
            }}
          >
            <div
              style={{
                height: 54,
                borderBottom: "2px solid #30363d",
                display: "flex",
                alignItems: "center",
                padding: "0 16px",
                fontWeight: 600,
                fontSize: 11,
                color: "#8b949e",
                textTransform: "uppercase",
                letterSpacing: "0.5px",
                position: "sticky",
                top: 0,
                zIndex: 15,
                background: "#161b22",
              }}
            >
              Zlecenie
            </div>

            {sortedOrders.map((order) => {
              const earliest =
                order.kompletacjaStartDate ||
                order.productionStartDate ||
                order.readyForReleaseStartDate ||
                order.deliveryDate ||
                order.assemblyStartDate ||
                null;
              return (
                <div
                  key={`left-${order._id}`}
                  style={{
                    height: rowHeight,
                    borderBottom: "1px solid #21262d",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "center",
                    padding: "0 12px 0 16px",
                    background: "#0d1117",
                    gap: 4,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                    {order.customLabel ? (
                      <span
                        style={{
                          fontSize: 12.5,
                          fontWeight: 700,
                          color: "#f0f6fc",
                          borderLeft: "2.5px solid #d41d3c",
                          paddingLeft: 6,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          flex: 1,
                          minWidth: 0,
                        }}
                      >
                        {order.customLabel}
                      </span>
                    ) : (
                      <span
                        style={{
                          fontSize: 12.5,
                          fontWeight: 600,
                          color: "#c9d1d9",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          flex: 1,
                          minWidth: 0,
                        }}
                      >
                        #{order.orderNumber}
                      </span>
                    )}
                    {earliest && (
                      <button
                        type="button"
                        onClick={() => centerTimelineOn(addDays(earliest, -5))}
                        style={{
                          background: "transparent",
                          border: "none",
                          cursor: "pointer",
                          fontSize: 10.5,
                          padding: "1px 4px",
                          color: "#58a6ff",
                          fontWeight: 600,
                          flexShrink: 0,
                        }}
                      >
                        Pokaż
                      </button>
                    )}
                  </div>
                  {(order.customLabel || order.projectType.length > 0) && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                      {order.customLabel && (
                        <span style={{ fontFamily: "var(--mono, monospace)", fontSize: 10, color: "#6e7681" }}>
                          {order.orderNumber}
                        </span>
                      )}
                      {order.projectType.slice(0, 2).map((t) => (
                        <span
                          key={t}
                          style={{
                            fontSize: 9.5,
                            background: "#21262d",
                            color: "#8b949e",
                            padding: "0 5px",
                            borderRadius: 8,
                            border: "1px solid #30363d",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {sortedOrders.length === 0 && (
              <div style={{ padding: 24, textAlign: "center", color: "#8b949e", fontSize: 12 }}>
                Brak aktywnych zleceń na harmonogramie.
              </div>
            )}
          </div>

          {/* Right Timeline Grid */}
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
            {/* Headers */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                height: 54,
                borderBottom: "2px solid #30363d",
                background: "#161b22",
                position: "sticky",
                top: 0,
                zIndex: 10,
              }}
            >
              <div style={{ display: "flex", height: 22, borderBottom: "1px solid #30363d", background: "#0d1117" }}>
                {monthHeaderGroups.map((m, idx) => (
                  <div
                    key={`month-${idx}`}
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
                      textTransform: "uppercase",
                      letterSpacing: "0.5px",
                      overflow: "hidden",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {m.monthLabel ? `📅 ${m.monthLabel}` : m.monthLabel}
                  </div>
                ))}
              </div>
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
                      color: day.isToday ? "#38bdf8" : day.isWeekend ? "#475569" : "#94a3b8",
                    }}
                  >
                    <span style={{ fontSize: 9, textTransform: "uppercase", fontWeight: day.isToday ? 700 : 500 }}>
                      {day.label}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: day.isToday ? 700 : 500 }}>{day.dayNum}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Rows */}
            <div style={{ display: "flex", flexDirection: "column", position: "relative" }}>
              {(() => {
                const todayIdx = days.findIndex((d) => d.isToday);
                if (todayIdx === -1) return null;
                return (
                  <div
                    style={{
                      position: "absolute",
                      top: 0,
                      bottom: 0,
                      left: todayIdx * dayWidth + dayWidth / 2 - 1,
                      width: 2,
                      background: "#38bdf8",
                      boxShadow: "0 0 6px rgba(56, 189, 248, 0.4)",
                      zIndex: 2,
                      pointerEvents: "none",
                    }}
                  />
                );
              })()}

              {sortedOrders.map((order) => {
                type BarItem = {
                  stage: StageKind;
                  start: string;
                  end: string;
                  left: number;
                  width: number;
                  lane: number;
                };
                const rawBars: Array<Omit<BarItem, "lane">> = [];
                if (order.kompletacjaStartDate && order.kompletacjaEndDate) {
                  rawBars.push({
                    stage: "kompletacja",
                    start: order.kompletacjaStartDate,
                    end: order.kompletacjaEndDate,
                    left: getDaysDiff(timelineStart, order.kompletacjaStartDate) * dayWidth,
                    width: (getDaysDiff(order.kompletacjaStartDate, order.kompletacjaEndDate) + 1) * dayWidth,
                  });
                }
                if (order.productionStartDate && order.productionEndDate) {
                  rawBars.push({
                    stage: "production",
                    start: order.productionStartDate,
                    end: order.productionEndDate,
                    left: getDaysDiff(timelineStart, order.productionStartDate) * dayWidth,
                    width: (getDaysDiff(order.productionStartDate, order.productionEndDate) + 1) * dayWidth,
                  });
                }
                if (order.readyForReleaseStartDate && order.readyForReleaseEndDate) {
                  rawBars.push({
                    stage: "readyForRelease",
                    start: order.readyForReleaseStartDate,
                    end: order.readyForReleaseEndDate,
                    left: getDaysDiff(timelineStart, order.readyForReleaseStartDate) * dayWidth,
                    width: (getDaysDiff(order.readyForReleaseStartDate, order.readyForReleaseEndDate) + 1) * dayWidth,
                  });
                }
                if (order.deliveryDate) {
                  rawBars.push({
                    stage: "delivery",
                    start: order.deliveryDate,
                    end: order.deliveryDate,
                    left: getDaysDiff(timelineStart, order.deliveryDate) * dayWidth,
                    width: dayWidth,
                  });
                }
                if (order.assemblyStartDate && order.assemblyEndDate) {
                  rawBars.push({
                    stage: "assembly",
                    start: order.assemblyStartDate,
                    end: order.assemblyEndDate,
                    left: getDaysDiff(timelineStart, order.assemblyStartDate) * dayWidth,
                    width: (getDaysDiff(order.assemblyStartDate, order.assemblyEndDate) + 1) * dayWidth,
                  });
                }

                const sortedRawBars = [...rawBars].sort((a, b) =>
                  a.start !== b.start ? a.start.localeCompare(b.start) : a.end.localeCompare(b.end),
                );

                const visibleBars: Array<BarItem & { clusterLanes: number }> = [];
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
                  const slice = sortedRawBars.slice(clusterStartIdx, clusterEndIdx);
                  const laneEnds: string[] = [];
                  const assigned = slice.map((b) => {
                    let laneIdx = laneEnds.findIndex((lastEnd) => lastEnd < b.start);
                    if (laneIdx === -1) {
                      laneIdx = laneEnds.length;
                      laneEnds.push(b.end);
                    } else {
                      laneEnds[laneIdx] = b.end;
                    }
                    return { ...b, lane: laneIdx };
                  });
                  const clusterLanes = Math.max(1, laneEnds.length);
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
                    return { top: Math.round((rowHeight - totalH) / 2) + lane * (height + gap), height, fontSize: 9.5, radius: 3 };
                  }
                  const gap = 2;
                  const height = Math.max(11, Math.floor((rowHeight - 6 - (clusterLanes - 1) * gap) / clusterLanes));
                  const totalH = clusterLanes * height + (clusterLanes - 1) * gap;
                  return { top: Math.round((rowHeight - totalH) / 2) + lane * (height + gap), height, fontSize: 8.5, radius: 3 };
                };

                const connectors: Array<{ left: number; width: number; top: number; color: string }> = [];
                if (visibleBars.length > 1) {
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

                    {visibleBars.map((bar) => {
                      const meta = STAGE_META[bar.stage];
                      const geom = getBarGeometry(bar.lane, bar.clusterLanes);
                      const isSingle = Boolean(meta.isSingleDay);
                      return (
                        <div
                          key={`bar-${bar.stage}`}
                          data-gantt-interactive="true"
                          style={{
                            position: "absolute",
                            left: bar.left,
                            width: bar.width,
                            height: geom.height,
                            top: geom.top,
                            borderRadius: geom.radius,
                            background: meta.gradient,
                            boxShadow: meta.shadow,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            padding: isSingle ? "0 4px" : "0 7px",
                            color: meta.barTextColor || "white",
                            fontSize: geom.fontSize,
                            fontWeight: 700,
                            userSelect: "none",
                            zIndex: 2,
                            overflow: "hidden",
                            whiteSpace: "nowrap",
                          }}
                          onMouseEnter={(e) => openBarTooltip(e.currentTarget.getBoundingClientRect(), order, bar.stage)}
                          onMouseLeave={() => {
                            closeTimeoutRef.current = setTimeout(() => {
                              setHoveredOrder(null);
                              setHoveredStage(null);
                              setTooltipPos(null);
                            }, 200);
                          }}
                        >
                          {isSingle ? (
                            <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: "0.03em" }}>ODBIÓR</span>
                          ) : bar.width < 130 ? (
                            <span style={{ fontSize: 9.5, fontWeight: 800, overflow: "hidden", textOverflow: "ellipsis" }}>
                              {meta.label.toUpperCase()}
                            </span>
                          ) : (
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, overflow: "hidden" }}>
                              <span
                                style={{
                                  padding: "1px 5px",
                                  borderRadius: 3,
                                  fontSize: 8.5,
                                  fontWeight: 800,
                                  background: meta.barTextColor ? "rgba(0,0,0,0.16)" : "rgba(0,0,0,0.28)",
                                  flexShrink: 0,
                                }}
                              >
                                {meta.label.toUpperCase()}
                              </span>
                              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                                {order.customLabel || order.orderNumber}
                              </span>
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Read-only Tooltip */}
      {hoveredOrder && tooltipPos && (
        <div
          ref={tooltipRef}
          onMouseEnter={() => {
            if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
          }}
          onMouseLeave={() => {
            setHoveredOrder(null);
            setHoveredStage(null);
            setTooltipPos(null);
          }}
          style={{
            position: "fixed",
            left: tooltipPos.x,
            top: tooltipPos.y,
            transform: tooltipPos.placement === "top" ? "translateY(-100%)" : undefined,
            background: "rgba(22, 27, 34, 0.96)",
            backdropFilter: "blur(8px)",
            border: "1px solid #30363d",
            borderRadius: 8,
            padding: "12px 14px",
            boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
            zIndex: 1000,
            minWidth: 250,
            maxWidth: 310,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            fontSize: 12,
            color: "#c9d1d9",
          }}
        >
          <div style={{ borderBottom: "1px solid #21262d", paddingBottom: 6 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: "#f0f6fc" }}>
              {hoveredOrder.customLabel || hoveredOrder.orderNumber}
            </div>
            {hoveredOrder.customLabel && (
              <div style={{ fontSize: 11, color: "#8b949e", marginTop: 2 }}>{hoveredOrder.orderNumber}</div>
            )}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {hoveredOrder.kompletacjaStartDate && hoveredOrder.kompletacjaEndDate && (
              <div style={{ display: "flex", alignItems: "center", gap: 5, fontWeight: hoveredStage === "kompletacja" ? 700 : 400, color: "#fde047" }}>
                <Calendar size={11} />
                <span>
                  Kompletacja: {formatTooltipDate(hoveredOrder.kompletacjaStartDate)} –{" "}
                  {formatTooltipDate(hoveredOrder.kompletacjaEndDate)}
                </span>
              </div>
            )}
            {hoveredOrder.productionStartDate && hoveredOrder.productionEndDate && (
              <div style={{ display: "flex", alignItems: "center", gap: 5, fontWeight: hoveredStage === "production" ? 700 : 400, color: "#fb923c" }}>
                <Calendar size={11} />
                <span>
                  Produkcja: {formatTooltipDate(hoveredOrder.productionStartDate)} –{" "}
                  {formatTooltipDate(hoveredOrder.productionEndDate)}
                </span>
              </div>
            )}
            {hoveredOrder.readyForReleaseStartDate && hoveredOrder.readyForReleaseEndDate && (
              <div style={{ display: "flex", alignItems: "center", gap: 5, fontWeight: hoveredStage === "readyForRelease" ? 700 : 400, color: "#2dd4bf" }}>
                <Calendar size={11} />
                <span>
                  Gotowe do wydania: {formatTooltipDate(hoveredOrder.readyForReleaseStartDate)} –{" "}
                  {formatTooltipDate(hoveredOrder.readyForReleaseEndDate)}
                </span>
              </div>
            )}
            {hoveredOrder.deliveryDate && (
              <div style={{ display: "flex", alignItems: "center", gap: 5, fontWeight: hoveredStage === "delivery" ? 700 : 400, color: "#38bdf8" }}>
                <Truck size={11} />
                <span>Odbiór: {formatTooltipDate(hoveredOrder.deliveryDate)}</span>
              </div>
            )}
            {hoveredOrder.assemblyStartDate && hoveredOrder.assemblyEndDate && (
              <div style={{ display: "flex", alignItems: "center", gap: 5, fontWeight: hoveredStage === "assembly" ? 700 : 400, color: "#34d399" }}>
                <Calendar size={11} />
                <span>
                  Montaż: {formatTooltipDate(hoveredOrder.assemblyStartDate)} –{" "}
                  {formatTooltipDate(hoveredOrder.assemblyEndDate)}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
