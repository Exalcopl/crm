"use client";

import React, { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ArrowUpRight, Check, Clock, Package } from "lucide-react";

export function OrderMaterialsProgressBar({
  orderId,
  onOpenOrdersTab,
}: {
  orderId: Id<"orders">;
  onOpenOrdersTab: () => void;
}) {
  const materialOrders = useQuery(api.orderMaterialOrders.listByOrder, { orderId });

  const stats = useMemo(() => {
    const list = materialOrders ?? [];
    if (list.length === 0) {
      return {
        isEmpty: true,
        totalOrders: 0,
        pickedOrders: 0,
        pendingOrders: 0,
        totalPieces: 0,
        pickedPieces: 0,
        remainingPieces: 0,
        progressPct: 0,
        entries: [],
      };
    }

    let totalPieces = 0;
    let pickedPieces = 0;
    let pickedOrders = 0;

    const entries = list.map((mo) => {
      const hasItems = mo.items.length > 0;
      let orderTotalQty = 0;
      let orderPickedQty = 0;

      if (hasItems) {
        for (const it of mo.items) {
          const qty = it.quantity > 0 ? it.quantity : 1;
          const picked = Math.min(
            qty,
            it.pickedUpQuantity !== undefined
              ? it.pickedUpQuantity
              : it.pickedUp
                ? qty
                : 0,
          );
          orderTotalQty += qty;
          orderPickedQty += picked;
        }
      } else {
        orderTotalQty = 1;
        orderPickedQty = mo.pickedUp ? 1 : 0;
      }

      const isDone = mo.pickedUp || (orderTotalQty > 0 && orderPickedQty >= orderTotalQty);
      const isPartial = !isDone && orderPickedQty > 0;

      if (isDone) pickedOrders++;
      totalPieces += orderTotalQty;
      pickedPieces += orderPickedQty;

      return {
        id: mo._id,
        materialName: mo.materialName,
        supplierName: mo.supplierName,
        hasItems,
        totalQty: orderTotalQty,
        pickedQty: orderPickedQty,
        remainingQty: Math.max(0, orderTotalQty - orderPickedQty),
        isDone,
        isPartial,
      };
    });

    // Nieodebrane i częściowe zawsze na początku, odebrane na końcu
    entries.sort((a, b) => {
      const rank = (x: typeof a) => (x.isDone ? 2 : x.isPartial ? 1 : 0);
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return a.materialName.localeCompare(b.materialName, "pl");
    });

    const remainingPieces = Math.max(0, totalPieces - pickedPieces);
    const progressPct =
      totalPieces > 0 ? Math.min(100, Math.round((pickedPieces / totalPieces) * 100)) : 0;

    return {
      isEmpty: false,
      totalOrders: list.length,
      pickedOrders,
      pendingOrders: list.length - pickedOrders,
      totalPieces,
      pickedPieces,
      remainingPieces,
      progressPct,
      entries,
    };
  }, [materialOrders]);

  if (materialOrders === undefined) {
    return null;
  }

  if (stats.isEmpty) {
    return (
      <section
        style={{
          background: "#11161d",
          border: "1px solid rgba(255, 255, 255, 0.08)",
          borderRadius: 10,
          padding: "10px 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Package size={14} style={{ color: "#6e7681" }} />
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.05em",
              color: "#8b949e",
            }}
          >
            Zamówienia i odbiór materiałów
          </span>
          <span style={{ fontSize: 12, color: "#6e7681" }}>
            · Brak dodanych zamówień w tym zleceniu
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenOrdersTab}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            padding: "4px 10px",
            borderRadius: 6,
            border: "1px solid rgba(56, 189, 248, 0.25)",
            background: "rgba(56, 189, 248, 0.08)",
            color: "#7dd3fc",
            fontSize: 11.5,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Dodaj zamówienie
          <ArrowUpRight size={12} />
        </button>
      </section>
    );
  }

  const allDone = stats.remainingPieces === 0 && stats.pendingOrders === 0;

  return (
    <section
      style={{
        background: "#11161d",
        border: `1px solid ${
          allDone ? "rgba(52, 211, 153, 0.22)" : "rgba(255, 255, 255, 0.08)"
        }`,
        borderRadius: 10,
        padding: "12px 16px",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      {/* Top Row: Title + Counters + Percent + Link */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <Package size={14} style={{ color: allDone ? "#34d399" : "#7dd3fc" }} />
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.05em",
                color: "#c9d1d9",
              }}
            >
              Zamówienia i odbiór materiałów
            </span>
          </div>

          <span
            style={{
              fontSize: 11,
              fontFamily: "var(--mono)",
              color: "#8b949e",
              background: "rgba(255, 255, 255, 0.05)",
              borderRadius: 999,
              padding: "2px 8px",
            }}
          >
            Odebrano {stats.pickedPieces}/{stats.totalPieces} szt. · {stats.pickedOrders}/
            {stats.totalOrders} zam.
          </span>

          {allDone ? (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: 11,
                fontWeight: 600,
                color: "#34d399",
                background: "rgba(52, 211, 153, 0.12)",
                border: "1px solid rgba(52, 211, 153, 0.25)",
                borderRadius: 999,
                padding: "2px 8px",
              }}
            >
              <Check size={11} strokeWidth={2.5} />
              Wszystko odebrane
            </span>
          ) : (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: 11,
                fontWeight: 600,
                color: "#f59e0b",
                background: "rgba(245, 158, 11, 0.12)",
                border: "1px solid rgba(245, 158, 11, 0.28)",
                borderRadius: 999,
                padding: "2px 8px",
              }}
            >
              <Clock size={11} />
              Do odbioru: {stats.remainingPieces} szt. ({stats.pendingOrders}{" "}
              {stats.pendingOrders === 1 ? "zamówienie" : "zam."})
            </span>
          )}
        </div>

        <div style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
          <span
            style={{
              fontFamily: "var(--mono)",
              fontSize: 13,
              fontWeight: 700,
              color: allDone ? "#34d399" : stats.progressPct > 0 ? "#7dd3fc" : "#8b949e",
            }}
          >
            {stats.progressPct}%
          </span>
          <button
            type="button"
            onClick={onOpenOrdersTab}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 3,
              padding: 0,
              border: "none",
              background: "transparent",
              color: "#7dd3fc",
              fontSize: 11.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Zamówienia
            <ArrowUpRight size={12} />
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div
        style={{
          height: 6,
          borderRadius: 999,
          background: "rgba(255, 255, 255, 0.07)",
          overflow: "hidden",
        }}
        title={`Odebrano ${stats.pickedPieces} z ${stats.totalPieces} szt. (${stats.progressPct}%)`}
      >
        <div
          style={{
            width: `${stats.progressPct}%`,
            height: "100%",
            borderRadius: 999,
            background: allDone
              ? "#34d399"
              : "linear-gradient(90deg, #38bdf8 0%, #34d399 100%)",
            transition: "width 0.25s ease",
          }}
        />
      </div>

      {/* Per-order compact status chips */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 6,
        }}
      >
        {stats.entries.map((entry) => {
          const borderColor = entry.isDone
            ? "rgba(52, 211, 153, 0.25)"
            : entry.isPartial
              ? "rgba(245, 158, 11, 0.35)"
              : "rgba(125, 211, 252, 0.22)";
          const bgColor = entry.isDone
            ? "rgba(52, 211, 153, 0.07)"
            : entry.isPartial
              ? "rgba(245, 158, 11, 0.08)"
              : "rgba(255, 255, 255, 0.025)";
          const dotColor = entry.isDone
            ? "#34d399"
            : entry.isPartial
              ? "#f59e0b"
              : "#38bdf8";

          return (
            <button
              key={entry.id}
              type="button"
              onClick={onOpenOrdersTab}
              title={`${entry.materialName} · ${entry.supplierName} — ${
                entry.isDone
                  ? "Odebrano w pełni"
                  : entry.isPartial
                    ? `Częściowo odebrane (${entry.pickedQty}/${entry.totalQty} szt., brakuje ${entry.remainingQty})`
                    : `Zamówione, oczekuje na odbiór (${entry.totalQty} szt.)`
              }`}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "4px 9px",
                borderRadius: 6,
                border: `1px solid ${borderColor}`,
                background: bgColor,
                color: entry.isDone ? "#8b949e" : "#e6edf3",
                fontSize: 11.5,
                cursor: "pointer",
                maxWidth: 320,
              }}
            >
              {entry.isDone ? (
                <Check size={11} style={{ color: "#34d399", flexShrink: 0 }} />
              ) : (
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: "50%",
                    background: dotColor,
                    flexShrink: 0,
                  }}
                />
              )}
              <span
                style={{
                  fontWeight: entry.isDone ? 500 : 600,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {entry.materialName}
              </span>
              <span
                style={{
                  color: "#6e7681",
                  fontSize: 10.5,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                · {entry.supplierName}
              </span>
              <span
                style={{
                  fontFamily: "var(--mono)",
                  fontSize: 10.5,
                  fontWeight: 600,
                  color: entry.isDone
                    ? "#34d399"
                    : entry.isPartial
                      ? "#f59e0b"
                      : "#7dd3fc",
                  flexShrink: 0,
                }}
              >
                {entry.hasItems
                  ? `${entry.pickedQty}/${entry.totalQty}`
                  : entry.isDone
                    ? "OK"
                    : "oczekuje"}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
