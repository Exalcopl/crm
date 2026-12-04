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

export default function DashboardPage() {
  const paintShopOrders = useQuery(api.orders.listPaintShopOrders);
  const updatePaintShopSchedule = useMutation(api.orders.updatePaintShopSchedule);

  const infillsOrders = useQuery(api.orders.listInfillsOrders);
  const updateInfillsSchedule = useMutation(api.orders.updateInfillsSchedule);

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

  const infillsItems = useMemo<TrackingItem[] | undefined>(() => {
    if (!infillsOrders) return undefined;
    return infillsOrders.map((o) => ({
      _id: o._id,
      orderNumber: o.orderNumber,
      clientName: o.clientName,
      details: o.infillsDetails,
      startDate: o.infillsOrderDate,
      pickupDate: o.infillsPickupDate,
      pickedUp: o.infillsPickedUp,
      pickedUpAt: o.infillsPickedUpAt,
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

        <DashboardTrackingCard
          title="Wypełnienia"
          accentColor="#38bdf8"
          items={infillsItems}
          startLabel="Zamówiono"
          pickupLabel="Odbiór"
          dateTriggerTitle="Ustaw lub zmień datę zamówienia i odbioru wypełnień"
          emptyText="Brak zleceń z wypełnieniami."
          invalidDatesError="Data zamówienia wypełnień nie może być późniejsza niż termin odbioru."
          savedDatesSuccess="Zapisano terminy wypełnień"
          pickedUpSuccess="Potwierdzono odbiór wypełnień"
          undoPickedUpSuccess="Cofnięto potwierdzenie odbioru wypełnień"
          onSaveDates={async (orderId, orderDate, pickupDate) => {
            await updateInfillsSchedule({
              id: orderId,
              infillsOrderDate: orderDate,
              infillsPickupDate: pickupDate,
            });
          }}
          onTogglePickedUp={async (orderId, nextVal) => {
            await updateInfillsSchedule({
              id: orderId,
              infillsPickedUp: nextVal,
            });
          }}
        />
      </div>
    </main>
  );
}
