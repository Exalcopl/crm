"use client";

import React, { useMemo, useState } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { Check, ChevronDown, ChevronRight, FileUp } from "lucide-react";
import { MOCK_MATERIAL_ORDERS, type MaterialOrderDocument } from "./mock-material-orders";

function formatNum(value: number, decimals = 2): string {
  return value.toLocaleString("pl-PL", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatPLN(value: number): string {
  return `${formatNum(value, 2)} zł`;
}

export function OrderSubOrdersView({ orderId }: { orderId: Id<"orders"> }) {
  const [orders, setOrders] = useState<MaterialOrderDocument[]>(MOCK_MATERIAL_ORDERS);
  const [supplierFilter, setSupplierFilter] = useState<string>("all");
  const [onlyPickedUp, setOnlyPickedUp] = useState(false);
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

  const pickedUpCount = useMemo(
    () => orders.filter((o) => o.pickedUp).length,
    [orders]
  );

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (supplierFilter !== "all" && o.supplierName !== supplierFilter) return false;
      if (onlyPickedUp && !o.pickedUp) return false;
      return true;
    });
  }, [orders, supplierFilter, onlyPickedUp]);

  function toggleExpand(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function toggleOrderPickedUp(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== id) return o;
        const nextVal = !o.pickedUp;
        toast.success(
          nextVal
            ? `Oznaczono ${o.orderNumber} jako odebrane`
            : `Cofnięto odbiór ${o.orderNumber}`
        );
        return {
          ...o,
          pickedUp: nextVal,
          items: o.items.map((it) => ({ ...it, pickedUp: nextVal })),
        };
      })
    );
  }

  function toggleItemPickedUp(orderDocId: string, lp: number) {
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== orderDocId) return o;
        const nextItems = o.items.map((it) =>
          it.lp === lp ? { ...it, pickedUp: !it.pickedUp } : it
        );
        const allPicked = nextItems.length > 0 && nextItems.every((it) => it.pickedUp);
        return {
          ...o,
          pickedUp: allPicked,
          items: nextItems,
        };
      })
    );
  }

  return (
    <div
      data-order-id={orderId}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        maxWidth: 1400,
      }}
    >
      {/* Minimal Single-Row Toolbar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          padding: "2px 0",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => setSupplierFilter("all")}
              style={{
                padding: "4px 9px",
                borderRadius: 6,
                border: "none",
                background: supplierFilter === "all" ? "rgba(255, 255, 255, 0.08)" : "transparent",
                color: supplierFilter === "all" ? "#f0f6fc" : "#8b949e",
                fontSize: 12,
                fontWeight: supplierFilter === "all" ? 600 : 500,
                cursor: "pointer",
              }}
            >
              Wszyscy
              <span style={{ marginLeft: 5, opacity: 0.5, fontSize: 11 }}>{orders.length}</span>
            </button>
            {suppliers.map((sup) => {
              const active = supplierFilter === sup.name;
              return (
                <button
                  key={sup.name}
                  type="button"
                  onClick={() => setSupplierFilter(sup.name)}
                  style={{
                    padding: "4px 9px",
                    borderRadius: 6,
                    border: "none",
                    background: active ? "rgba(255, 255, 255, 0.08)" : "transparent",
                    color: active ? "#f0f6fc" : "#8b949e",
                    fontSize: 12,
                    fontWeight: active ? 600 : 500,
                    cursor: "pointer",
                  }}
                >
                  {sup.name}
                  <span style={{ marginLeft: 5, opacity: 0.5, fontSize: 11 }}>{sup.count}</span>
                </button>
              );
            })}
          </div>

          <span
            style={{
              width: 1,
              height: 14,
              background: "rgba(255, 255, 255, 0.08)",
            }}
          />

          {/* Single "Odebrano" Filter Toggle */}
          <button
            type="button"
            onClick={() => setOnlyPickedUp((prev) => !prev)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              padding: "4px 9px",
              borderRadius: 6,
              border: "none",
              background: onlyPickedUp ? "rgba(16, 185, 129, 0.14)" : "transparent",
              color: onlyPickedUp ? "#6ee7b7" : "#8b949e",
              fontSize: 12,
              fontWeight: onlyPickedUp ? 600 : 500,
              cursor: "pointer",
            }}
          >
            <Check size={12} style={{ opacity: onlyPickedUp ? 1 : 0.6 }} />
            Odebrano
            <span style={{ marginLeft: 2, opacity: 0.6, fontSize: 11 }}>{pickedUpCount}</span>
          </button>
        </div>

        {/* Subtle Upload PDF Action */}
        <button
          type="button"
          onClick={() =>
            toast.info("Import zestawień PDF zostanie podpięty w kolejnym etapie.")
          }
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "5px 11px",
            borderRadius: 6,
            border: "1px solid rgba(255, 255, 255, 0.1)",
            background: "rgba(255, 255, 255, 0.03)",
            color: "#c9d1d9",
            fontSize: 12,
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          <FileUp size={13} style={{ opacity: 0.75 }} />
          Wgraj PDF
        </button>
      </div>

      {/* Minimalist Order Sections */}
      {filteredOrders.length === 0 ? (
        <div
          style={{
            padding: "32px 16px",
            textAlign: "center",
            color: "#6e7681",
            fontSize: 12.5,
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: 8,
            background: "#11161d",
          }}
        >
          Brak pasujących zamówień.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {filteredOrders.map((order) => {
            const isExpanded = Boolean(expandedIds[order.id]);
            const pickedItemsCount = order.items.filter((it) => it.pickedUp).length;
            const totalItemsCount = order.items.length;
            const isPartial = pickedItemsCount > 0 && pickedItemsCount < totalItemsCount;

            return (
              <section
                key={order.id}
                style={{
                  background: "#11161d",
                  border: "1px solid rgba(255, 255, 255, 0.06)",
                  borderRadius: 8,
                  overflow: "hidden",
                }}
              >
                {/* Compact Single-Row Header */}
                <div
                  onClick={() => toggleExpand(order.id)}
                  style={{
                    padding: "11px 14px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 14,
                    flexWrap: "wrap",
                    cursor: "pointer",
                    userSelect: "none",
                    borderBottom: isExpanded ? "1px solid rgba(255, 255, 255, 0.05)" : "none",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      minWidth: 0,
                      flex: 1,
                      flexWrap: "wrap",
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

                    <span
                      style={{
                        fontSize: 13.5,
                        fontWeight: 600,
                        color: "#f0f6fc",
                        letterSpacing: "-0.01em",
                      }}
                    >
                      {order.materialName}
                    </span>

                    <span
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 11.5,
                        color: "#8b949e",
                      }}
                    >
                      {order.thicknessLabel}
                    </span>

                    <span style={{ color: "rgba(255,255,255,0.14)" }}>·</span>

                    <span style={{ fontSize: 12, color: "#8b949e" }}>{order.supplierName}</span>

                    <span style={{ color: "rgba(255,255,255,0.14)" }}>·</span>

                    <span
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 11.5,
                        color: "#6e7681",
                      }}
                    >
                      {order.orderNumber}
                    </span>

                    <span
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 11,
                        color: "#484f58",
                      }}
                    >
                      {order.documentDate}
                    </span>
                  </div>

                  {/* Right: Quiet Inline Totals + Minimal "Odebrano" Bulk Toggle */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 14,
                      flexShrink: 0,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        fontFamily: "var(--mono)",
                        fontSize: 12,
                        color: "#8b949e",
                      }}
                    >
                      <span>{order.totals.quantity} szt.</span>
                      <span style={{ opacity: 0.3 }}>·</span>
                      <span>{formatNum(order.totals.areaTotalM2)} m²</span>
                      <span style={{ opacity: 0.3 }}>·</span>
                      <span>{formatNum(order.totals.weightTotalKg)} kg</span>
                      <span style={{ opacity: 0.3 }}>·</span>
                      <span style={{ color: "#e6edf3", fontWeight: 600 }}>
                        {formatPLN(order.totals.priceTotal)}
                      </span>
                    </div>

                    <button
                      type="button"
                      title={
                        order.pickedUp
                          ? "Cofnij odbiór całego zamówienia"
                          : "Oznacz całe zamówienie jako odebrane"
                      }
                      onClick={(e) => toggleOrderPickedUp(order.id, e)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        padding: "3px 8px",
                        borderRadius: 5,
                        border: "none",
                        background: order.pickedUp
                          ? "rgba(16, 185, 129, 0.12)"
                          : "rgba(255, 255, 255, 0.03)",
                        color: order.pickedUp
                          ? "#6ee7b7"
                          : isPartial
                            ? "#c9d1d9"
                            : "#6e7681",
                        fontSize: 11.5,
                        fontWeight: 500,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <Check size={12} style={{ opacity: order.pickedUp ? 1 : 0.45 }} />
                      {isPartial ? `Odebrano ${pickedItemsCount}/${totalItemsCount}` : "Odebrano"}
                    </button>
                  </div>
                </div>

                {/* Minimalist Table */}
                {isExpanded && (
                  <div style={{ overflowX: "auto" }}>
                    <table
                      style={{
                        width: "100%",
                        borderCollapse: "collapse",
                        fontSize: 12,
                      }}
                    >
                      <thead>
                        <tr
                          style={{
                            borderBottom: "1px solid rgba(255, 255, 255, 0.05)",
                            color: "#6e7681",
                            fontSize: 10.5,
                            fontWeight: 600,
                            textTransform: "uppercase",
                            letterSpacing: "0.04em",
                          }}
                        >
                          <th style={{ padding: "8px 10px 8px 14px", textAlign: "center", width: 42 }}>
                            Lp
                          </th>
                          <th style={{ padding: "8px 10px", textAlign: "left" }}>Wymiary</th>
                          <th style={{ padding: "8px 10px", textAlign: "right" }}>Ilość</th>
                          <th style={{ padding: "8px 10px", textAlign: "right" }}>Poj. m²</th>
                          <th style={{ padding: "8px 10px", textAlign: "right" }}>Razem m²</th>
                          <th style={{ padding: "8px 10px", textAlign: "right" }}>Masa kg</th>
                          <th style={{ padding: "8px 10px", textAlign: "right" }}>Cena/m²</th>
                          <th style={{ padding: "8px 10px", textAlign: "right" }}>Za szt.</th>
                          <th style={{ padding: "8px 10px", textAlign: "right" }}>Razem</th>
                          <th style={{ padding: "8px 10px", textAlign: "left" }}>
                            Położenie szkła
                          </th>
                          <th style={{ padding: "8px 14px 8px 10px", textAlign: "right" }}>
                            Status
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {order.items.map((item) => (
                          <tr
                            key={`${order.id}-${item.lp}`}
                            style={{
                              borderBottom: "1px solid rgba(255, 255, 255, 0.035)",
                              color: item.pickedUp ? "#8b949e" : "#c9d1d9",
                            }}
                          >
                            <td
                              style={{
                                padding: "8px 10px 8px 14px",
                                textAlign: "center",
                                fontFamily: "var(--mono)",
                                color: "#484f58",
                              }}
                            >
                              {item.lp}
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                fontFamily: "var(--mono)",
                                color: item.pickedUp ? "#8b949e" : "#e6edf3",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {item.widthMm} × {item.heightMm}
                              <span style={{ color: "#484f58", marginLeft: 4 }}>mm</span>
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                color: item.pickedUp ? "#8b949e" : "#e6edf3",
                              }}
                            >
                              {item.quantity}
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                color: "#6e7681",
                              }}
                            >
                              {formatNum(item.areaUnitM2)}
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                color: item.pickedUp ? "#8b949e" : "#c9d1d9",
                              }}
                            >
                              {formatNum(item.areaTotalM2)}
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                color: "#8b949e",
                              }}
                            >
                              {formatNum(item.weightTotalKg)}
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                color: "#6e7681",
                              }}
                            >
                              {formatNum(item.pricePerM2)}
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                color: "#8b949e",
                              }}
                            >
                              {formatNum(item.pricePerUnit)}
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                textAlign: "right",
                                fontFamily: "var(--mono)",
                                color: item.pickedUp ? "#8b949e" : "#e6edf3",
                                fontWeight: 500,
                              }}
                            >
                              {formatPLN(item.priceTotal)}
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                fontFamily: "var(--mono)",
                                fontSize: 11.5,
                                color: "#8b949e",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {item.glassPosition}
                            </td>
                            <td
                              style={{
                                padding: "6px 14px 6px 10px",
                                textAlign: "right",
                                whiteSpace: "nowrap",
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => toggleItemPickedUp(order.id, item.lp)}
                                title={
                                  item.pickedUp
                                    ? "Cofnij odbiór pozycji"
                                    : "Oznacz pozycję jako odebraną"
                                }
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  padding: "2px 8px",
                                  borderRadius: 5,
                                  border: "none",
                                  background: item.pickedUp
                                    ? "rgba(16, 185, 129, 0.12)"
                                    : "rgba(255, 255, 255, 0.03)",
                                  color: item.pickedUp ? "#6ee7b7" : "#6e7681",
                                  fontSize: 11,
                                  fontWeight: 500,
                                  cursor: "pointer",
                                }}
                              >
                                <Check size={11} style={{ opacity: item.pickedUp ? 1 : 0.4 }} />
                                Odebrano
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr
                          style={{
                            borderTop: "1px solid rgba(255, 255, 255, 0.06)",
                            fontFamily: "var(--mono)",
                            fontSize: 11.5,
                            color: "#8b949e",
                          }}
                        >
                          <td
                            colSpan={2}
                            style={{
                              padding: "8px 10px 8px 14px",
                              fontFamily: "inherit",
                              color: "#6e7681",
                            }}
                          >
                            Razem · {order.totals.positionsCount} poz.
                          </td>
                          <td
                            style={{
                              padding: "8px 10px",
                              textAlign: "right",
                              color: "#e6edf3",
                              fontWeight: 600,
                            }}
                          >
                            {order.totals.quantity}
                          </td>
                          <td style={{ padding: "8px 10px", textAlign: "right", color: "#484f58" }}>
                            —
                          </td>
                          <td
                            style={{
                              padding: "8px 10px",
                              textAlign: "right",
                              color: "#e6edf3",
                              fontWeight: 600,
                            }}
                          >
                            {formatNum(order.totals.areaTotalM2)}
                          </td>
                          <td
                            style={{
                              padding: "8px 10px",
                              textAlign: "right",
                              color: "#c9d1d9",
                              fontWeight: 600,
                            }}
                          >
                            {formatNum(order.totals.weightTotalKg)}
                          </td>
                          <td style={{ padding: "8px 10px", textAlign: "right", color: "#484f58" }}>
                            —
                          </td>
                          <td style={{ padding: "8px 10px", textAlign: "right", color: "#484f58" }}>
                            —
                          </td>
                          <td
                            style={{
                              padding: "8px 10px",
                              textAlign: "right",
                              color: "#f0f6fc",
                              fontWeight: 600,
                            }}
                          >
                            {formatPLN(order.totals.priceTotal)}
                          </td>
                          <td style={{ padding: "8px 10px" }} />
                          <td
                            style={{
                              padding: "8px 14px 8px 10px",
                              textAlign: "right",
                              color: order.pickedUp ? "#6ee7b7" : "#6e7681",
                              fontWeight: order.pickedUp ? 600 : 500,
                            }}
                          >
                            {pickedItemsCount}/{totalItemsCount}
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
      )}
    </div>
  );
}
