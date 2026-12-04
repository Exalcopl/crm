"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { Tooltip } from "@base-ui/react/tooltip";
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Info,
  RotateCcw,
  X,
} from "lucide-react";

type StatusFilter = "pending" | "picked_up" | "all";

interface TrackingItem {
  _id: Id<"orders">;
  orderNumber: string;
  clientName: string;
  details?: string;
  startDate?: string;
  pickupDate?: string;
  pickedUp?: boolean;
  pickedUpAt?: number;
}

interface InfillStageBadge {
  _id: string;
  name: string;
  color: string;
  productionStartDate?: string;
}

interface InfillItemView {
  id: string;
  description: string;
  itemLps?: number[];
  orderDate?: string;
  pickupDate?: string;
  pickedUp?: boolean;
  pickedUpAt?: number;
  stages?: InfillStageBadge[];
  inBacklog?: boolean;
}

interface InfillOrderView {
  _id: Id<"orders">;
  orderNumber: string;
  clientName: string;
  infillsItems: InfillItemView[];
}

interface DashboardTrackingCardProps {
  title: string;
  accentColor: string;
  items: TrackingItem[] | undefined;
  startLabel: string;
  pickupLabel: string;
  dateTriggerTitle: string;
  emptyText: string;
  invalidDatesError: string;
  savedDatesSuccess: string;
  pickedUpSuccess: string;
  undoPickedUpSuccess: string;
  onSaveDates: (
    orderId: Id<"orders">,
    startDate: string | null,
    pickupDate: string | null
  ) => Promise<void>;
  onTogglePickedUp: (orderId: Id<"orders">, nextVal: boolean) => Promise<void>;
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

function DashboardTrackingCard({
  title,
  accentColor,
  items,
  startLabel,
  pickupLabel,
  dateTriggerTitle,
  emptyText,
  invalidDatesError,
  savedDatesSuccess,
  pickedUpSuccess,
  undoPickedUpSuccess,
  onSaveDates,
  onTogglePickedUp,
}: DashboardTrackingCardProps) {
  const [filter, setFilter] = useState<StatusFilter>("pending");
  const [editingOrderId, setEditingOrderId] = useState<Id<"orders"> | null>(null);
  const [draftStart, setDraftStart] = useState("");
  const [draftPickup, setDraftPickup] = useState("");
  const [busyOrderId, setBusyOrderId] = useState<Id<"orders"> | null>(null);
  const [hoveredRowId, setHoveredRowId] = useState<string | null>(null);

  const itemsList = useMemo(() => items ?? [], [items]);

  const counts = useMemo(() => {
    const total = itemsList.length;
    const pickedUp = itemsList.filter((o) => Boolean(o.pickedUp)).length;
    return { total, pickedUp, pending: total - pickedUp };
  }, [itemsList]);

  const filteredItems = useMemo(() => {
    return itemsList.filter((o) => {
      if (filter === "pending" && o.pickedUp) return false;
      if (filter === "picked_up" && !o.pickedUp) return false;
      return true;
    });
  }, [itemsList, filter]);

  function openDateEditor(order: TrackingItem) {
    setEditingOrderId(order._id);
    setDraftStart(order.startDate || todayIso());
    setDraftPickup(order.pickupDate || order.startDate || todayIso());
  }

  async function handleSaveDates(orderId: Id<"orders">) {
    if (draftStart && draftPickup && draftStart > draftPickup) {
      toast.error(invalidDatesError);
      return;
    }
    setBusyOrderId(orderId);
    try {
      await onSaveDates(orderId, draftStart || null, draftPickup || null);
      toast.success(savedDatesSuccess);
      setEditingOrderId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu terminów");
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleTogglePickedUp(orderId: Id<"orders">, nextVal: boolean) {
    setBusyOrderId(orderId);
    try {
      await onTogglePickedUp(orderId, nextVal);
      toast.success(nextVal ? pickedUpSuccess : undoPickedUpSuccess);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd aktualizacji odbioru");
    } finally {
      setBusyOrderId(null);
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
              {filteredItems.length}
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

      {/* Rows */}
      {items === undefined ? (
        <div style={{ padding: "28px 16px", textAlign: "center", color: "#6e7681", fontSize: 12.5 }}>
          Ładowanie…
        </div>
      ) : filteredItems.length === 0 ? (
        <div style={{ padding: "28px 16px", textAlign: "center", color: "#6e7681", fontSize: 12.5 }}>
          {itemsList.length === 0 ? emptyText : "Brak pasujących zleceń."}
        </div>
      ) : (
        <Tooltip.Provider delay={150} closeDelay={80}>
          <div>
            {filteredItems.map((order, idx) => {
              const isEditing = editingOrderId === order._id;
              const isBusy = busyOrderId === order._id;
              const isPickedUp = Boolean(order.pickedUp);
              const isHovered = hoveredRowId === order._id;
              const hasAnyDate = Boolean(order.startDate || order.pickupDate);

              const leftContent = (
                <>
                  <Link
                    href={`/admin/zlecenia/${order._id}`}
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
                    style={{
                      fontSize: 13,
                      fontWeight: 500,
                      color: isPickedUp ? "#8b949e" : "#e6edf3",
                      textDecoration: "none",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {order.clientName}
                  </Link>
                  {order.details && (
                    <Info
                      size={13}
                      style={{
                        color: isHovered ? "#8b949e" : "#484f58",
                        flexShrink: 0,
                        transition: "color 0.12s",
                      }}
                    />
                  )}
                </>
              );

              const leftContainerStyle: React.CSSProperties = {
                display: "flex",
                alignItems: "center",
                gap: 10,
                minWidth: 0,
                flex: 1,
                overflow: "hidden",
              };

              return (
                <div
                  key={order._id}
                  onMouseEnter={() => setHoveredRowId(order._id)}
                  onMouseLeave={() => setHoveredRowId((prev) => (prev === order._id ? null : prev))}
                  style={{
                    borderTop: idx === 0 ? "none" : "1px solid rgba(255, 255, 255, 0.05)",
                    background: isHovered ? "rgba(255, 255, 255, 0.025)" : "transparent",
                    transition: "background 0.12s",
                  }}
                >
                  <div
                    style={{
                      padding: "10px 16px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 14,
                      flexWrap: "wrap",
                    }}
                  >
                    {/* Left: Code + Client (+ Tooltip with details) */}
                    {order.details ? (
                      <Tooltip.Root>
                        <Tooltip.Trigger render={<div style={leftContainerStyle} />}>
                          {leftContent}
                        </Tooltip.Trigger>
                        <Tooltip.Portal>
                          <Tooltip.Positioner
                            side="top"
                            align="start"
                            sideOffset={8}
                            style={{ zIndex: 9999 }}
                          >
                            <Tooltip.Popup
                              style={{
                                background: "#1c2128",
                                border: "1px solid rgba(255, 255, 255, 0.14)",
                                borderRadius: 8,
                                padding: "8px 11px",
                                maxWidth: 360,
                                color: "#e6edf3",
                                fontFamily:
                                  'var(--font, "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif)',
                                fontSize: 12,
                                lineHeight: 1.45,
                                WebkitFontSmoothing: "antialiased",
                                boxShadow: "0 10px 28px rgba(0, 0, 0, 0.55)",
                                whiteSpace: "pre-wrap",
                                wordBreak: "break-word",
                              }}
                            >
                              {order.details}
                            </Tooltip.Popup>
                          </Tooltip.Positioner>
                        </Tooltip.Portal>
                      </Tooltip.Root>
                    ) : (
                      <div style={leftContainerStyle}>{leftContent}</div>
                    )}

                    {/* Middle + Right: Inline Date Trigger & Pickup Action */}
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                      <button
                        type="button"
                        disabled={isBusy}
                        title={dateTriggerTitle}
                        onClick={() => (isEditing ? setEditingOrderId(null) : openDateEditor(order))}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "4px 9px",
                          borderRadius: 6,
                          border: `1px solid ${isEditing ? "rgba(255,255,255,0.18)" : "transparent"}`,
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
                            {formatShortDate(order.startDate)}
                            <span style={{ margin: "0 5px", color: "#484f58" }}>→</span>
                            {formatShortDate(order.pickupDate)}
                          </span>
                        ) : (
                          <span>Ustaw termin</span>
                        )}
                      </button>

                      {isPickedUp ? (
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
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
                              {order.pickedUpAt
                                ? ` · ${new Date(order.pickedUpAt).toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit" })}`
                                : ""}
                            </span>
                          </span>
                          <button
                            type="button"
                            disabled={isBusy}
                            title="Cofnij potwierdzenie odbioru"
                            onClick={() => void handleTogglePickedUp(order._id, false)}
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
                          onClick={() => void handleTogglePickedUp(order._id, true)}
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

                  {/* Minimal inline date editor */}
                  {isEditing && (
                    <div
                      style={{
                        padding: "8px 16px 12px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "flex-end",
                        gap: 10,
                        flexWrap: "wrap",
                        background: "rgba(255, 255, 255, 0.015)",
                      }}
                    >
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "#8b949e" }}>
                        <span>{startLabel}</span>
                        <input
                          type="date"
                          value={draftStart}
                          onClick={(e) => {
                            try {
                              (e.currentTarget as HTMLInputElement).showPicker?.();
                            } catch {}
                          }}
                          onChange={(e) => {
                            const v = e.target.value;
                            setDraftStart(v);
                            if (draftPickup && v && draftPickup < v) {
                              setDraftPickup(v);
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

                      <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "#8b949e" }}>
                        <span>{pickupLabel}</span>
                        <input
                          type="date"
                          value={draftPickup}
                          onClick={(e) => {
                            try {
                              (e.currentTarget as HTMLInputElement).showPicker?.();
                            } catch {}
                          }}
                          onChange={(e) => setDraftPickup(e.target.value)}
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
                        onClick={() => void handleSaveDates(order._id)}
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
                        onClick={() => setEditingOrderId(null)}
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
        </Tooltip.Provider>
      )}
    </section>
  );
}

function DashboardInfillsCard({
  orders,
  onSaveItemDates,
  onToggleItemPickedUp,
}: {
  orders: InfillOrderView[] | undefined;
  onSaveItemDates: (
    orderId: Id<"orders">,
    itemId: string,
    orderDate: string | null,
    pickupDate: string | null
  ) => Promise<void>;
  onToggleItemPickedUp: (
    orderId: Id<"orders">,
    itemId: string,
    nextVal: boolean
  ) => Promise<void>;
}) {
  const [filter, setFilter] = useState<StatusFilter>("pending");
  const [collapsedOrderIds, setCollapsedOrderIds] = useState<Record<string, boolean>>({});
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftOrderDate, setDraftOrderDate] = useState("");
  const [draftPickupDate, setDraftPickupDate] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [hoveredItemKey, setHoveredItemKey] = useState<string | null>(null);

  const ordersList = useMemo(() => orders ?? [], [orders]);

  const counts = useMemo(() => {
    let total = 0;
    let pickedUp = 0;
    for (const o of ordersList) {
      for (const it of o.infillsItems) {
        total += 1;
        if (it.pickedUp) pickedUp += 1;
      }
    }
    return { total, pickedUp, pending: total - pickedUp };
  }, [ordersList]);

  const filteredOrders = useMemo(() => {
    return ordersList
      .map((o) => {
        const matchingItems = o.infillsItems.filter((it) => {
          if (filter === "pending" && it.pickedUp) return false;
          if (filter === "picked_up" && !it.pickedUp) return false;
          return true;
        });
        const totalInOrder = o.infillsItems.length;
        const pickedInOrder = o.infillsItems.filter((it) => Boolean(it.pickedUp)).length;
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

  function toggleCollapse(orderId: string) {
    setCollapsedOrderIds((prev) => ({
      ...prev,
      [orderId]: !prev[orderId],
    }));
  }

  function openDateEditor(orderId: Id<"orders">, item: InfillItemView) {
    const key = `${orderId}:${item.id}`;
    setEditingKey(key);
    setDraftOrderDate(item.orderDate || todayIso());
    setDraftPickupDate(item.pickupDate || item.orderDate || todayIso());
  }

  async function handleSaveDates(orderId: Id<"orders">, itemId: string) {
    if (draftOrderDate && draftPickupDate && draftOrderDate > draftPickupDate) {
      toast.error("Data zamówienia wypełnienia nie może być późniejsza niż termin odbioru.");
      return;
    }
    const key = `${orderId}:${itemId}`;
    setBusyKey(key);
    try {
      await onSaveItemDates(orderId, itemId, draftOrderDate || null, draftPickupDate || null);
      toast.success("Zapisano terminy wypełnienia");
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
      toast.success(
        nextVal ? "Potwierdzono odbiór wypełnienia" : "Cofnięto potwierdzenie odbioru wypełnienia"
      );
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
                background: "#38bdf8",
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
              Wypełnienia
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

      {/* Expandable Orders -> Individual Infill Objects */}
      {orders === undefined ? (
        <div style={{ padding: "28px 16px", textAlign: "center", color: "#6e7681", fontSize: 12.5 }}>
          Ładowanie…
        </div>
      ) : filteredOrders.length === 0 ? (
        <div style={{ padding: "28px 16px", textAlign: "center", color: "#6e7681", fontSize: 12.5 }}>
          {ordersList.length === 0 ? "Brak zleceń z wypełnieniami." : "Brak pasujących wypełnień."}
        </div>
      ) : (
        <div>
          {filteredOrders.map((order, orderIdx) => {
            const isCollapsed = Boolean(collapsedOrderIds[order._id]);
            const allOrderPicked = order.pickedInOrder === order.totalInOrder;

            return (
              <div
                key={order._id}
                style={{
                  borderTop: orderIdx === 0 ? "none" : "1px solid rgba(255, 255, 255, 0.06)",
                }}
              >
                {/* Order Group Header (clickable to expand/collapse) */}
                <div
                  onClick={() => toggleCollapse(order._id)}
                  style={{
                    padding: "9px 16px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    background: "rgba(255, 255, 255, 0.02)",
                    cursor: "pointer",
                    userSelect: "none",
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
                      {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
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

                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 500,
                      color: allOrderPicked ? "#34d399" : "#8b949e",
                      background: allOrderPicked
                        ? "rgba(16, 185, 129, 0.08)"
                        : "rgba(255, 255, 255, 0.04)",
                      border: `1px solid ${
                        allOrderPicked
                          ? "rgba(52, 211, 153, 0.25)"
                          : "rgba(255, 255, 255, 0.06)"
                      }`,
                      borderRadius: 999,
                      padding: "2px 8px",
                      flexShrink: 0,
                    }}
                  >
                    {order.pickedInOrder}/{order.totalInOrder} odebrane
                  </span>
                </div>

                {/* Expanded Individual Infill Items */}
                {!isCollapsed && (
                  <div>
                    {order.visibleItems.map((item) => {
                      const itemKey = `${order._id}:${item.id}`;
                      const isEditing = editingKey === itemKey;
                      const isBusy = busyKey === itemKey;
                      const isPickedUp = Boolean(item.pickedUp);
                      const isHovered = hoveredItemKey === itemKey;
                      const hasAnyDate = Boolean(item.orderDate || item.pickupDate);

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
                              padding: "10px 16px 10px 26px",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 14,
                              flexWrap: "wrap",
                            }}
                          >
                            {/* Prominent Infill Description */}
                            <div
                              style={{
                                display: "flex",
                                alignItems: "flex-start",
                                gap: 10,
                                minWidth: 200,
                                flex: 1,
                              }}
                            >
                              <span
                                style={{
                                  width: 3,
                                  minHeight: 18,
                                  alignSelf: "stretch",
                                  borderRadius: 2,
                                  background: isPickedUp
                                    ? "rgba(52, 211, 153, 0.45)"
                                    : "rgba(56, 189, 248, 0.65)",
                                  flexShrink: 0,
                                }}
                              />
                              <div
                                style={{
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: 5,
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
                                {((item.stages && item.stages.length > 0) || item.inBacklog) && (() => {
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

                                  if (daysUntilProd !== null) {
                                    if (daysUntilProd > 1) {
                                      prodLabel = `za ${daysUntilProd} dni do prod.`;
                                      if (!isPickedUp && daysUntilProd <= 3) {
                                        prodColor = "#f59e0b";
                                        prodBg = "rgba(245, 158, 11, 0.1)";
                                        prodBorder = "rgba(245, 158, 11, 0.28)";
                                      }
                                    } else if (daysUntilProd === 1) {
                                      prodLabel = "jutro prod.";
                                      if (!isPickedUp) {
                                        prodColor = "#f59e0b";
                                        prodBg = "rgba(245, 158, 11, 0.12)";
                                        prodBorder = "rgba(245, 158, 11, 0.32)";
                                      }
                                    } else if (daysUntilProd === 0) {
                                      prodLabel = "produkcja dziś";
                                      if (!isPickedUp) {
                                        prodColor = "#f59e0b";
                                        prodBg = "rgba(245, 158, 11, 0.14)";
                                        prodBorder = "rgba(245, 158, 11, 0.35)";
                                      }
                                    } else {
                                      const overdue = Math.abs(daysUntilProd);
                                      prodLabel = `prod. ${overdue} ${overdue === 1 ? "dzień" : "dni"} temu`;
                                      if (!isPickedUp) {
                                        prodColor = "#f87171";
                                        prodBg = "rgba(248, 113, 113, 0.1)";
                                        prodBorder = "rgba(248, 113, 113, 0.28)";
                                      }
                                    }
                                  } else if (item.stages && item.stages.length > 0) {
                                    prodLabel = "brak daty prod.";
                                  }

                                  return (
                                    <div
                                      style={{
                                        display: "flex",
                                        flexWrap: "wrap",
                                        alignItems: "center",
                                        gap: 5,
                                      }}
                                    >
                                      {item.stages?.map((stage) => (
                                        <span
                                          key={stage._id}
                                          style={{
                                            display: "inline-flex",
                                            alignItems: "center",
                                            gap: 5,
                                            padding: "1px 7px",
                                            borderRadius: 999,
                                            fontSize: 10.5,
                                            fontWeight: 600,
                                            lineHeight: 1.5,
                                            color: stage.color,
                                            background: `${stage.color}1a`,
                                            border: `1px solid ${stage.color}44`,
                                            whiteSpace: "nowrap",
                                          }}
                                        >
                                          <span
                                            style={{
                                              width: 5,
                                              height: 5,
                                              borderRadius: "50%",
                                              background: stage.color,
                                              flexShrink: 0,
                                            }}
                                          />
                                          {stage.name}
                                        </span>
                                      ))}
                                      {prodLabel && (
                                        <span
                                          title={
                                            earliestProdStart
                                              ? `Start produkcji etapu: ${formatFullDatePl(earliestProdStart)}`
                                              : "Etap nie ma jeszcze zaplanowanej daty produkcji w harmonogramie"
                                          }
                                          style={{
                                            display: "inline-flex",
                                            alignItems: "center",
                                            padding: "1px 7px",
                                            borderRadius: 999,
                                            fontSize: 10.5,
                                            fontWeight: 500,
                                            lineHeight: 1.5,
                                            color: prodColor,
                                            background: prodBg,
                                            border: `1px solid ${prodBorder}`,
                                            whiteSpace: "nowrap",
                                          }}
                                        >
                                          {prodLabel}
                                        </span>
                                      )}
                                      {item.inBacklog && (!item.stages || item.stages.length === 0) && (
                                        <span
                                          style={{
                                            display: "inline-flex",
                                            alignItems: "center",
                                            gap: 5,
                                            padding: "1px 7px",
                                            borderRadius: 999,
                                            fontSize: 10.5,
                                            fontWeight: 500,
                                            lineHeight: 1.5,
                                            color: "#8b949e",
                                            background: "rgba(255, 255, 255, 0.04)",
                                            border: "1px solid rgba(255, 255, 255, 0.09)",
                                            whiteSpace: "nowrap",
                                          }}
                                        >
                                          Backlog
                                        </span>
                                      )}
                                    </div>
                                  );
                                })()}
                              </div>
                            </div>

                            {/* Per-Infill Date Trigger & Pickup Action */}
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
                                title="Ustaw lub zmień datę zamówienia i odbioru wypełnienia"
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
                                    {formatShortDate(item.orderDate)}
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

                          {/* Per-Infill Inline Date Editor */}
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
                                <span>Zamówiono</span>
                                <input
                                  type="date"
                                  value={draftOrderDate}
                                  onClick={(e) => {
                                    try {
                                      (e.currentTarget as HTMLInputElement).showPicker?.();
                                    } catch {}
                                  }}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setDraftOrderDate(v);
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
                                <span>Odbiór</span>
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

  const paintShopItems = useMemo<TrackingItem[] | undefined>(() => {
    if (!paintShopOrders) return undefined;
    return paintShopOrders.map((o) => ({
      _id: o._id,
      orderNumber: o.orderNumber,
      clientName: o.clientName,
      details: o.paintShopDetails,
      startDate: o.paintShopStartDate,
      pickupDate: o.paintShopPickupDate,
      pickedUp: o.paintShopPickedUp,
      pickedUpAt: o.paintShopPickedUpAt,
    }));
  }, [paintShopOrders]);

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
        <DashboardTrackingCard
          title="Lakiernia"
          accentColor="#f59e0b"
          items={paintShopItems}
          startLabel="Lakiernia"
          pickupLabel="Odbiór"
          dateTriggerTitle="Ustaw lub zmień termin lakierni i odbioru"
          emptyText="Brak zleceń wymagających lakierni."
          invalidDatesError="Termin lakierni nie może być późniejszy niż termin odbioru."
          savedDatesSuccess="Zapisano terminy lakierni"
          pickedUpSuccess="Potwierdzono odbiór z lakierni"
          undoPickedUpSuccess="Cofnięto potwierdzenie odbioru"
          onSaveDates={async (orderId, startDate, pickupDate) => {
            await updatePaintShopSchedule({
              id: orderId,
              paintShopStartDate: startDate,
              paintShopPickupDate: pickupDate,
            });
          }}
          onTogglePickedUp={async (orderId, nextVal) => {
            await updatePaintShopSchedule({
              id: orderId,
              paintShopPickedUp: nextVal,
            });
          }}
        />

        <DashboardInfillsCard
          orders={infillsOrders}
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
