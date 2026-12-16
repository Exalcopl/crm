"use client";

import React, { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ArrowUpRight, Package } from "lucide-react";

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
        totalPieces: 0,
        pickedPieces: 0,
        remainingPieces: 0,
        progressPct: 0,
      };
    }

    let totalPieces = 0;
    let pickedPieces = 0;

    for (const mo of list) {
      if (mo.items.length > 0) {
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
          totalPieces += qty;
          pickedPieces += picked;
        }
      } else {
        totalPieces += 1;
        pickedPieces += mo.pickedUp ? 1 : 0;
      }
    }

    const remainingPieces = Math.max(0, totalPieces - pickedPieces);
    const progressPct =
      totalPieces > 0 ? Math.min(100, Math.round((pickedPieces / totalPieces) * 100)) : 0;

    return {
      isEmpty: false,
      totalPieces,
      pickedPieces,
      remainingPieces,
      progressPct,
    };
  }, [materialOrders]);

  if (materialOrders === undefined) {
    return null;
  }

  if (stats.isEmpty) {
    return (
      <section
        style={{
          background: "var(--bg-surface)",
          border: "1px solid var(--overlay-border)",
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
          <Package size={14} style={{ color: "var(--text-dim)" }} />
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.05em",
              color: "var(--text-muted)",
            }}
          >
            Zamówienia i odbiór materiałów
          </span>
          <span style={{ fontSize: 12, color: "var(--text-dim)" }}>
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
            color: "var(--tone-info)",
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

  const allDone = stats.remainingPieces === 0;

  return (
    <section
      style={{
        background: "var(--bg-surface)",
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
      {/* Top Row: Title + Percent + Link */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <Package size={14} style={{ color: allDone ? "var(--tone-success)" : "var(--tone-info)" }} />
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.05em",
              color: "var(--text-secondary)",
            }}
          >
            Zamówienia i odbiór materiałów
          </span>
        </div>

        <div style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
          <span
            style={{
              fontFamily: "var(--mono)",
              fontSize: 13,
              fontWeight: 700,
              color: allDone ? "#34d399" : stats.progressPct > 0 ? "var(--tone-info)" : "var(--text-muted)",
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
              color: "var(--tone-info)",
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
          background: "var(--overlay-hover)",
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
    </section>
  );
}
