"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  RotateCcw,
  X,
} from "lucide-react";

type StatusFilter = "pending" | "picked_up" | "all";

interface StageBadgeView {
  _id: string;
  name: string;
  color: string;
  productionStartDate?: string;
}

interface ExpandableItemView {
  id: string;
  description: string;
  startDate?: string;
  pickupDate?: string;
  pickedUp?: boolean;
  pickedUpAt?: number;
  stages?: StageBadgeView[];
  inBacklog?: boolean;
}

interface ExpandableOrderView {
  _id: Id<"orders">;
  orderNumber: string;
  clientName: string;
  items: ExpandableItemView[];
}

interface DashboardExpandableCardProps {
  title: string;
  accentColor: string;
  accentBarColor: string;
  orders: ExpandableOrderView[] | undefined;
  startLabel: string;
  pickupLabel: string;
  dateTriggerTitle: string;
  emptyOrdersText: string;
  emptyFilteredText: string;
  invalidDatesError: string;
  savedDatesSuccess: string;
  pickedUpSuccess: string;
  undoPickedUpSuccess: string;
  onSaveItemDates: (
    orderId: Id<"orders">,
    itemId: string,
    startDate: string | null,
    pickupDate: string | null
  ) => Promise<void>;
  onToggleItemPickedUp: (
    orderId: Id<"orders">,
    itemId: string,
    nextVal: boolean
  ) => Promise<void>;
}

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return "—";
  const parts = dateStr.split("-");
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}.${parts[1]}`;
}

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getDaysUntilDate(isoDate: string): number | null {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const targetUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

function formatFullDatePl(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function getProductionBadgeMeta(
  earliestProdStart: string | undefined,
  hasStages: boolean,
  isDone: boolean
): {
  label: string;
  color: string;
  bg: string;
  border: string;
  title: string;
} | null {
  const daysUntilProd = earliestProdStart ? getDaysUntilDate(earliestProdStart) : null;
  let color = "#8b949e";
  let bg = "rgba(255, 255, 255, 0.04)";
  let border = "rgba(255, 255, 255, 0.08)";

  if (daysUntilProd !== null && earliestProdStart) {
    let label: string;
    if (daysUntilProd > 1) {
      label = `za ${daysUntilProd} dni do prod.`;
      if (!isDone && daysUntilProd <= 3) {
        color = "#f59e0b";
        bg = "rgba(245, 158, 11, 0.1)";
        border = "rgba(245, 158, 11, 0.28)";
      }
    } else if (daysUntilProd === 1) {
      label = "jutro prod.";
      if (!isDone) {
        color = "#f59e0b";
        bg = "rgba(245, 158, 11, 0.12)";
        border = "rgba(245, 158, 11, 0.32)";
      }
    } else if (daysUntilProd === 0) {
      label = "produkcja dziś";
      if (!isDone) {
        color = "#f59e0b";
        bg = "rgba(245, 158, 11, 0.14)";
        border = "rgba(245, 158, 11, 0.35)";
      }
    } else {
      const overdue = Math.abs(daysUntilProd);
      label = `prod. ${overdue} ${overdue === 1 ? "dzień" : "dni"} temu`;
      if (!isDone) {
        color = "#f87171";
        bg = "rgba(248, 113, 113, 0.1)";
        border = "rgba(248, 113, 113, 0.28)";
      }
    }
    return {
      label,
      color,
      bg,
      border,
      title: `Start produkcji: ${formatFullDatePl(earliestProdStart)}`,
    };
  }

  if (hasStages) {
    return {
      label: "brak daty prod.",
      color,
      bg,
      border,
      title: "Etap nie ma jeszcze zaplanowanej daty produkcji w harmonogramie",
    };
  }

  return null;
}

function DashboardExpandableCard({
  title,
  accentColor,
  accentBarColor,
  orders,
  startLabel,
  pickupLabel,
  dateTriggerTitle,
  emptyOrdersText,
  emptyFilteredText,
  invalidDatesError,
  savedDatesSuccess,
  pickedUpSuccess,
  undoPickedUpSuccess,
  onSaveItemDates,
  onToggleItemPickedUp,
}: DashboardExpandableCardProps) {
  const [filter, setFilter] = useState<StatusFilter>("pending");
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftStartDate, setDraftStartDate] = useState("");
  const [draftPickupDate, setDraftPickupDate] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [hoveredItemKey, setHoveredItemKey] = useState<string | null>(null);

  const ordersList = useMemo(() => orders ?? [], [orders]);

  const counts = useMemo(() => {
    let total = 0;
    let pickedUp = 0;
    for (const o of ordersList) {
      for (const it of o.items) {
        total += 1;
        if (it.pickedUp) pickedUp += 1;
      }
    }
    return { total, pickedUp, pending: total - pickedUp };
  }, [ordersList]);

  const filteredOrders = useMemo(() => {
    return ordersList
      .map((o) => {
        const matchingItems = o.items.filter((it) => {
          if (filter === "pending" && it.pickedUp) return false;
          if (filter === "picked_up" && !it.pickedUp) return false;
          return true;
        });
        const totalInOrder = o.items.length;
        const pickedInOrder = o.items.filter((it) => Boolean(it.pickedUp)).length;
        return {
          ...o,
          visibleItems: matchingItems,
          totalInOrder,
          pickedInOrder,
        };
      })
      .filter((o) => o.visibleItems.length > 0);
  }, [ordersList, filter]);

  const visibleItemsCount = useMemo(
    () => filteredOrders.reduce((acc, o) => acc + o.visibleItems.length, 0),
    [filteredOrders]
  );

  function toggleExpand(orderId: string) {
    setExpandedOrderIds((prev) => ({
      ...prev,
      [orderId]: !prev[orderId],
    }));
  }

  function openDateEditor(orderId: Id<"orders">, item: ExpandableItemView) {
    const key = `${orderId}:${item.id}`;
    setEditingKey(key);
    setDraftStartDate(item.startDate || todayIso());
    setDraftPickupDate(item.pickupDate || item.startDate || todayIso());
  }

  async function handleSaveDates(orderId: Id<"orders">, itemId: string) {
    if (draftStartDate && draftPickupDate && draftStartDate > draftPickupDate) {
      toast.error(invalidDatesError);
      return;
    }
    const key = `${orderId}:${itemId}`;
    setBusyKey(key);
    try {
      await onSaveItemDates(orderId, itemId, draftStartDate || null, draftPickupDate || null);
      toast.success(savedDatesSuccess);
      setEditingKey(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu terminów");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleTogglePickedUp(
    orderId: Id<"orders">,
    itemId: string,
    nextVal: boolean
  ) {
    const key = `${orderId}:${itemId}`;
    setBusyKey(key);
    try {
      await onToggleItemPickedUp(orderId, itemId, nextVal);
      toast.success(nextVal ? pickedUpSuccess : undoPickedUpSuccess);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd aktualizacji odbioru");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <section
      style={{
        width: "100%",
        maxWidth: 720,
        background: "#11161d",
        border: "1px solid rgba(255, 255, 255, 0.07)",
        borderRadius: 10,
        overflow: "hidden",
      }}
    >
      {/* Minimal Header */}
      <div
        style={{
          padding: "12px 16px",
          borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: accentColor,
              }}
            />
            <span
              style={{
                fontSize: 13.5,
                fontWeight: 600,
                color: "#f0f6fc",
                letterSpacing: "-0.01em",
              }}
            >
              {title}
            </span>
            <span style={{ fontSize: 12, color: "#6e7681" }}>
              {visibleItemsCount}
            </span>
          </div>

          {/* Minimal Segmented Filter */}
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 2,
              padding: 2,
              borderRadius: 7,
              background: "rgba(255, 255, 255, 0.03)",
            }}
          >
            {(
              [
                { id: "pending", label: "Do realizacji", count: counts.pending },
                { id: "picked_up", label: "Odebrane", count: counts.pickedUp },
                { id: "all", label: "Wszystkie", count: counts.total },
              ] as Array<{ id: StatusFilter; label: string; count: number }>
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  style={{
                    padding: "3px 9px",
                    borderRadius: 5,
                    border: "none",
                    fontSize: 11.5,
                    fontWeight: active ? 600 : 500,
                    cursor: "pointer",
                    background: active ? "rgba(255, 255, 255, 0.09)" : "transparent",
                    color: active ? "#f0f6fc" : "#8b949e",
                    transition: "background 0.12s, color 0.12s",
                  }}
                >
                  {tab.label}
                  <span style={{ marginLeft: 5, opacity: 0.6, fontSize: 10.5 }}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Expandable Orders -> Individual Items */}
      {orders === undefined ? (
        <div style={{ padding: "28px 16px", textAlign: "center", color: "#6e7681", fontSize: 12.5 }}>
          Ładowanie…
        </div>
      ) : filteredOrders.length === 0 ? (
        <div style={{ padding: "28px 16px", textAlign: "center", color: "#6e7681", fontSize: 12.5 }}>
          {ordersList.length === 0 ? emptyOrdersText : emptyFilteredText}
        </div>
      ) : (
        <div>
          {filteredOrders.map((order, orderIdx) => {
            const isExpanded = Boolean(expandedOrderIds[order._id]);
            const allOrderPicked = order.pickedInOrder === order.totalInOrder;
            const progressPct =
              order.totalInOrder > 0
                ? Math.round((order.pickedInOrder / order.totalInOrder) * 100)
                : 0;

            const relevantItemsForNextProd = order.items.some((it) => !it.pickedUp)
              ? order.items.filter((it) => !it.pickedUp)
              : order.items;
            const hasAnyOrderStages = relevantItemsForNextProd.some(
              (it) => it.stages && it.stages.length > 0
            );
            const nearestOrderProdStart = relevantItemsForNextProd
              .flatMap((it) => it.stages ?? [])
              .map((s) => s.productionStartDate)
              .filter((d): d is string => Boolean(d))
              .sort()[0];
            const orderProdMeta = getProductionBadgeMeta(
              nearestOrderProdStart,
              hasAnyOrderStages,
              allOrderPicked
            );

            return (
              <div
                key={order._id}
                style={{
                  borderTop: orderIdx === 0 ? "none" : "1px solid rgba(255, 255, 255, 0.06)",
                }}
              >
                {/* Order Group Header (clickable to expand/collapse, collapsed by default) */}
                <div
                  onClick={() => toggleExpand(order._id)}
                  style={{
                    padding: "10px 16px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    background: isExpanded ? "rgba(255, 255, 255, 0.025)" : "transparent",
                    cursor: "pointer",
                    userSelect: "none",
                    transition: "background 0.12s",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      minWidth: 0,
                      flex: 1,
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        color: "#6e7681",
                        flexShrink: 0,
                      }}
                    >
                      {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </span>
                    <Link
                      href={`/admin/zlecenia/${order._id}`}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 12,
                        fontWeight: 600,
                        color: "#8b949e",
                        textDecoration: "none",
                        flexShrink: 0,
                      }}
                    >
                      {order.orderNumber}
                    </Link>
                    <Link
                      href={`/admin/zlecenia/${order._id}`}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        color: allOrderPicked ? "#8b949e" : "#e6edf3",
                        textDecoration: "none",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {order.clientName}
                    </Link>
                  </div>

                  {/* Right: Nearest Production Countdown + Progress Bar */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      flexShrink: 0,
                    }}
                  >
                    {orderProdMeta && (
                      <span
                        title={orderProdMeta.title}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          padding: "1px 7px",
                          borderRadius: 999,
                          fontSize: 10.5,
                          fontWeight: 500,
                          lineHeight: 1.5,
                          color: orderProdMeta.color,
                          background: orderProdMeta.bg,
                          border: `1px solid ${orderProdMeta.border}`,
                          whiteSpace: "nowrap",
                        }}
                      >
                        {orderProdMeta.label}
                      </span>
                    )}

                    <div
                      title={`Odebrano ${order.pickedInOrder} z ${order.totalInOrder} (${progressPct}%)`}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 7,
                        flexShrink: 0,
                      }}
                    >
                      <div
                        style={{
                          width: 56,
                          height: 5,
                          borderRadius: 999,
                          background: "rgba(255, 255, 255, 0.08)",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${progressPct}%`,
                            height: "100%",
                            borderRadius: 999,
                            background: allOrderPicked ? "#34d399" : accentColor,
                            transition: "width 0.2s ease",
                          }}
                        />
                      </div>
                      <span
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 11,
                          fontWeight: 600,
                          color: allOrderPicked ? "#34d399" : "#8b949e",
                          minWidth: 26,
                          textAlign: "right",
                        }}
                      >
                        {order.pickedInOrder}/{order.totalInOrder}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Expanded Individual Items */}
                {isExpanded && (
                  <div>
                    {order.visibleItems.map((item) => {
                      const itemKey = `${order._id}:${item.id}`;
                      const isEditing = editingKey === itemKey;
                      const isBusy = busyKey === itemKey;
                      const isPickedUp = Boolean(item.pickedUp);
                      const isHovered = hoveredItemKey === itemKey;
                      const hasAnyDate = Boolean(item.startDate || item.pickupDate);

                      return (
                        <div
                          key={item.id}
                          onMouseEnter={() => setHoveredItemKey(itemKey)}
                          onMouseLeave={() =>
                            setHoveredItemKey((prev) => (prev === itemKey ? null : prev))
                          }
                          style={{
                            borderTop: "1px solid rgba(255, 255, 255, 0.04)",
                            background: isHovered ? "rgba(255, 255, 255, 0.025)" : "transparent",
                            transition: "background 0.12s",
                          }}
                        >
                          <div
                            style={{
                              padding: "10px 16px 10px 16px",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 14,
                              flexWrap: "wrap",
                            }}
                          >
                            {/* Vertical Stage Strip + Prominent Description & Days-to-Production Badge */}
                            <div
                              style={{
                                display: "flex",
                                alignItems: "stretch",
                                gap: 10,
                                minWidth: 200,
                                flex: 1,
                              }}
                            >
                              {item.stages && item.stages.length > 0 ? (
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "stretch",
                                    gap: 4,
                                    flexShrink: 0,
                                  }}
                                >
                                  {item.stages.map((stage) => (
                                    <span
                                      key={stage._id}
                                      title={stage.name}
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        width: 22,
                                        minHeight: 46,
                                        padding: "5px 0",
                                        borderRadius: 5,
                                        background: `${stage.color}22`,
                                        border: `1px solid ${stage.color}55`,
                                        color: stage.color,
                                        fontSize: 10,
                                        fontWeight: 700,
                                        letterSpacing: "0.03em",
                                        lineHeight: 1,
                                        writingMode: "vertical-rl",
                                        transform: "rotate(180deg)",
                                        whiteSpace: "nowrap",
                                        opacity: isPickedUp ? 0.55 : 1,
                                        flexShrink: 0,
                                      }}
                                    >
                                      {stage.name}
                                    </span>
                                  ))}
                                </div>
                              ) : item.inBacklog ? (
                                <span
                                  title="Backlog"
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    width: 22,
                                    minHeight: 46,
                                    padding: "5px 0",
                                    borderRadius: 5,
                                    background: "rgba(255, 255, 255, 0.05)",
                                    border: "1px solid rgba(255, 255, 255, 0.14)",
                                    color: "#8b949e",
                                    fontSize: 10,
                                    fontWeight: 700,
                                    letterSpacing: "0.03em",
                                    lineHeight: 1,
                                    writingMode: "vertical-rl",
                                    transform: "rotate(180deg)",
                                    whiteSpace: "nowrap",
                                    opacity: isPickedUp ? 0.55 : 1,
                                    flexShrink: 0,
                                  }}
                                >
                                  Backlog
                                </span>
                              ) : (
                                <span
                                  style={{
                                    width: 3,
                                    minHeight: 18,
                                    alignSelf: "stretch",
                                    borderRadius: 2,
                                    background: isPickedUp
                                      ? "rgba(52, 211, 153, 0.45)"
                                      : accentBarColor,
                                    flexShrink: 0,
                                  }}
                                />
                              )}
                              <div
                                style={{
                                  display: "flex",
                                  flexDirection: "column",
                                  justifyContent: "center",
                                  gap: 6,
                                  minWidth: 0,
                                  flex: 1,
                                }}
                              >
                                <span
                                  style={{
                                    fontSize: 13,
                                    fontWeight: 500,
                                    lineHeight: 1.4,
                                    color: isPickedUp ? "#8b949e" : "#f0f6fc",
                                    textDecoration: isPickedUp ? "line-through" : "none",
                                    wordBreak: "break-word",
                                  }}
                                >
                                  {item.description}
                                </span>
                                {item.stages &&
                                  item.stages.length > 0 &&
                                  (() => {
                                    const earliestProdStart = item.stages
                                      ?.map((s) => s.productionStartDate)
                                      .filter((d): d is string => Boolean(d))
                                      .sort()[0];
                                    const daysUntilProd = earliestProdStart
                                      ? getDaysUntilDate(earliestProdStart)
                                      : null;

                                    let prodLabel: string | null = null;
                                    let prodColor = "#8b949e";
                                    let prodBg = "rgba(255, 255, 255, 0.04)";
                                    let prodBorder = "rgba(255, 255, 255, 0.08)";
                                    let isProminent = false;

                                    if (daysUntilProd !== null) {
                                      isProminent = !isPickedUp;
                                      if (daysUntilProd > 1) {
                                        prodLabel = `za ${daysUntilProd} dni do prod.`;
                                        if (!isPickedUp) {
                                          if (daysUntilProd <= 3) {
                                            prodColor = "#fbbf24";
                                            prodBg = "rgba(245, 158, 11, 0.18)";
                                            prodBorder = "rgba(245, 158, 11, 0.45)";
                                          } else if (daysUntilProd <= 7) {
                                            prodColor = "#38bdf8";
                                            prodBg = "rgba(56, 189, 248, 0.15)";
                                            prodBorder = "rgba(56, 189, 248, 0.4)";
                                          } else {
                                            prodColor = "#e2e8f0";
                                            prodBg = "rgba(148, 163, 184, 0.18)";
                                            prodBorder = "rgba(148, 163, 184, 0.4)";
                                          }
                                        }
                                      } else if (daysUntilProd === 1) {
                                        prodLabel = "jutro prod.";
                                        if (!isPickedUp) {
                                          prodColor = "#fbbf24";
                                          prodBg = "rgba(245, 158, 11, 0.18)";
                                          prodBorder = "rgba(245, 158, 11, 0.45)";
                                        }
                                      } else if (daysUntilProd === 0) {
                                        prodLabel = "produkcja dziś";
                                        if (!isPickedUp) {
                                          prodColor = "#fbbf24";
                                          prodBg = "rgba(245, 158, 11, 0.2)";
                                          prodBorder = "rgba(245, 158, 11, 0.5)";
                                        }
                                      } else {
                                        const overdue = Math.abs(daysUntilProd);
                                        prodLabel = `prod. ${overdue} ${overdue === 1 ? "dzień" : "dni"} temu`;
                                        if (!isPickedUp) {
                                          prodColor = "#fca5a5";
                                          prodBg = "rgba(239, 68, 68, 0.18)";
                                          prodBorder = "rgba(248, 113, 113, 0.45)";
                                        }
                                      }
                                    } else {
                                      prodLabel = "brak daty prod.";
                                    }

                                    if (!prodLabel) return null;

                                    return (
                                      <div
                                        style={{
                                          display: "flex",
                                          flexWrap: "wrap",
                                          alignItems: "center",
                                          gap: 6,
                                        }}
                                      >
                                        <span
                                          title={
                                            earliestProdStart
                                              ? `Start produkcji etapu: ${formatFullDatePl(earliestProdStart)}`
                                              : "Etap nie ma jeszcze zaplanowanej daty produkcji w harmonogramie"
                                          }
                                          style={{
                                            display: "inline-flex",
                                            alignItems: "center",
                                            gap: 5,
                                            padding: isProminent ? "3px 9px" : "2px 7px",
                                            borderRadius: 6,
                                            fontSize: isProminent ? 12 : 11,
                                            fontWeight: isProminent ? 700 : 500,
                                            lineHeight: 1.35,
                                            color: prodColor,
                                            background: prodBg,
                                            border: `1px solid ${prodBorder}`,
                                            whiteSpace: "nowrap",
                                          }}
                                        >
                                          <Clock size={12} style={{ flexShrink: 0 }} />
                                          {prodLabel}
                                        </span>
                                      </div>
                                    );
                                  })()}
                              </div>
                            </div>

                            {/* Per-Item Date Trigger & Pickup Action */}
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 10,
                                flexShrink: 0,
                              }}
                            >
                              <button
                                type="button"
                                disabled={isBusy}
                                title={dateTriggerTitle}
                                onClick={() =>
                                  isEditing ? setEditingKey(null) : openDateEditor(order._id, item)
                                }
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 6,
                                  padding: "4px 9px",
                                  borderRadius: 6,
                                  border: `1px solid ${
                                    isEditing ? "rgba(255,255,255,0.18)" : "transparent"
                                  }`,
                                  background: isEditing
                                    ? "rgba(255, 255, 255, 0.06)"
                                    : hasAnyDate
                                      ? "rgba(255, 255, 255, 0.03)"
                                      : "transparent",
                                  color: hasAnyDate ? "#c9d1d9" : "#6e7681",
                                  fontSize: 12,
                                  fontWeight: 500,
                                  cursor: isBusy ? "not-allowed" : "pointer",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                <Calendar size={13} style={{ opacity: 0.7 }} />
                                {hasAnyDate ? (
                                  <span>
                                    {formatShortDate(item.startDate)}
                                    <span style={{ margin: "0 5px", color: "#484f58" }}>→</span>
                                    {formatShortDate(item.pickupDate)}
                                  </span>
                                ) : (
                                  <span>Ustaw termin</span>
                                )}
                              </button>

                              {isPickedUp ? (
                                <div
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 6,
                                  }}
                                >
                                  <span
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 5,
                                      fontSize: 12,
                                      fontWeight: 500,
                                      color: "#34d399",
                                      padding: "4px 6px",
                                    }}
                                  >
                                    <Check size={13} />
                                    <span>
                                      Odebrano
                                      {item.pickedUpAt
                                        ? ` · ${new Date(item.pickedUpAt).toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit" })}`
                                        : ""}
                                    </span>
                                  </span>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    title="Cofnij potwierdzenie odbioru"
                                    onClick={() =>
                                      void handleTogglePickedUp(order._id, item.id, false)
                                    }
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      width: 24,
                                      height: 24,
                                      borderRadius: 5,
                                      border: "none",
                                      background: "transparent",
                                      color: "#6e7681",
                                      cursor: isBusy ? "not-allowed" : "pointer",
                                    }}
                                  >
                                    <RotateCcw size={12} />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleTogglePickedUp(order._id, item.id, true)
                                  }
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 5,
                                    padding: "4px 10px",
                                    borderRadius: 6,
                                    border: "1px solid rgba(52, 211, 153, 0.3)",
                                    background: "rgba(16, 185, 129, 0.08)",
                                    color: "#34d399",
                                    fontSize: 12,
                                    fontWeight: 500,
                                    cursor: isBusy ? "not-allowed" : "pointer",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  <Check size={13} />
                                  <span>Potwierdź odbiór</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Per-Item Inline Date Editor */}
                          {isEditing && (
                            <div
                              style={{
                                padding: "8px 16px 12px 39px",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "flex-end",
                                gap: 10,
                                flexWrap: "wrap",
                                background: "rgba(255, 255, 255, 0.015)",
                              }}
                            >
                              <label
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 6,
                                  fontSize: 11.5,
                                  color: "#8b949e",
                                }}
                              >
                                <span>{startLabel}</span>
                                <input
                                  type="date"
                                  value={draftStartDate}
                                  onClick={(e) => {
                                    try {
                                      (e.currentTarget as HTMLInputElement).showPicker?.();
                                    } catch {}
                                  }}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setDraftStartDate(v);
                                    if (draftPickupDate && v && draftPickupDate < v) {
                                      setDraftPickupDate(v);
                                    }
                                  }}
                                  style={{
                                    background: "#0d1117",
                                    border: "1px solid rgba(255, 255, 255, 0.1)",
                                    color: "#e6edf3",
                                    borderRadius: 5,
                                    padding: "3px 7px",
                                    fontSize: 12,
                                    colorScheme: "dark",
                                    cursor: "pointer",
                                  }}
                                />
                              </label>

                              <label
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 6,
                                  fontSize: 11.5,
                                  color: "#8b949e",
                                }}
                              >
                                <span>{pickupLabel}</span>
                                <input
                                  type="date"
                                  value={draftPickupDate}
                                  onClick={(e) => {
                                    try {
                                      (e.currentTarget as HTMLInputElement).showPicker?.();
                                    } catch {}
                                  }}
                                  onChange={(e) => setDraftPickupDate(e.target.value)}
                                  style={{
                                    background: "#0d1117",
                                    border: "1px solid rgba(255, 255, 255, 0.1)",
                                    color: "#e6edf3",
                                    borderRadius: 5,
                                    padding: "3px 7px",
                                    fontSize: 12,
                                    colorScheme: "dark",
                                    cursor: "pointer",
                                  }}
                                />
                              </label>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveDates(order._id, item.id)}
                                style={{
                                  padding: "4px 10px",
                                  borderRadius: 5,
                                  border: "1px solid rgba(255, 255, 255, 0.14)",
                                  background: "#f0f6fc",
                                  color: "#0d1117",
                                  fontSize: 11.5,
                                  fontWeight: 600,
                                  cursor: isBusy ? "not-allowed" : "pointer",
                                }}
                              >
                                Zapisz
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                title="Anuluj"
                                onClick={() => setEditingKey(null)}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  width: 24,
                                  height: 24,
                                  borderRadius: 5,
                                  border: "none",
                                  background: "transparent",
                                  color: "#8b949e",
                                  cursor: "pointer",
                                }}
                              >
                                <X size={14} />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export default function DashboardPage() {
  const paintShopOrders = useQuery(api.orders.listPaintShopOrders);
  const updatePaintShopSchedule = useMutation(api.orders.updatePaintShopSchedule);

  const infillsOrders = useQuery(api.orders.listInfillsOrders);
  const updateInfillItemSchedule = useMutation(api.orders.updateInfillItemSchedule);

  const paintShopExpandableOrders = useMemo<ExpandableOrderView[] | undefined>(() => {
    if (!paintShopOrders) return undefined;
    return paintShopOrders.map((o) => ({
      _id: o._id,
      orderNumber: o.orderNumber,
      clientName: o.clientName,
      items: [
        {
          id: "paint-shop",
          description: o.paintShopDetails || "Lakierowanie",
          startDate: o.paintShopStartDate,
          pickupDate: o.paintShopPickupDate,
          pickedUp: o.paintShopPickedUp,
          pickedUpAt: o.paintShopPickedUpAt,
          stages: o.stages,
        },
      ],
    }));
  }, [paintShopOrders]);

  const infillsExpandableOrders = useMemo<ExpandableOrderView[] | undefined>(() => {
    if (!infillsOrders) return undefined;
    return infillsOrders.map((o) => ({
      _id: o._id,
      orderNumber: o.orderNumber,
      clientName: o.clientName,
      items: o.infillsItems.map((it) => ({
        id: it.id,
        description: it.description,
        startDate: it.orderDate,
        pickupDate: it.pickupDate,
        pickedUp: it.pickedUp,
        pickedUpAt: it.pickedUpAt,
        stages: it.stages,
        inBacklog: it.inBacklog,
      })),
    }));
  }, [infillsOrders]);

  return (
    <main className="fluent-content">
      <div
        style={{
          padding: "28px 32px",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "flex-start",
          gap: 20,
        }}
      >
        <DashboardExpandableCard
          title="Lakiernia"
          accentColor="#f59e0b"
          accentBarColor="rgba(245, 158, 11, 0.65)"
          orders={paintShopExpandableOrders}
          startLabel="Lakiernia"
          pickupLabel="Odbiór"
          dateTriggerTitle="Ustaw lub zmień termin lakierni i odbioru"
          emptyOrdersText="Brak zleceń wymagających lakierni."
          emptyFilteredText="Brak pasujących zleceń."
          invalidDatesError="Termin lakierni nie może być późniejszy niż termin odbioru."
          savedDatesSuccess="Zapisano terminy lakierni"
          pickedUpSuccess="Potwierdzono odbiór z lakierni"
          undoPickedUpSuccess="Cofnięto potwierdzenie odbioru"
          onSaveItemDates={async (orderId, _itemId, startDate, pickupDate) => {
            await updatePaintShopSchedule({
              id: orderId,
              paintShopStartDate: startDate,
              paintShopPickupDate: pickupDate,
            });
          }}
          onToggleItemPickedUp={async (orderId, _itemId, nextVal) => {
            await updatePaintShopSchedule({
              id: orderId,
              paintShopPickedUp: nextVal,
            });
          }}
        />

        <DashboardExpandableCard
          title="Wypełnienia"
          accentColor="#38bdf8"
          accentBarColor="rgba(56, 189, 248, 0.65)"
          orders={infillsExpandableOrders}
          startLabel="Zamówiono"
          pickupLabel="Odbiór"
          dateTriggerTitle="Ustaw lub zmień datę zamówienia i odbioru wypełnienia"
          emptyOrdersText="Brak zleceń z wypełnieniami."
          emptyFilteredText="Brak pasujących wypełnień."
          invalidDatesError="Data zamówienia wypełnienia nie może być późniejsza niż termin odbioru."
          savedDatesSuccess="Zapisano terminy wypełnienia"
          pickedUpSuccess="Potwierdzono odbiór wypełnienia"
          undoPickedUpSuccess="Cofnięto potwierdzenie odbioru wypełnienia"
          onSaveItemDates={async (orderId, itemId, orderDate, pickupDate) => {
            await updateInfillItemSchedule({
              id: orderId,
              itemId,
              orderDate,
              pickupDate,
            });
          }}
          onToggleItemPickedUp={async (orderId, itemId, nextVal) => {
            await updateInfillItemSchedule({
              id: orderId,
              itemId,
              pickedUp: nextVal,
            });
          }}
        />
      </div>
    </main>
  );
}
