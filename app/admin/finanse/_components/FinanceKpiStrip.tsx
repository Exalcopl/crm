"use client";

import React from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Scale,
  ShieldCheck,
} from "lucide-react";

export interface FinanceKpiSummary {
  totalInvoices: number;
  salesBrutto: number;
  salesNetto: number;
  salesCount: number;
  expenseBrutto: number;
  expenseNetto: number;
  expenseCount: number;
  purchaseBrutto: number;
  costBrutto: number;
  balanceBrutto: number;
  overdueCount: number;
  overdueBrutto: number;
  ksefSyncedCount: number;
  ksefMissingCount: number;
  ksefErrorCount: number;
  ksefProcessingCount: number;
}

function formatMoney(value: number): string {
  return `${value.toLocaleString("pl-PL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} zł`;
}

export function FinanceKpiStrip({
  summary,
  activeCategory,
  activeStatus,
  activeKsef,
  onFilterSales,
  onFilterExpenses,
  onFilterOverdue,
  onFilterKsef,
}: {
  summary: FinanceKpiSummary | undefined;
  activeCategory: string;
  activeStatus: string;
  activeKsef: string;
  onFilterSales: () => void;
  onFilterExpenses: () => void;
  onFilterOverdue: () => void;
  onFilterKsef: () => void;
}) {
  const s = summary;
  const ksefTotal = s ? s.totalInvoices : 0;
  const ksefPct =
    s && ksefTotal > 0 ? Math.round((s.ksefSyncedCount / ksefTotal) * 100) : 0;

  const cardBase: React.CSSProperties = {
    textAlign: "left",
    background: "var(--bg-surface)",
    border: "1px solid var(--border-default)",
    borderRadius: 9,
    padding: "10px 12px",
    display: "flex",
    flexDirection: "column",
    gap: 4,
    cursor: "pointer",
    minWidth: 0,
    transition: "border-color 0.15s ease, background 0.15s ease",
  };

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
        gap: 8,
      }}
    >
      {/* 1. Sprzedaż */}
      <button
        type="button"
        onClick={onFilterSales}
        style={{
          ...cardBase,
          borderColor:
            activeCategory === "sales"
              ? "var(--tone-success)"
              : "var(--border-default)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 11,
            fontWeight: 600,
            color: "var(--text-muted)",
            textTransform: "uppercase",
            letterSpacing: "0.03em",
          }}
        >
          <span>Sprzedaż</span>
          <ArrowUpRight size={14} style={{ color: "var(--tone-success)" }} />
        </div>
        <div
          style={{
            fontFamily: "var(--mono)",
            fontSize: 17,
            fontWeight: 700,
            color: "var(--text-primary)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {s ? formatMoney(s.salesBrutto) : "—"}
        </div>
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
          {s
            ? `Netto: ${formatMoney(s.salesNetto)} · ${s.salesCount} dok.`
            : "Ładowanie…"}
        </div>
      </button>

      {/* 2. Zakupy i koszty */}
      <button
        type="button"
        onClick={onFilterExpenses}
        style={{
          ...cardBase,
          borderColor:
            activeCategory === "purchase" || activeCategory === "cost"
              ? "rgba(217, 119, 6, 0.75)"
              : "var(--border-default)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 11,
            fontWeight: 600,
            color: "var(--text-muted)",
            textTransform: "uppercase",
            letterSpacing: "0.03em",
          }}
        >
          <span>Zakupy i koszty</span>
          <ArrowDownRight size={14} style={{ color: "#b45309" }} />
        </div>
        <div
          style={{
            fontFamily: "var(--mono)",
            fontSize: 17,
            fontWeight: 700,
            color: "var(--text-primary)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {s ? formatMoney(s.expenseBrutto) : "—"}
        </div>
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
          {s
            ? `Netto: ${formatMoney(s.expenseNetto)} · ${s.expenseCount} dok.`
            : "Ładowanie…"}
        </div>
      </button>

      {/* 3. Bilans */}
      <div
        style={{
          ...cardBase,
          cursor: "default",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 11,
            fontWeight: 600,
            color: "var(--text-muted)",
            textTransform: "uppercase",
            letterSpacing: "0.03em",
          }}
        >
          <span>Bilans brutto (PLN)</span>
          <Scale size={14} style={{ color: "var(--text-secondary)" }} />
        </div>
        <div
          style={{
            fontFamily: "var(--mono)",
            fontSize: 17,
            fontWeight: 700,
            color: !s
              ? "var(--text-primary)"
              : s.balanceBrutto >= 0
                ? "var(--tone-success)"
                : "var(--text-accent)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {s
            ? `${s.balanceBrutto >= 0 ? "+" : ""}${formatMoney(s.balanceBrutto)}`
            : "—"}
        </div>
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
          Sprzedaż minus wydatki
        </div>
      </div>

      {/* 4. Po terminie */}
      <button
        type="button"
        onClick={onFilterOverdue}
        style={{
          ...cardBase,
          borderColor:
            activeStatus === "overdue"
              ? "var(--text-accent)"
              : "var(--border-default)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 11,
            fontWeight: 600,
            color: "var(--text-muted)",
            textTransform: "uppercase",
            letterSpacing: "0.03em",
          }}
        >
          <span>Po terminie</span>
          <AlertTriangle
            size={14}
            style={{
              color:
                s && s.overdueCount > 0
                  ? "var(--text-accent)"
                  : "var(--text-dim)",
            }}
          />
        </div>
        <div
          style={{
            fontFamily: "var(--mono)",
            fontSize: 17,
            fontWeight: 700,
            color:
              s && s.overdueCount > 0
                ? "var(--text-accent)"
                : "var(--text-primary)",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {s ? formatMoney(s.overdueBrutto) : "—"}
        </div>
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
          {s ? `${s.overdueCount} nieopłaconych po terminie` : "Ładowanie…"}
        </div>
      </button>

      {/* 5. Status KSeF */}
      <button
        type="button"
        onClick={onFilterKsef}
        style={{
          ...cardBase,
          borderColor:
            activeKsef === "in_ksef"
              ? "rgba(37, 99, 235, 0.75)"
              : "var(--border-default)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 11,
            fontWeight: 600,
            color: "var(--text-muted)",
            textTransform: "uppercase",
            letterSpacing: "0.03em",
          }}
        >
          <span>Status KSeF</span>
          <ShieldCheck size={14} style={{ color: "#1d4ed8" }} />
        </div>
        <div
          style={{
            fontFamily: "var(--mono)",
            fontSize: 17,
            fontWeight: 700,
            color: "var(--text-primary)",
            whiteSpace: "nowrap",
          }}
        >
          {s ? `${s.ksefSyncedCount} / ${ksefTotal} (${ksefPct}%)` : "—"}
        </div>
        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
          {s
            ? s.ksefErrorCount > 0
              ? `Błędy: ${s.ksefErrorCount} · Poza: ${s.ksefMissingCount}`
              : s.ksefProcessingCount > 0
                ? `Przetw.: ${s.ksefProcessingCount} · Poza: ${s.ksefMissingCount}`
                : `Poza KSeF: ${s.ksefMissingCount}`
            : "Ładowanie…"}
        </div>
      </button>
    </div>
  );
}
