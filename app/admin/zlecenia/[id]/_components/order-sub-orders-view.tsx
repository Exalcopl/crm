"use client";

import React, { useMemo, useState } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import {
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  FileUp,
  Layers,
  Package,
  Scale,
  Send,
  SquareStack,
} from "lucide-react";
import {
  MOCK_MATERIAL_ORDERS,
  type MaterialOrderDocument,
  type MaterialOrderItem,
  type MaterialOrderStatus,
} from "./mock-material-orders";

type ViewMode = "orders" | "positions";
type StatusFilter = "all" | MaterialOrderStatus;

const STATUS_META: Record<
  MaterialOrderStatus,
  { label: string; color: string; bg: string; border: string; icon: React.ReactNode }
> = {
  do_zamowienia: {
    label: "Do zamówienia",
    color: "#fbbf24",
    bg: "rgba(245, 158, 11, 0.14)",
    border: "rgba(251, 191, 36, 0.35)",
    icon: <Clock size={12} />,
  },
  zamowiono: {
    label: "Zamówiono",
    color: "#38bdf8",
    bg: "rgba(56, 189, 248, 0.14)",
    border: "rgba(56, 189, 248, 0.35)",
    icon: <Send size={12} />,
  },
  odebrane: {
    label: "Odebrane",
    color: "#34d399",
    bg: "rgba(16, 185, 129, 0.14)",
    border: "rgba(52, 211, 153, 0.35)",
    icon: <CheckCircle2 size={12} />,
  },
};

const STATUS_CYCLE: MaterialOrderStatus[] = ["do_zamowienia", "zamowiono", "odebrane"];

function formatNum(value: number, decimals = 2): string {
  return value.toLocaleString("pl-PL", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatPLN(value: number): string {
  return `${formatNum(value, 2)} zł`;
}

function KpiCard({
  label,
  value,
  sublabel,
  icon,
  accent,
}: {
  label: string;
  value: string;
  sublabel: string;
  icon: React.ReactNode;
  accent?: string;
}) {
  return (
    <div
      style={{
        background: "#11161d",
        border: "1px solid rgba(255, 255, 255, 0.07)",
        borderRadius: 10,
        padding: "12px 15px",
        display: "flex",
        flexDirection: "column",
        gap: 6,
        minWidth: 0,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <span
          style={{
            fontSize: 11,
            fontWeight: 600,
            textTransform: "uppercase",
            letterSpacing: "0.04em",
            color: "#8b949e",
          }}
        >
          {label}
        </span>
        <span style={{ color: accent ?? "#6e7681", display: "inline-flex" }}>{icon}</span>
      </div>
      <div
        style={{
          fontSize: 20,
          fontWeight: 700,
          color: accent ?? "#f0f6fc",
          fontFamily: "var(--mono)",
          letterSpacing: "-0.02em",
          lineHeight: 1.15,
        }}
      >
        {value}
      </div>
      <div style={{ fontSize: 11.5, color: "#6e7681" }}>{sublabel}</div>
    </div>
  );
}

interface PositionGroupEntry {
  orderId: string;
  orderNumber: string;
  supplierName: string;
  materialName: string;
  materialVariant?: string;
  thicknessLabel: string;
  accentColor: string;
  status: MaterialOrderStatus;
  item: MaterialOrderItem;
}

export function OrderSubOrdersView({ orderId }: { orderId: Id<"orders"> }) {
  const [orders, setOrders] = useState<MaterialOrderDocument[]>(MOCK_MATERIAL_ORDERS);
  const [viewMode, setViewMode] = useState<ViewMode>("orders");
  const [supplierFilter, setSupplierFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(MOCK_MATERIAL_ORDERS.map((o) => [o.id, true]))
  );

  const suppliers = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of orders) {
      map.set(o.supplierName, (map.get(o.supplierName) ?? 0) + 1);
    }
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [orders]);

  const statusCounts = useMemo(() => {
    const counts: Record<MaterialOrderStatus, number> = {
      do_zamowienia: 0,
      zamowiono: 0,
      odebrane: 0,
    };
    for (const o of orders) {
      counts[o.status] += 1;
    }
    return counts;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (supplierFilter !== "all" && o.supplierName !== supplierFilter) return false;
      if (statusFilter !== "all" && o.status !== statusFilter) return false;
      return true;
    });
  }, [orders, supplierFilter, statusFilter]);

  const grandTotals = useMemo(() => {
    let ordersCount = 0;
    let positionsCount = 0;
    let quantity = 0;
    let areaTotalM2 = 0;
    let weightTotalKg = 0;
    let priceTotal = 0;
    const uniqueSuppliers = new Set<string>();

    for (const o of filteredOrders) {
      ordersCount += 1;
      uniqueSuppliers.add(o.supplierName);
      positionsCount += o.totals.positionsCount;
      quantity += o.totals.quantity;
      areaTotalM2 += o.totals.areaTotalM2;
      weightTotalKg += o.totals.weightTotalKg;
      priceTotal += o.totals.priceTotal;
    }

    return {
      ordersCount,
      suppliersCount: uniqueSuppliers.size,
      positionsCount,
      quantity,
      areaTotalM2: Math.round(areaTotalM2 * 100) / 100,
      weightTotalKg: Math.round(weightTotalKg * 100) / 100,
      priceTotal: Math.round(priceTotal * 100) / 100,
    };
  }, [filteredOrders]);

  const positionGroups = useMemo(() => {
    const map = new Map<string, PositionGroupEntry[]>();
    for (const order of filteredOrders) {
      for (const item of order.items) {
        const list = map.get(item.glassPosition) ?? [];
        list.push({
          orderId: order.id,
          orderNumber: order.orderNumber,
          supplierName: order.supplierName,
          materialName: order.materialName,
          materialVariant: order.materialVariant,
          thicknessLabel: order.thicknessLabel,
          accentColor: order.accentColor,
          status: order.status,
          item,
        });
        map.set(item.glassPosition, list);
      }
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
      .map(([position, entries]) => {
        const totalQty = entries.reduce((acc, e) => acc + e.item.quantity, 0);
        const totalWeight =
          Math.round(entries.reduce((acc, e) => acc + e.item.weightTotalKg, 0) * 100) / 100;
        const totalPrice =
          Math.round(entries.reduce((acc, e) => acc + e.item.priceTotal, 0) * 100) / 100;
        const dims = entries[0]
          ? `${entries[0].item.widthMm} × ${entries[0].item.heightMm} mm`
          : "—";
        const uniqueMaterials = Array.from(new Set(entries.map((e) => e.materialName)));
        return {
          position,
          entries,
          totalQty,
          totalWeight,
          totalPrice,
          dims,
          uniqueMaterials,
        };
      });
  }, [filteredOrders]);

  function toggleExpand(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function cycleOrderStatus(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        const nextIdx = (STATUS_CYCLE.indexOf(o.status) + 1) % STATUS_CYCLE.length;
        const nextStatus = STATUS_CYCLE[nextIdx];
        toast.success(`Zmieniono status ${o.orderNumber} na „${STATUS_META[nextStatus].label}”`);
        return { ...o, status: nextStatus };
      })
    );
  }

  return (
    <div
      data-order-id={orderId}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 18,
        maxWidth: 1440,
      }}
    >
      {/* Top Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 14,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              background: "rgba(56, 189, 248, 0.12)",
              border: "1px solid rgba(56, 189, 248, 0.25)",
              color: "#38bdf8",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <FileSpreadsheet size={18} />
          </div>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: 17,
                  fontWeight: 700,
                  color: "#f0f6fc",
                  letterSpacing: "-0.01em",
                }}
              >
                Zamówienia materiałów i wypełnień
              </h2>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 600,
                  padding: "2px 8px",
                  borderRadius: 999,
                  background: "rgba(167, 139, 250, 0.12)",
                  border: "1px solid rgba(167, 139, 250, 0.3)",
                  color: "#c4b5fd",
                }}
              >
                Podgląd UI · dane z 3 PDF
              </span>
            </div>
            <div style={{ fontSize: 12, color: "#8b949e", marginTop: 2 }}>
              Zestawienia zamówień dostawców (szkło, panele, blachy) powiązane z położeniem szkła
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {/* Segmented View Switcher */}
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 2,
              padding: 3,
              borderRadius: 8,
              background: "#11161d",
              border: "1px solid rgba(255, 255, 255, 0.08)",
            }}
          >
            <button
              type="button"
              onClick={() => setViewMode("orders")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "5px 11px",
                borderRadius: 6,
                border: "none",
                fontSize: 12,
                fontWeight: viewMode === "orders" ? 600 : 500,
                cursor: "pointer",
                background: viewMode === "orders" ? "rgba(255, 255, 255, 0.1)" : "transparent",
                color: viewMode === "orders" ? "#f0f6fc" : "#8b949e",
                transition: "background 0.12s, color 0.12s",
              }}
            >
              <Package size={13} />
              Wg zamówień
              <span style={{ opacity: 0.65, fontSize: 11 }}>{filteredOrders.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("positions")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "5px 11px",
                borderRadius: 6,
                border: "none",
                fontSize: 12,
                fontWeight: viewMode === "positions" ? 600 : 500,
                cursor: "pointer",
                background: viewMode === "positions" ? "rgba(255, 255, 255, 0.1)" : "transparent",
                color: viewMode === "positions" ? "#f0f6fc" : "#8b949e",
                transition: "background 0.12s, color 0.12s",
              }}
            >
              <Layers size={13} />
              Wg położenia
              <span style={{ opacity: 0.65, fontSize: 11 }}>{positionGroups.length}</span>
            </button>
          </div>

          {/* Upload PDF Placeholder CTA */}
          <button
            type="button"
            onClick={() =>
              toast.info("Import zestawień PDF zostanie podpięty w kolejnym etapie wdrożenia.")
            }
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
              padding: "7px 14px",
              borderRadius: 8,
              border: "1px solid rgba(52, 211, 153, 0.35)",
              background: "rgba(16, 185, 129, 0.14)",
              color: "#6ee7b7",
              fontSize: 12.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <FileUp size={14} />
            Wgraj zestawienie (PDF)
          </button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))",
          gap: 12,
        }}
      >
        <KpiCard
          label="Zamówienia"
          value={String(grandTotals.ordersCount)}
          sublabel={`${grandTotals.suppliersCount} ${grandTotals.suppliersCount === 1 ? "dostawca" : "dostawców"}`}
          icon={<Building2 size={15} />}
          accent="#38bdf8"
        />
        <KpiCard
          label="Elementy"
          value={`${grandTotals.quantity} szt.`}
          sublabel={`${grandTotals.positionsCount} pozycji w tabelach`}
          icon={<SquareStack size={15} />}
        />
        <KpiCard
          label="Powierzchnia"
          value={`${formatNum(grandTotals.areaTotalM2)} m²`}
          sublabel="Łączna powierzchnia"
          icon={<Layers size={15} />}
        />
        <KpiCard
          label="Masa całkowita"
          value={`${formatNum(grandTotals.weightTotalKg)} kg`}
          sublabel="Łączna waga dostaw"
          icon={<Scale size={15} />}
        />
        <KpiCard
          label="Wartość łącznie"
          value={formatPLN(grandTotals.priceTotal)}
          sublabel="Suma netto z zestawień"
          icon={<FileSpreadsheet size={15} />}
          accent="#34d399"
        />
      </div>

      {/* Filter Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          padding: "10px 14px",
          background: "#11161d",
          border: "1px solid rgba(255, 255, 255, 0.07)",
          borderRadius: 10,
        }}
      >
        {/* Supplier Filter */}
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span style={{ fontSize: 11.5, color: "#6e7681", marginRight: 4 }}>Dostawca:</span>
          <button
            type="button"
            onClick={() => setSupplierFilter("all")}
            style={{
              padding: "4px 10px",
              borderRadius: 6,
              border:
                supplierFilter === "all"
                  ? "1px solid rgba(255, 255, 255, 0.16)"
                  : "1px solid transparent",
              background:
                supplierFilter === "all" ? "rgba(255, 255, 255, 0.08)" : "transparent",
              color: supplierFilter === "all" ? "#f0f6fc" : "#8b949e",
              fontSize: 12,
              fontWeight: supplierFilter === "all" ? 600 : 500,
              cursor: "pointer",
            }}
          >
            Wszyscy <span style={{ opacity: 0.6, marginLeft: 3 }}>{orders.length}</span>
          </button>
          {suppliers.map((sup) => {
            const active = supplierFilter === sup.name;
            return (
              <button
                key={sup.name}
                type="button"
                onClick={() => setSupplierFilter(sup.name)}
                style={{
                  padding: "4px 10px",
                  borderRadius: 6,
                  border: active
                    ? "1px solid rgba(56, 189, 248, 0.35)"
                    : "1px solid rgba(255, 255, 255, 0.06)",
                  background: active ? "rgba(56, 189, 248, 0.12)" : "rgba(255, 255, 255, 0.02)",
                  color: active ? "#7dd3fc" : "#c9d1d9",
                  fontSize: 12,
                  fontWeight: active ? 600 : 500,
                  cursor: "pointer",
                }}
              >
                {sup.name} <span style={{ opacity: 0.6, marginLeft: 3 }}>{sup.count}</span>
              </button>
            );
          })}
        </div>

        {/* Status Filter */}
        <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
          {(
            [
              { id: "all", label: "Wszystkie", count: orders.length },
              { id: "do_zamowienia", label: "Do zamówienia", count: statusCounts.do_zamowienia },
              { id: "zamowiono", label: "Zamówiono", count: statusCounts.zamowiono },
              { id: "odebrane", label: "Odebrane", count: statusCounts.odebrane },
            ] as Array<{ id: StatusFilter; label: string; count: number }>
          ).map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                style={{
                  padding: "4px 9px",
                  borderRadius: 6,
                  border: "none",
                  background: active ? "rgba(255, 255, 255, 0.09)" : "transparent",
                  color: active ? "#f0f6fc" : "#8b949e",
                  fontSize: 11.5,
                  fontWeight: active ? 600 : 500,
                  cursor: "pointer",
                }}
              >
                {tab.label}
                <span style={{ opacity: 0.6, marginLeft: 4, fontSize: 10.5 }}>{tab.count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content */}
      {filteredOrders.length === 0 ? (
        <div
          style={{
            background: "#11161d",
            border: "1px solid rgba(255, 255, 255, 0.07)",
            borderRadius: 10,
            padding: "36px 20px",
            textAlign: "center",
            color: "#8b949e",
            fontSize: 13,
          }}
        >
          Brak zamówień spełniających wybrane filtry.
        </div>
      ) : viewMode === "orders" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {filteredOrders.map((order) => {
            const isExpanded = Boolean(expandedIds[order.id]);
            const statusMeta = STATUS_META[order.status];

            return (
              <section
                key={order.id}
                style={{
                  background: "#11161d",
                  border: "1px solid rgba(255, 255, 255, 0.08)",
                  borderRadius: 10,
                  overflow: "hidden",
                }}
              >
                {/* Order Card Header */}
                <div
                  onClick={() => toggleExpand(order.id)}
                  style={{
                    padding: "13px 16px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 14,
                    flexWrap: "wrap",
                    cursor: "pointer",
                    userSelect: "none",
                    background: isExpanded ? "rgba(255, 255, 255, 0.02)" : "transparent",
                    borderBottom: isExpanded ? "1px solid rgba(255, 255, 255, 0.06)" : "none",
                  }}
                >
                  {/* Left: Chevron + Order Number + Supplier + Date */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 10,
                      minWidth: 0,
                      flex: 1,
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        color: "#6e7681",
                        marginTop: 3,
                        flexShrink: 0,
                      }}
                    >
                      {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </span>
                    <div style={{ display: "flex", flexDirection: "column", gap: 5, minWidth: 0 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: "50%",
                            background: order.accentColor,
                            flexShrink: 0,
                          }}
                        />
                        <span
                          style={{
                            fontFamily: "var(--mono)",
                            fontSize: 13,
                            fontWeight: 700,
                            color: "#f0f6fc",
                          }}
                        >
                          {order.orderNumber}
                        </span>
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "2px 8px",
                            borderRadius: 6,
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: "#c9d1d9",
                            background: "rgba(255, 255, 255, 0.05)",
                            border: "1px solid rgba(255, 255, 255, 0.09)",
                          }}
                        >
                          <Building2 size={11} style={{ opacity: 0.75 }} />
                          {order.supplierName}
                        </span>
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            fontSize: 11.5,
                            color: "#8b949e",
                            fontFamily: "var(--mono)",
                          }}
                        >
                          <Calendar size={11} style={{ opacity: 0.7 }} />
                          {order.documentDate}
                        </span>
                      </div>

                      {/* Material Spec Sub-row */}
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <span
                          style={{
                            fontSize: 13.5,
                            fontWeight: 600,
                            color: "#e6edf3",
                          }}
                        >
                          {order.materialName}
                        </span>
                        {order.materialVariant && (
                          <span style={{ fontSize: 12, color: "#8b949e" }}>
                            ({order.materialVariant})
                          </span>
                        )}
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            fontFamily: "var(--mono)",
                            padding: "1px 7px",
                            borderRadius: 5,
                            background: `${order.accentColor}1a`,
                            border: `1px solid ${order.accentColor}44`,
                            color: order.accentColor,
                          }}
                        >
                          Grubość: {order.thicknessLabel}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right: Inline Summary + Clickable Status Badge */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 14,
                      flexWrap: "wrap",
                      flexShrink: 0,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        fontFamily: "var(--mono)",
                        fontSize: 12,
                        color: "#8b949e",
                      }}
                    >
                      <span>
                        <strong style={{ color: "#e6edf3" }}>{order.totals.quantity}</strong> szt.
                      </span>
                      <span style={{ opacity: 0.35 }}>·</span>
                      <span>
                        <strong style={{ color: "#e6edf3" }}>
                          {formatNum(order.totals.areaTotalM2)}
                        </strong>{" "}
                        m²
                      </span>
                      <span style={{ opacity: 0.35 }}>·</span>
                      <span>
                        <strong style={{ color: "#e6edf3" }}>
                          {formatNum(order.totals.weightTotalKg)}
                        </strong>{" "}
                        kg
                      </span>
                      <span style={{ opacity: 0.35 }}>·</span>
                      <span style={{ color: "#34d399", fontWeight: 700, fontSize: 13 }}>
                        {formatPLN(order.totals.priceTotal)}
                      </span>
                    </div>

                    <button
                      type="button"
                      title="Kliknij, aby przełączyć status (podgląd UI)"
                      onClick={(e) => cycleOrderStatus(order.id, e)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        padding: "4px 10px",
                        borderRadius: 999,
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: statusMeta.color,
                        background: statusMeta.bg,
                        border: `1px solid ${statusMeta.border}`,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {statusMeta.icon}
                      {statusMeta.label}
                    </button>
                  </div>
                </div>

                {/* Technical Table */}
                {isExpanded && (
                  <div style={{ overflowX: "auto" }}>
                    <table
                      style={{
                        width: "100%",
                        borderCollapse: "collapse",
                        fontSize: 12.5,
                      }}
                    >
                      <thead>
                        <tr
                          style={{
                            background: "rgba(255, 255, 255, 0.025)",
                            borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
                            color: "#8b949e",
                            fontSize: 11,
                            fontWeight: 600,
                            textTransform: "uppercase",
                            letterSpacing: "0.03em",
                          }}
                        >
                          <th style={{ padding: "9px 12px 9px 16px", textAlign: "center", width: 46 }}>
                            L.p.
                          </th>
                          <th style={{ padding: "9px 12px", textAlign: "left" }}>
                            Wymiary (Szer. × Wys.)
                          </th>
                          <th style={{ padding: "9px 12px", textAlign: "right" }}>Ilość</th>
                          <th style={{ padding: "9px 12px", textAlign: "right" }}>Pow. poj. [m²]</th>
                          <th style={{ padding: "9px 12px", textAlign: "right" }}>Pow. razem [m²]</th>
                          <th style={{ padding: "9px 12px", textAlign: "right" }}>Masa [kg]</th>
                          <th style={{ padding: "9px 12px", textAlign: "right" }}>Cena / m²</th>
                          <th style={{ padding: "9px 12px", textAlign: "right" }}>Za szt.</th>
                          <th style={{ padding: "9px 12px", textAlign: "right" }}>Razem</th>
                          <th style={{ padding: "9px 16px 9px 12px", textAlign: "left" }}>
                            Położenie szkła
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {order.items.map((item) => (
                          <tr
                            key={`${order.id}-${item.lp}`}
                            style={{
                              borderBottom: "1px solid rgba(255, 255, 255, 0.04)",
                              color: "#c9d1d9",
                            }}
                          >
                            <td
                              style={{
                                padding: "9px 12px 9px 16px",
                                textAlign: "center",
                                fontFamily: "var(--mono)",
                                color: "#6e7681",
                              }}
                            >
                              {item.lp}
                            </td>
                            <td
                              style={{
                                padding: "9px 12px",
                                fontFamily: "var(--mono)",
                                fontWeight: 600,
                                color: "#f0f6fc",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {item.widthMm}{" "}
                              <span style={{ color: "#6e7681", fontWeight: 400 }}>×</span>{" "}
                              {item.heightMm}{" "}
                              <span style={{ color: "#6e7681", fontWeight: 400, fontSize: 11 }}>
                                mm
                              </span>
                            </td>
                            <td
                              style={{
                                padding: "9px 12px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                fontWeight: 600,
                                color: "#e6edf3",
                              }}
                            >
                              {item.quantity}
                            </td>
                            <td
                              style={{
                                padding: "9px 12px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                color: "#8b949e",
                              }}
                            >
                              {formatNum(item.areaUnitM2)}
                            </td>
                            <td
                              style={{
                                padding: "9px 12px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                color: "#e6edf3",
                              }}
                            >
                              {formatNum(item.areaTotalM2)}
                            </td>
                            <td
                              style={{
                                padding: "9px 12px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                color: "#c9d1d9",
                              }}
                            >
                              {formatNum(item.weightTotalKg)}
                            </td>
                            <td
                              style={{
                                padding: "9px 12px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                color: "#8b949e",
                              }}
                            >
                              {formatNum(item.pricePerM2)}
                            </td>
                            <td
                              style={{
                                padding: "9px 12px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                color: "#c9d1d9",
                              }}
                            >
                              {formatNum(item.pricePerUnit)}
                            </td>
                            <td
                              style={{
                                padding: "9px 12px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                fontWeight: 600,
                                color: "#f0f6fc",
                              }}
                            >
                              {formatPLN(item.priceTotal)}
                            </td>
                            <td style={{ padding: "9px 16px 9px 12px", whiteSpace: "nowrap" }}>
                              <span
                                style={{
                                  display: "inline-block",
                                  fontFamily: "var(--mono)",
                                  fontSize: 11.5,
                                  padding: "2px 8px",
                                  borderRadius: 5,
                                  background: "rgba(255, 255, 255, 0.04)",
                                  border: "1px solid rgba(255, 255, 255, 0.08)",
                                  color: "#93c5fd",
                                }}
                              >
                                {item.glassPosition}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr
                          style={{
                            background: "rgba(255, 255, 255, 0.03)",
                            borderTop: "1px solid rgba(255, 255, 255, 0.08)",
                            fontFamily: "var(--mono)",
                            fontSize: 12,
                            fontWeight: 700,
                            color: "#f0f6fc",
                          }}
                        >
                          <td
                            colSpan={2}
                            style={{
                              padding: "10px 12px 10px 16px",
                              fontFamily: "inherit",
                              color: "#8b949e",
                              fontWeight: 600,
                            }}
                          >
                            Razem ({order.totals.positionsCount}{" "}
                            {order.totals.positionsCount === 1 ? "pozycja" : "pozycje/pozycji"})
                          </td>
                          <td style={{ padding: "10px 12px", textAlign: "right" }}>
                            {order.totals.quantity}
                          </td>
                          <td style={{ padding: "10px 12px", textAlign: "right", color: "#6e7681" }}>
                            —
                          </td>
                          <td style={{ padding: "10px 12px", textAlign: "right" }}>
                            {formatNum(order.totals.areaTotalM2)}
                          </td>
                          <td style={{ padding: "10px 12px", textAlign: "right" }}>
                            {formatNum(order.totals.weightTotalKg)}
                          </td>
                          <td style={{ padding: "10px 12px", textAlign: "right", color: "#6e7681" }}>
                            —
                          </td>
                          <td style={{ padding: "10px 12px", textAlign: "right", color: "#6e7681" }}>
                            —
                          </td>
                          <td style={{ padding: "10px 12px", textAlign: "right", color: "#34d399" }}>
                            {formatPLN(order.totals.priceTotal)}
                          </td>
                          <td
                            style={{
                              padding: "10px 16px 10px 12px",
                              fontFamily: "inherit",
                              fontWeight: 500,
                              fontSize: 11.5,
                              color: "#6e7681",
                            }}
                          >
                            Odbiorca: {order.recipientName}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        /* Cross-Order View: Grouped by Położenie szkła */
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(460px, 1fr))",
            gap: 14,
          }}
        >
          {positionGroups.map((group) => (
            <section
              key={group.position}
              style={{
                background: "#11161d",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                borderRadius: 10,
                overflow: "hidden",
                display: "flex",
                flexDirection: "column",
              }}
            >
              {/* Position Header */}
              <div
                style={{
                  padding: "11px 14px",
                  borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
                  background: "rgba(255, 255, 255, 0.02)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span
                    style={{
                      fontFamily: "var(--mono)",
                      fontSize: 12.5,
                      fontWeight: 700,
                      color: "#93c5fd",
                    }}
                  >
                    {group.position}
                  </span>
                  <span
                    style={{
                      fontFamily: "var(--mono)",
                      fontSize: 11.5,
                      color: "#8b949e",
                      padding: "1px 7px",
                      borderRadius: 5,
                      background: "rgba(255, 255, 255, 0.04)",
                    }}
                  >
                    {group.dims}
                  </span>
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontFamily: "var(--mono)",
                    fontSize: 11.5,
                    color: "#8b949e",
                  }}
                >
                  <span>{formatNum(group.totalWeight)} kg</span>
                  <span style={{ opacity: 0.35 }}>·</span>
                  <span style={{ color: "#34d399", fontWeight: 700 }}>
                    {formatPLN(group.totalPrice)}
                  </span>
                </div>
              </div>

              {/* Components in this Position */}
              <div style={{ display: "flex", flexDirection: "column" }}>
                {group.entries.map((entry, idx) => {
                  const statusMeta = STATUS_META[entry.status];
                  return (
                    <div
                      key={`${entry.orderId}-${entry.item.lp}-${idx}`}
                      style={{
                        padding: "10px 14px",
                        borderTop: idx === 0 ? "none" : "1px solid rgba(255, 255, 255, 0.04)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "stretch", gap: 10, minWidth: 0 }}>
                        <span
                          style={{
                            width: 3,
                            borderRadius: 2,
                            background: entry.accentColor,
                            flexShrink: 0,
                          }}
                        />
                        <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: 13,
                              fontWeight: 600,
                              color: "#f0f6fc",
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                              flexWrap: "wrap",
                            }}
                          >
                            <span>{entry.materialName}</span>
                            <span
                              style={{
                                fontSize: 10.5,
                                fontFamily: "var(--mono)",
                                color: "#8b949e",
                              }}
                            >
                              ({entry.thicknessLabel})
                            </span>
                          </div>
                          <div
                            style={{
                              fontSize: 11.5,
                              color: "#8b949e",
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                              flexWrap: "wrap",
                            }}
                          >
                            <span>{entry.supplierName}</span>
                            <span style={{ opacity: 0.4 }}>·</span>
                            <span style={{ fontFamily: "var(--mono)", fontSize: 11 }}>
                              L.p. {entry.item.lp}
                            </span>
                            <span style={{ opacity: 0.4 }}>·</span>
                            <span style={{ color: statusMeta.color }}>{statusMeta.label}</span>
                          </div>
                        </div>
                      </div>

                      <div
                        style={{
                          textAlign: "right",
                          fontFamily: "var(--mono)",
                          fontSize: 12,
                          flexShrink: 0,
                        }}
                      >
                        <div style={{ color: "#f0f6fc", fontWeight: 600 }}>
                          {entry.item.quantity} szt. · {formatPLN(entry.item.priceTotal)}
                        </div>
                        <div style={{ color: "#6e7681", fontSize: 11 }}>
                          {formatNum(entry.item.areaTotalM2)} m² · {formatNum(entry.item.weightTotalKg)} kg
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
