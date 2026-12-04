"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  LayoutDashboard,
  Paintbrush,
  RotateCcw,
  Search,
  Truck,
} from "lucide-react";
import { RibbonBtn, RibbonGroup } from "../_components/ribbon";

type PaintFilter = "pending" | "picked_up" | "all";

function formatPlDate(dateStr?: string): string {
  if (!dateStr) return "Nie ustawiono";
  const d = new Date(dateStr + "T00:00:00");
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function DashboardPage() {
  const paintShopOrders = useQuery(api.orders.listPaintShopOrders);
  const updateSchedule = useMutation(api.orders.updatePaintShopSchedule);

  const [filter, setFilter] = useState<PaintFilter>("pending");
  const [search, setSearch] = useState("");
  const [editingOrderId, setEditingOrderId] = useState<Id<"orders"> | null>(null);
  const [draftStart, setDraftStart] = useState("");
  const [draftPickup, setDraftPickup] = useState("");
  const [busyOrderId, setBusyOrderId] = useState<Id<"orders"> | null>(null);

  const ordersList = useMemo(() => paintShopOrders ?? [], [paintShopOrders]);

  const stats = useMemo(() => {
    const total = ordersList.length;
    const pickedUp = ordersList.filter((o) => Boolean(o.paintShopPickedUp)).length;
    const pending = total - pickedUp;
    const unscheduled = ordersList.filter(
      (o) => !o.paintShopPickedUp && !o.paintShopStartDate && !o.paintShopPickupDate
    ).length;
    const scheduledPending = pending - unscheduled;
    return { total, pickedUp, pending, unscheduled, scheduledPending };
  }, [ordersList]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ordersList.filter((o) => {
      if (filter === "pending" && o.paintShopPickedUp) return false;
      if (filter === "picked_up" && !o.paintShopPickedUp) return false;
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.clientName.toLowerCase().includes(q) ||
        (o.paintShopDetails && o.paintShopDetails.toLowerCase().includes(q))
      );
    });
  }, [ordersList, filter, search]);

  function openDateEditor(order: (typeof ordersList)[number]) {
    setEditingOrderId(order._id);
    setDraftStart(order.paintShopStartDate || todayIso());
    setDraftPickup(order.paintShopPickupDate || order.paintShopStartDate || todayIso());
  }

  async function handleSaveDates(orderId: Id<"orders">) {
    if (draftStart && draftPickup && draftStart > draftPickup) {
      toast.error("Termin lakierni nie może być późniejszy niż termin odbioru.");
      return;
    }
    setBusyOrderId(orderId);
    try {
      await updateSchedule({
        id: orderId,
        paintShopStartDate: draftStart || null,
        paintShopPickupDate: draftPickup || null,
      });
      toast.success("Zapisano terminy lakierni");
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
      await updateSchedule({
        id: orderId,
        paintShopPickedUp: nextVal,
      });
      toast.success(
        nextVal ? "Potwierdzono odbiór z lakierni" : "Cofnięto potwierdzenie odbioru"
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd aktualizacji odbioru");
    } finally {
      setBusyOrderId(null);
    }
  }

  return (
    <>
      <div className="fluent-ribbon">
        <RibbonGroup label="Lakiernia">
          <RibbonBtn
            icon={<Clock size={22} />}
            label={`Do realizacji (${stats.pending})`}
            active={filter === "pending"}
            onClick={() => setFilter("pending")}
          />
          <RibbonBtn
            icon={<CheckCircle2 size={22} />}
            label={`Odebrane (${stats.pickedUp})`}
            active={filter === "picked_up"}
            onClick={() => setFilter("picked_up")}
          />
          <RibbonBtn
            icon={<LayoutDashboard size={22} />}
            label={`Wszystkie (${stats.total})`}
            active={filter === "all"}
            onClick={() => setFilter("all")}
          />
        </RibbonGroup>
      </div>

      <main className="fluent-content">
        <div style={{ padding: "20px 28px", display: "flex", flexDirection: "column", gap: 18 }}>
          {/* Page Header */}
          <div>
            <h1 style={{ fontSize: 19, fontWeight: 700, color: "#f0f6fc", display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
              <LayoutDashboard size={21} color="#58a6ff" /> Dashboard
            </h1>
            <p style={{ fontSize: 12, color: "#8b949e", margin: "4px 0 0 0" }}>
              Przegląd operacyjny zleceń wymagających lakierni, terminów wysyłki i odbiorów.
            </p>
          </div>

          {/* KPI Summary */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
            <div style={{ background: "#161b22", border: "1px solid #30363d", borderRadius: 8, padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ padding: 9, borderRadius: 7, background: "rgba(56, 189, 248, 0.14)", color: "#38bdf8" }}>
                <Paintbrush size={18} />
              </div>
              <div>
                <div style={{ fontSize: 11, color: "#8b949e", fontWeight: 600 }}>Wymaga lakierni</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: "#f0f6fc" }}>{stats.total}</div>
              </div>
            </div>

            <div style={{ background: "#161b22", border: "1px solid #30363d", borderRadius: 8, padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ padding: 9, borderRadius: 7, background: "rgba(245, 158, 11, 0.14)", color: "#fbbf24" }}>
                <Calendar size={18} />
              </div>
              <div>
                <div style={{ fontSize: 11, color: "#8b949e", fontWeight: 600 }}>Bez terminu</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: "#f0f6fc" }}>{stats.unscheduled}</div>
              </div>
            </div>

            <div style={{ background: "#161b22", border: "1px solid #30363d", borderRadius: 8, padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ padding: 9, borderRadius: 7, background: "rgba(168, 85, 247, 0.14)", color: "#c084fc" }}>
                <Truck size={18} />
              </div>
              <div>
                <div style={{ fontSize: 11, color: "#8b949e", fontWeight: 600 }}>Zaplanowane (do odbioru)</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: "#f0f6fc" }}>{stats.scheduledPending}</div>
              </div>
            </div>

            <div style={{ background: "#161b22", border: "1px solid #30363d", borderRadius: 8, padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
              <div style={{ padding: 9, borderRadius: 7, background: "rgba(52, 211, 153, 0.14)", color: "#34d399" }}>
                <CheckCircle2 size={18} />
              </div>
              <div>
                <div style={{ fontSize: 11, color: "#8b949e", fontWeight: 600 }}>Odebrane z lakierni</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: "#f0f6fc" }}>{stats.pickedUp}</div>
              </div>
            </div>
          </div>

          {/* Primary Box: Zlecenia wymagające lakierni */}
          <section
            style={{
              background: "#161b22",
              border: "1px solid #30363d",
              borderRadius: 10,
              overflow: "hidden",
            }}
          >
            {/* Box Header */}
            <div
              style={{
                padding: "14px 18px",
                borderBottom: "1px solid #30363d",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
                background: "rgba(13, 17, 23, 0.5)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Paintbrush size={17} color="#f59e0b" />
                <span style={{ fontSize: 14, fontWeight: 700, color: "#f0f6fc" }}>
                  Zlecenia wymagające lakierni
                </span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: "#8b949e",
                    background: "#0d1117",
                    border: "1px solid #30363d",
                    borderRadius: 999,
                    padding: "1px 8px",
                  }}
                >
                  {filteredOrders.length}
                </span>
              </div>

              <div style={{ position: "relative", width: 280, maxWidth: "100%" }}>
                <Search
                  size={14}
                  style={{
                    position: "absolute",
                    left: 10,
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "#8b949e",
                  }}
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Szukaj po zleceniu, kliencie, kolorze..."
                  style={{
                    width: "100%",
                    background: "#0d1117",
                    border: "1px solid #30363d",
                    color: "#f0f6fc",
                    borderRadius: 6,
                    padding: "6px 10px 6px 30px",
                    fontSize: 12,
                    outline: "none",
                  }}
                />
              </div>
            </div>

            {/* Box Content */}
            {paintShopOrders === undefined ? (
              <div style={{ padding: 36, textAlign: "center", color: "#8b949e", fontSize: 13 }}>
                Ładowanie zleceń lakierni…
              </div>
            ) : filteredOrders.length === 0 ? (
              <div style={{ padding: 36, textAlign: "center", color: "#8b949e", fontSize: 13 }}>
                {ordersList.length === 0
                  ? "Brak zleceń wymagających lakierni."
                  : "Brak zleceń spełniających wybrane kryteria."}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column" }}>
                {filteredOrders.map((order) => {
                  const isEditing = editingOrderId === order._id;
                  const isBusy = busyOrderId === order._id;
                  const isPickedUp = Boolean(order.paintShopPickedUp);

                  return (
                    <div
                      key={order._id}
                      style={{
                        padding: "14px 18px",
                        borderBottom: "1px solid #21262d",
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                        background: isPickedUp ? "rgba(16, 185, 129, 0.03)" : "transparent",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 14,
                          flexWrap: "wrap",
                        }}
                      >
                        {/* Left: Order info */}
                        <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 240, flex: 1 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <Link
                              href={`/admin/zlecenia/${order._id}`}
                              style={{
                                fontWeight: 700,
                                fontSize: 13.5,
                                color: "#58a6ff",
                                textDecoration: "none",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                              }}
                            >
                              {order.orderNumber}
                              <ExternalLink size={12} />
                            </Link>
                            <span style={{ fontSize: 13, fontWeight: 600, color: "#f0f6fc" }}>
                              {order.clientName}
                            </span>
                            {order.paintShopDetails && (
                              <span
                                style={{
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color: "#fbbf24",
                                  background: "rgba(245, 158, 11, 0.12)",
                                  border: "1px solid rgba(245, 158, 11, 0.35)",
                                  borderRadius: 999,
                                  padding: "1px 8px",
                                }}
                              >
                                {order.paintShopDetails}
                              </span>
                            )}
                          </div>

                          <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 12, color: "#8b949e", flexWrap: "wrap" }}>
                            <span>
                              Termin lakierni:{" "}
                              <strong style={{ color: order.paintShopStartDate ? "#e6edf3" : "#6e7681" }}>
                                {formatPlDate(order.paintShopStartDate)}
                              </strong>
                            </span>
                            <span>
                              Odbiór z lakierni:{" "}
                              <strong style={{ color: order.paintShopPickupDate ? "#7dd3fc" : "#6e7681" }}>
                                {formatPlDate(order.paintShopPickupDate)}
                              </strong>
                            </span>
                          </div>
                        </div>

                        {/* Right: CTAs */}
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => (isEditing ? setEditingOrderId(null) : openDateEditor(order))}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                              padding: "6px 11px",
                              borderRadius: 6,
                              border: "1px solid #30363d",
                              background: isEditing ? "#30363d" : "#21262d",
                              color: "#f0f6fc",
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: isBusy ? "not-allowed" : "pointer",
                            }}
                          >
                            <Calendar size={13} />
                            <span>
                              {order.paintShopStartDate || order.paintShopPickupDate
                                ? "Zmień termin"
                                : "Ustaw termin"}
                            </span>
                          </button>

                          {isPickedUp ? (
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 5,
                                  padding: "6px 11px",
                                  borderRadius: 6,
                                  border: "1px solid rgba(52, 211, 153, 0.45)",
                                  background: "rgba(16, 185, 129, 0.16)",
                                  color: "#34d399",
                                  fontSize: 12,
                                  fontWeight: 700,
                                }}
                              >
                                <CheckCircle2 size={14} />
                                Odebrano z lakierni
                                {order.paintShopPickedUpAt
                                  ? ` (${new Date(order.paintShopPickedUpAt).toLocaleDateString("pl-PL")})`
                                  : ""}
                              </span>
                              <button
                                type="button"
                                disabled={isBusy}
                                title="Cofnij potwierdzenie odbioru"
                                onClick={() => void handleTogglePickedUp(order._id, false)}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  padding: "6px 8px",
                                  borderRadius: 6,
                                  border: "1px solid #30363d",
                                  background: "#0d1117",
                                  color: "#8b949e",
                                  fontSize: 11,
                                  cursor: isBusy ? "not-allowed" : "pointer",
                                }}
                              >
                                <RotateCcw size={12} /> Cofnij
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
                                gap: 6,
                                padding: "6px 12px",
                                borderRadius: 6,
                                border: "1px solid #238636",
                                background: "#238636",
                                color: "#ffffff",
                                fontSize: 12,
                                fontWeight: 700,
                                cursor: isBusy ? "not-allowed" : "pointer",
                              }}
                            >
                              <CheckCircle2 size={14} />
                              <span>Potwierdź odbiór z lakierni</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Inline schedule editor */}
                      {isEditing && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "flex-end",
                            gap: 12,
                            flexWrap: "wrap",
                            padding: "10px 12px",
                            borderRadius: 8,
                            background: "#0d1117",
                            border: "1px solid #30363d",
                          }}
                        >
                          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: "#8b949e" }}>
                            <span>Termin lakierni</span>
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
                                background: "#161b22",
                                border: "1px solid #30363d",
                                color: "#f0f6fc",
                                borderRadius: 5,
                                padding: "5px 8px",
                                fontSize: 12,
                                colorScheme: "dark",
                                cursor: "pointer",
                              }}
                            />
                          </label>

                          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: "#8b949e" }}>
                            <span>Termin odbioru z lakierni</span>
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
                                background: "#161b22",
                                border: "1px solid #30363d",
                                color: "#f0f6fc",
                                borderRadius: 5,
                                padding: "5px 8px",
                                fontSize: 12,
                                colorScheme: "dark",
                                cursor: "pointer",
                              }}
                            />
                          </label>

                          <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: "auto" }}>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setEditingOrderId(null)}
                              style={{
                                padding: "6px 10px",
                                borderRadius: 5,
                                border: "1px solid #30363d",
                                background: "#21262d",
                                color: "#c9d1d9",
                                fontSize: 12,
                                cursor: "pointer",
                              }}
                            >
                              Anuluj
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSaveDates(order._id)}
                              style={{
                                padding: "6px 12px",
                                borderRadius: 5,
                                border: "1px solid #1f6feb",
                                background: "#1f6feb",
                                color: "#ffffff",
                                fontSize: 12,
                                fontWeight: 700,
                                cursor: isBusy ? "not-allowed" : "pointer",
                              }}
                            >
                              Zapisz terminy
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>
    </>
  );
}
