"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { PaintShopOrderStatus } from "@/convex/paintShopOrders";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCheck,
  ChevronRight,
  Circle,
  Lock,
  Plus,
  Trash2,
} from "lucide-react";

type VisiblePaintShopStatus = Exclude<PaintShopOrderStatus, "utworzono">;
type StatusFilter = "active" | "odebrane";

function normalizeStatus(status: PaintShopOrderStatus): VisiblePaintShopStatus {
  return status === "utworzono" ? "do_zamowienia" : status;
}

const STATUS_META: Record<
  VisiblePaintShopStatus,
  { label: string; color: string; bg: string; border: string }
> = {
  do_zamowienia: {
    label: "Do zamówienia",
    color: "var(--tone-orange, #f59e0b)",
    bg: "rgba(245, 158, 11, 0.14)",
    border: "rgba(245, 158, 11, 0.35)",
  },
  zamowiono: {
    label: "Zamówiono",
    color: "var(--tone-info, #3b82f6)",
    bg: "rgba(59, 130, 246, 0.14)",
    border: "rgba(59, 130, 246, 0.35)",
  },
  do_odbioru: {
    label: "Do odbioru",
    color: "var(--tone-violet, #8b5cf6)",
    bg: "rgba(139, 92, 246, 0.14)",
    border: "rgba(139, 92, 246, 0.35)",
  },
  odebrane: {
    label: "Odebrane",
    color: "var(--tone-success, #22c55e)",
    bg: "rgba(34, 197, 94, 0.14)",
    border: "rgba(34, 197, 94, 0.35)",
  },
};

const STATUS_LIST: VisiblePaintShopStatus[] = [
  "do_zamowienia",
  "zamowiono",
  "do_odbioru",
  "odebrane",
];

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatDatePl(iso?: string): string {
  if (!iso) return "—";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

const fieldInputStyle: React.CSSProperties = {
  width: "100%",
  background: "var(--bg-base)",
  border: "1px solid var(--border-default)",
  borderRadius: 6,
  padding: "6px 9px",
  fontSize: 12,
  color: "var(--text-primary)",
  outline: "none",
  fontFamily: "inherit",
};

function InlineTextField({
  initialValue,
  placeholder,
  disabled,
  bold,
  onSave,
}: {
  initialValue: string;
  placeholder: string;
  disabled: boolean;
  bold?: boolean;
  onSave: (val: string) => Promise<void>;
}) {
  const [value, setValue] = useState(initialValue);

  if (disabled) {
    if (!initialValue.trim()) return null;
    return (
      <span
        style={{
          fontSize: bold ? 13 : 12,
          fontWeight: bold ? 700 : 500,
          color: bold ? "var(--text-primary)" : "var(--text-secondary)",
        }}
      >
        {initialValue}
      </span>
    );
  }

  return (
    <input
      type="text"
      value={value}
      placeholder={placeholder}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setValue(initialValue);
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        const trimmed = value.trim();
        if (bold && !trimmed) {
          setValue(initialValue);
          return;
        }
        if (trimmed !== initialValue.trim()) {
          void onSave(trimmed);
        }
      }}
      style={{
        width: "100%",
        background: "var(--bg-base)",
        border: "1px solid var(--border-default)",
        borderRadius: 5,
        padding: "4px 7px",
        fontSize: bold ? 12.5 : 12,
        fontWeight: bold ? 700 : 500,
        color: "var(--text-primary)",
        outline: "none",
        fontFamily: "inherit",
      }}
    />
  );
}

function InlineNumberField({
  label,
  unit,
  initialValue,
  allowEmpty,
  width = 56,
  disabled,
  onSave,
}: {
  label: string;
  unit: string;
  initialValue?: number;
  allowEmpty?: boolean;
  width?: number;
  disabled: boolean;
  onSave: (val: number | null) => Promise<void>;
}) {
  const [str, setStr] = useState(initialValue !== undefined ? String(initialValue) : "");

  if (disabled) {
    if (initialValue === undefined) return null;
    return (
      <span style={{ fontSize: 11.5, fontFamily: "var(--mono)", color: "var(--text-secondary)" }}>
        {label}: <strong>{initialValue} {unit}</strong>
      </span>
    );
  }

  return (
    <label
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        fontSize: 11,
        color: "var(--text-muted)",
        background: "var(--bg-base)",
        border: "1px solid var(--border-default)",
        borderRadius: 5,
        padding: "3px 6px",
      }}
    >
      <span>{label}:</span>
      <input
        type="number"
        min={allowEmpty ? 0 : 0.01}
        step="any"
        placeholder={allowEmpty ? "—" : "1"}
        value={str}
        onChange={(e) => setStr(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setStr(initialValue !== undefined ? String(initialValue) : "");
            e.currentTarget.blur();
          }
        }}
        onBlur={() => {
          const trimmed = str.trim();
          if (!trimmed) {
            if (allowEmpty) {
              if (initialValue !== undefined) void onSave(null);
            } else {
              setStr(initialValue !== undefined ? String(initialValue) : "");
            }
            return;
          }
          const parsed = Number(trimmed.replace(",", "."));
          if (!Number.isFinite(parsed) || parsed <= 0) {
            setStr(initialValue !== undefined ? String(initialValue) : "");
            return;
          }
          const rounded = Math.round(parsed * 100) / 100;
          if (rounded !== initialValue) {
            void onSave(rounded);
          }
        }}
        style={{
          width,
          background: "transparent",
          border: "none",
          outline: "none",
          color: "var(--text-primary)",
          fontSize: 11.5,
          fontFamily: "var(--mono)",
          fontWeight: 600,
          textAlign: "right",
        }}
      />
      <span>{unit}</span>
    </label>
  );
}

export function PaintShopOrdersDashboardCard() {
  const orders = useQuery(api.paintShopOrders.listForDashboard);
  const crmOrdersRaw = useQuery(api.orders.list, {});
  const crmOrders = useMemo(
    () =>
      (crmOrdersRaw ?? []).map((o) => ({
        _id: o._id,
        orderNumber: o.orderNumber,
        clientName: o.clientName,
      })),
    [crmOrdersRaw]
  );

  const createOrder = useMutation(api.paintShopOrders.createOrder);
  const updateOrder = useMutation(api.paintShopOrders.updateOrder);
  const deleteOrder = useMutation(api.paintShopOrders.deleteOrder);
  const addItem = useMutation(api.paintShopOrders.addItem);
  const updateItem = useMutation(api.paintShopOrders.updateItem);
  const updateItemReceipt = useMutation(api.paintShopOrders.updateItemReceipt);
  const receiveAllItems = useMutation(api.paintShopOrders.receiveAllItems);
  const removeItem = useMutation(api.paintShopOrders.removeItem);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [activeOrderId, setActiveOrderId] = useState<Id<"paintShopOrders"> | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);

  const [showNewOrderForm, setShowNewOrderForm] = useState(false);
  const [newCrmOrderId, setNewCrmOrderId] = useState("");
  const [newSupplierName, setNewSupplierName] = useState("");
  const [newOrderDate, setNewOrderDate] = useState(() => todayIso());
  const [newPickupDate, setNewPickupDate] = useState("");
  const [newStatus, setNewStatus] = useState<VisiblePaintShopStatus>("do_zamowienia");
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [addingItem, setAddingItem] = useState(false);

  const counts = useMemo(() => {
    const list = orders ?? [];
    let odebrane = 0;
    for (const o of list) {
      if (normalizeStatus(o.status) === "odebrane") odebrane += 1;
    }
    return {
      active: list.length - odebrane,
      odebrane,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const list = orders ?? [];
    if (statusFilter === "active") return list.filter((o) => normalizeStatus(o.status) !== "odebrane");
    return list.filter((o) => normalizeStatus(o.status) === "odebrane");
  }, [orders, statusFilter]);

  const activeOrder =
    activeOrderId && orders ? (orders.find((o) => o._id === activeOrderId) ?? null) : null;

  const isOrderLocked = activeOrder
    ? ["zamowiono", "do_odbioru", "odebrane"].includes(activeOrder.status)
    : false;

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    setCreatingOrder(true);
    try {
      const res = await createOrder({
        orderId: newCrmOrderId ? (newCrmOrderId as Id<"orders">) : undefined,
        supplierName: newSupplierName.trim() || undefined,
        orderDate: newOrderDate || undefined,
        pickupDate: newPickupDate || undefined,
        status: newStatus,
      });
      await addItem({
        paintShopOrderId: res.id,
        name: "Pozycja 1",
        quantity: 1,
      });
      toast.success(`Utworzono zamówienie do lakierni ${res.orderNumber}`);
      setShowNewOrderForm(false);
      setNewCrmOrderId("");
      setNewSupplierName("");
      setNewOrderDate(todayIso());
      setNewPickupDate("");
      setNewStatus("do_zamowienia");
      setActiveOrderId(res.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd tworzenia zamówienia");
    } finally {
      setCreatingOrder(false);
    }
  }

  async function handleAddPosition() {
    if (!activeOrder || addingItem) return;
    setAddingItem(true);
    try {
      const nextNum = activeOrder.items.length + 1;
      await addItem({
        paintShopOrderId: activeOrder._id,
        name: `Pozycja ${nextNum}`,
        quantity: 1,
      });
      toast.success(`Dodano: Pozycja ${nextNum}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd dodawania pozycji");
    } finally {
      setAddingItem(false);
    }
  }

  return (
    <section
      style={{
        width: "100%",
        background: "var(--bg-surface)",
        border: "1px solid var(--overlay-border)",
        borderRadius: 10,
        overflow: "visible",
      }}
    >
      {/* Nagłówek kontenera (ujednolicony styl) */}
      <div
        style={{
          padding: "12px 16px",
          borderBottom: "1px solid var(--overlay-border)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          {activeOrder && (
            <button
              type="button"
              onClick={() => setActiveOrderId(null)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "4px 9px",
                borderRadius: 6,
                border: "1px solid var(--border-default)",
                background: "var(--bg-elevated)",
                color: "var(--text-primary)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <ArrowLeft size={13} />
              <span>Lista zamówień</span>
            </button>
          )}

          <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: "#f59e0b",
              }}
            />
            <span
              style={{
                fontSize: 13.5,
                fontWeight: 600,
                color: "var(--text-primary)",
                letterSpacing: "-0.01em",
              }}
            >
              {activeOrder ? `Lakiernia: ${activeOrder.orderNumber}` : "Zamówienia do lakierni"}
            </span>
            {!activeOrder && (
              <span style={{ fontSize: 12, color: "var(--text-dim)" }}>
                {filteredOrders.length}
              </span>
            )}
          </div>

          {!activeOrder && (
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 2,
                padding: 3,
                borderRadius: 8,
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-default)",
              }}
            >
              {(
                [
                  {
                    id: "active" as StatusFilter,
                    label: "Zamówione",
                    count: counts.active,
                    dotColor: STATUS_META.zamowiono.color,
                  },
                  {
                    id: "odebrane" as StatusFilter,
                    label: STATUS_META.odebrane.label,
                    count: counts.odebrane,
                    dotColor: STATUS_META.odebrane.color,
                  },
                ]
              ).map((tab) => {
                const active = statusFilter === tab.id;
                const isEmpty = tab.count === 0 && !active;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "3px 9px",
                      borderRadius: 6,
                      border: active ? "1px solid var(--border-default)" : "1px solid transparent",
                      fontSize: 11.5,
                      fontWeight: active ? 600 : 500,
                      cursor: "pointer",
                      background: active ? "var(--bg-surface)" : "transparent",
                      color: active ? "var(--text-primary)" : "var(--text-muted)",
                      boxShadow: active ? "var(--shadow-pill)" : "none",
                      opacity: isEmpty ? 0.55 : 1,
                    }}
                  >
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: "50%",
                        background: tab.dotColor,
                      }}
                    />
                    <span>{tab.label}</span>
                    <span style={{ fontSize: 10.5, fontFamily: "var(--mono)", opacity: 0.75 }}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {!activeOrder ? (
          <button
            type="button"
            onClick={() => setShowNewOrderForm((v) => !v)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "6px 12px",
              borderRadius: 7,
              border: "none",
              background: "#d41d3c",
              color: "#ffffff",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <Plus size={14} /> Nowe zamówienie
          </button>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {activeOrder.status === "do_zamowienia" && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await updateOrder({ id: activeOrder._id, status: "zamowiono" });
                    toast.success(`Zamówienie ${activeOrder.orderNumber} oznaczone jako zamówione`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Błąd zmiany statusu");
                  }
                }}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "4px 10px",
                  borderRadius: 6,
                  border: "1px solid rgba(59, 130, 246, 0.4)",
                  background: "rgba(59, 130, 246, 0.14)",
                  color: "var(--tone-info, #3b82f6)",
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <Check size={13} /> Oznacz jako zamówione
              </button>
            )}

            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                fontSize: 11.5,
                color: "var(--text-muted)",
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-default)",
                borderRadius: 6,
                padding: "3px 8px",
              }}
              title="Termin zamówienia"
            >
              <Calendar size={12} />
              <span>Zam.:</span>
              <input
                type="date"
                value={activeOrder.orderDate ?? ""}
                onChange={async (e) => {
                  try {
                    await updateOrder({ id: activeOrder._id, orderDate: e.target.value || null });
                    toast.success("Zaktualizowano termin zamówienia");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Błąd zapisu daty");
                  }
                }}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--text-primary)",
                  fontSize: 11.5,
                  padding: 0,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              />
            </label>

            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                fontSize: 11.5,
                color: "var(--text-muted)",
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-default)",
                borderRadius: 6,
                padding: "3px 8px",
              }}
              title="Termin odbioru"
            >
              <Calendar size={12} />
              <span>Odb.:</span>
              <input
                type="date"
                value={activeOrder.pickupDate ?? ""}
                onChange={async (e) => {
                  try {
                    await updateOrder({ id: activeOrder._id, pickupDate: e.target.value || null });
                    toast.success("Zaktualizowano termin odbioru");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Błąd zapisu daty");
                  }
                }}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--text-primary)",
                  fontSize: 11.5,
                  padding: 0,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              />
            </label>

            <select
              value={normalizeStatus(activeOrder.status)}
              onChange={async (e) => {
                try {
                  await updateOrder({
                    id: activeOrder._id,
                    status: e.target.value as VisiblePaintShopStatus,
                  });
                  toast.success("Zmieniono status zamówienia");
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Błąd zmiany statusu");
                }
              }}
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                padding: "4px 9px",
                borderRadius: 6,
                border: `1px solid ${STATUS_META[normalizeStatus(activeOrder.status)].border}`,
                background: STATUS_META[normalizeStatus(activeOrder.status)].bg,
                color: STATUS_META[normalizeStatus(activeOrder.status)].color,
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              {STATUS_LIST.map((st) => (
                <option key={st} value={st}>
                  {STATUS_META[st].label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Lista zamówień */}
      {!activeOrder ? (
        <div>
          {showNewOrderForm && (
            <form
              onSubmit={handleCreateOrder}
              style={{
                padding: "14px 16px",
                borderBottom: "1px solid var(--overlay-border)",
                background: "var(--bg-elevated)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)" }}>
                Nowe zamówienie do lakierni
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(200px, 1.4fr) 1fr 1fr 1fr 1fr",
                  gap: 10,
                }}
              >
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: "var(--text-muted)" }}>
                  <span>Zlecenie CRM (opcjonalnie)</span>
                  <select
                    style={fieldInputStyle}
                    value={newCrmOrderId}
                    onChange={(e) => setNewCrmOrderId(e.target.value)}
                  >
                    <option value="">— brak powiązania —</option>
                    {crmOrders.map((o) => (
                      <option key={o._id} value={o._id}>
                        {o.orderNumber} · {o.clientName}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: "var(--text-muted)" }}>
                  <span>Lakiernia (opcjonalnie)</span>
                  <input
                    type="text"
                    style={fieldInputStyle}
                    placeholder="np. Lakiernia X"
                    value={newSupplierName}
                    onChange={(e) => setNewSupplierName(e.target.value)}
                  />
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: "var(--text-muted)" }}>
                  <span>Termin zamówienia</span>
                  <input
                    type="date"
                    style={fieldInputStyle}
                    value={newOrderDate}
                    onChange={(e) => setNewOrderDate(e.target.value)}
                  />
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: "var(--text-muted)" }}>
                  <span>Termin odbioru</span>
                  <input
                    type="date"
                    style={fieldInputStyle}
                    value={newPickupDate}
                    onChange={(e) => setNewPickupDate(e.target.value)}
                  />
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: "var(--text-muted)" }}>
                  <span>Status</span>
                  <select
                    style={fieldInputStyle}
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as VisiblePaintShopStatus)}
                  >
                    {STATUS_LIST.map((st) => (
                      <option key={st} value={st}>
                        {STATUS_META[st].label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setShowNewOrderForm(false)}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 6,
                    border: "1px solid var(--border-default)",
                    background: "transparent",
                    color: "var(--text-secondary)",
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={creatingOrder}
                  style={{
                    padding: "6px 14px",
                    borderRadius: 6,
                    border: "none",
                    background: "#238636",
                    color: "#ffffff",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: creatingOrder ? "wait" : "pointer",
                  }}
                >
                  {creatingOrder ? "Tworzenie…" : "Utwórz i dodaj pozycje →"}
                </button>
              </div>
            </form>
          )}

          {orders === undefined ? (
            <div style={{ padding: "28px 16px", textAlign: "center", fontSize: 12.5, color: "var(--text-dim)" }}>
              Ładowanie zamówień do lakierni…
            </div>
          ) : filteredOrders.length === 0 ? (
            <div style={{ padding: "28px 16px", textAlign: "center", color: "var(--text-dim)", fontSize: 12.5 }}>
              {orders.length === 0
                ? "Brak zamówień do lakierni. Kliknij „+ Nowe zamówienie”, aby utworzyć pierwsze."
                : "Brak zamówień spełniających wybrany filtr."}
            </div>
          ) : (
            <div>
              {filteredOrders.map((po) => {
                const normalizedStatus = normalizeStatus(po.status);
                const statusInfo = STATUS_META[normalizedStatus];
                return (
                  <div
                    key={po._id}
                    onClick={() => setActiveOrderId(po._id)}
                    style={{
                      padding: "10px 16px",
                      borderBottom: "1px solid var(--overlay-border)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      cursor: "pointer",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0, flex: 1, flexWrap: "wrap" }}>
                      <span style={{ fontFamily: "var(--mono)", fontWeight: 700, fontSize: 13, color: "var(--text-primary)" }}>
                        {po.orderNumber}
                      </span>
                      {po.crmOrder && (
                        <Link
                          href={`/admin/zlecenia/${po.crmOrder._id}`}
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            fontSize: 12,
                            color: "var(--tone-info, #3b82f6)",
                            textDecoration: "none",
                          }}
                        >
                          <span>{po.crmOrder.orderNumber} · {po.crmOrder.clientName}</span>
                          <ArrowUpRight size={12} />
                        </Link>
                      )}
                      {po.supplierName && (
                        <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                          · {po.supplierName}
                        </span>
                      )}
                      <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                        Pozycje: {po.items.length} ({po.receivedPieces}/{po.totalPieces} szt.)
                      </span>
                      <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                        Zam.: {formatDatePl(po.orderDate)} · Odb.: {formatDatePl(po.pickupDate)}
                      </span>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: "3px 8px",
                          borderRadius: 999,
                          background: statusInfo.bg,
                          color: statusInfo.color,
                          border: `1px solid ${statusInfo.border}`,
                        }}
                      >
                        {statusInfo.label}
                      </span>

                      {confirmDeleteOrderId === po._id ? (
                        <div onClick={(e) => e.stopPropagation()} style={{ display: "inline-flex", gap: 4 }}>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await deleteOrder({ id: po._id });
                                setConfirmDeleteOrderId(null);
                                toast.success(`Usunięto ${po.orderNumber}`);
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : "Błąd usuwania");
                              }
                            }}
                            style={{
                              fontSize: 11,
                              padding: "3px 8px",
                              borderRadius: 5,
                              border: "none",
                              background: "#dc2626",
                              color: "#fff",
                              cursor: "pointer",
                            }}
                          >
                            Usuń
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteOrderId(null)}
                            style={{
                              fontSize: 11,
                              padding: "3px 8px",
                              borderRadius: 5,
                              border: "1px solid var(--border-default)",
                              background: "transparent",
                              color: "var(--text-muted)",
                              cursor: "pointer",
                            }}
                          >
                            Anuluj
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          title="Usuń zamówienie"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteOrderId(po._id);
                          }}
                          style={{
                            background: "transparent",
                            border: "none",
                            color: "var(--text-muted)",
                            padding: 4,
                            cursor: "pointer",
                            display: "inline-flex",
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                      <ChevronRight size={15} style={{ color: "var(--text-muted)" }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Szczegóły zamówienia do lakierni (lista pozycji, bez CAD i bez maili) */
        <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                Pozycje ({activeOrder.items.length})
              </span>
              {activeOrder.items.length > 0 && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    fontFamily: "var(--mono)",
                    color: activeOrder.receivedPieces >= activeOrder.totalPieces ? "var(--tone-success, #22c55e)" : "var(--text-muted)",
                  }}
                >
                  · Odebrano {activeOrder.receivedPieces}/{activeOrder.totalPieces}
                </span>
              )}
              {isOrderLocked && (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: "var(--text-muted)" }}>
                  <Lock size={12} /> Zablokowane do edycji (status: {STATUS_META[normalizeStatus(activeOrder.status)].label})
                </span>
              )}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {activeOrder.items.length > 0 && activeOrder.receivedPieces < activeOrder.totalPieces && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await receiveAllItems({ paintShopOrderId: activeOrder._id, received: true });
                      toast.success("Potwierdzono odbiór wszystkich pozycji");
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Błąd potwierdzania odbioru");
                    }
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "5px 9px",
                    borderRadius: 6,
                    border: "1px solid rgba(34, 197, 94, 0.35)",
                    background: "rgba(34, 197, 94, 0.12)",
                    color: "var(--tone-success, #22c55e)",
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <CheckCheck size={13} /> Odbierz wszystkie
                </button>
              )}
              {!isOrderLocked && (
                <button
                  type="button"
                  disabled={addingItem}
                  onClick={() => void handleAddPosition()}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "5px 10px",
                    borderRadius: 6,
                    border: "none",
                    background: "#d41d3c",
                    color: "#ffffff",
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: addingItem ? "wait" : "pointer",
                  }}
                >
                  <Plus size={13} /> {addingItem ? "Dodawanie…" : "Dodaj pozycję"}
                </button>
              )}
            </div>
          </div>

          {activeOrder.items.length === 0 ? (
            <div style={{ padding: "24px 12px", textAlign: "center", fontSize: 12.5, color: "var(--text-dim)" }}>
              Brak pozycji. Kliknij „+ Dodaj pozycję”, aby dodać pierwszą.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {activeOrder.items.map((item) => {
                const isReceived = (item.receivedQuantity ?? 0) >= item.quantity;
                return (
                  <div
                    key={item._id}
                    style={{
                      padding: "10px 12px",
                      borderRadius: 8,
                      border: isReceived ? "1px solid rgba(34, 197, 94, 0.4)" : "1px solid var(--border-default)",
                      background: isReceived ? "rgba(34, 197, 94, 0.05)" : "var(--bg-elevated)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                      <div style={{ flex: "1.6 1 200px", minWidth: 0 }}>
                        <InlineTextField
                          key={`${item._id}-name-${item.name}`}
                          initialValue={item.name}
                          placeholder="Nazwa pozycji…"
                          disabled={isOrderLocked}
                          bold
                          onSave={async (val) => {
                            await updateItem({ itemId: item._id, name: val });
                            toast.success(`Zmieniono nazwę na: ${val}`);
                          }}
                        />
                      </div>

                      <div style={{ flex: "1 1 130px", minWidth: 0 }}>
                        <InlineTextField
                          key={`${item._id}-color-${item.colorCode ?? ""}`}
                          initialValue={item.colorCode ?? ""}
                          placeholder="Kolor / RAL (np. RAL 7016)…"
                          disabled={isOrderLocked}
                          onSave={async (val) => {
                            await updateItem({ itemId: item._id, colorCode: val || null });
                            toast.success("Zapisano kolor / RAL");
                          }}
                        />
                      </div>

                      <InlineNumberField
                        key={`${item._id}-qty-${item.quantity}`}
                        label="Ilość"
                        unit="szt."
                        initialValue={item.quantity}
                        disabled={isOrderLocked}
                        onSave={async (val) => {
                          if (val !== null) {
                            await updateItem({ itemId: item._id, quantity: val });
                            toast.success(`Zapisano ilość: ${val} szt.`);
                          }
                        }}
                      />

                      <InlineNumberField
                        key={`${item._id}-len-${item.lengthMm ?? "none"}`}
                        label="Długość"
                        unit="mm"
                        initialValue={item.lengthMm}
                        allowEmpty
                        width={64}
                        disabled={isOrderLocked}
                        onSave={async (val) => {
                          await updateItem({ itemId: item._id, lengthMm: val });
                          toast.success(val !== null ? `Zapisano długość: ${val} mm` : "Wyczyszczono długość");
                        }}
                      />

                      <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await updateItemReceipt({
                                itemId: item._id,
                                receivedQuantity: isReceived ? 0 : item.quantity,
                              });
                              toast.success(isReceived ? `Cofnięto odbiór: ${item.name}` : `Odebrano: ${item.name}`);
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : "Błąd zapisu odbioru");
                            }
                          }}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            padding: "4px 9px",
                            borderRadius: 6,
                            border: isReceived ? "1px solid rgba(34, 197, 94, 0.45)" : "1px solid var(--border-default)",
                            background: isReceived ? "rgba(34, 197, 94, 0.16)" : "var(--bg-surface)",
                            color: isReceived ? "var(--tone-success, #22c55e)" : "var(--text-secondary)",
                            fontSize: 11.5,
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          {isReceived ? <Check size={12} /> : <Circle size={12} />}
                          <span>{isReceived ? "Odebrane" : "Odbierz"}</span>
                        </button>

                        {!isOrderLocked && (
                          <button
                            type="button"
                            title="Usuń pozycję"
                            onClick={async () => {
                              try {
                                await removeItem({ itemId: item._id });
                                toast.success(`Usunięto: ${item.name}`);
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : "Błąd usuwania pozycji");
                              }
                            }}
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "var(--text-muted)",
                              padding: 4,
                              cursor: "pointer",
                              display: "inline-flex",
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>

                    <InlineTextField
                      key={`${item._id}-notes-${item.notes ?? ""}`}
                      initialValue={item.notes ?? ""}
                      placeholder="Uwagi / opis pozycji (opcjonalnie)…"
                      disabled={isOrderLocked}
                      onSave={async (val) => {
                        await updateItem({ itemId: item._id, notes: val || null });
                        toast.success("Zapisano uwagi");
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
