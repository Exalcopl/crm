"use client";

import React, { useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { ArrowUpRight, Pencil } from "lucide-react";

function formatPLN(value: number): string {
  return `${value.toLocaleString("pl-PL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} zł`;
}

export function OrderFinanceCard({
  order,
  onOpenOrdersTab,
}: {
  order: Doc<"orders">;
  onOpenOrdersTab: () => void;
}) {
  const updateValueNetto = useMutation(api.orders.updateValueNetto);
  const [isEditingValue, setIsEditingValue] = useState(false);
  const [tempValue, setTempValue] = useState("");
  const ignoreBlurRef = useRef(false);

  const vatRate = order.vatRate ?? 23;
  const valueNetto = order.valueNetto ?? 0;
  const valueBrutto =
    order.valueBrutto ?? Math.round(valueNetto * (1 + vatRate / 100) * 100) / 100;

  const materialOrders = useQuery(api.orderMaterialOrders.listByOrder, { orderId: order._id });

  const { totalCosts, costRows } = useMemo(() => {
    const list = materialOrders ?? [];
    const rows = list
      .map((o) => ({
        id: o._id,
        supplier: o.supplierName,
        material: o.materialName,
        amount: o.totals.priceTotal,
      }))
      .sort((a, b) => b.amount - a.amount);

    const sum = Math.round(rows.reduce((acc, r) => acc + r.amount, 0) * 100) / 100;
    return { totalCosts: sum, costRows: rows };
  }, [materialOrders]);

  const marginAmount = Math.round((valueNetto - totalCosts) * 100) / 100;
  const costRatioPct = valueNetto > 0 ? Math.min(100, Math.round((totalCosts / valueNetto) * 1000) / 10) : 0;
  const marginPct = valueNetto > 0 ? Math.round((marginAmount / valueNetto) * 1000) / 10 : 0;
  const isOverBudget = valueNetto > 0 && marginAmount < 0;

  async function handleSaveValue() {
    if (tempValue.trim() === "") {
      setIsEditingValue(false);
      return;
    }
    const cleanVal = tempValue.replace(/\s/g, "").replace(",", ".");
    const parsed = Number(cleanVal);
    if (isNaN(parsed) || parsed < 0) {
      toast.error("Podaj poprawną wartość nieujemną");
      return;
    }
    if (parsed === order.valueNetto) {
      setIsEditingValue(false);
      return;
    }
    setIsEditingValue(false);
    try {
      await updateValueNetto({ id: order._id, valueNetto: parsed });
      toast.success("Zaktualizowano wartość zlecenia");
    } catch {
      toast.error("Błąd zapisu wartości");
    }
  }

  return (
    <section
      style={{
        background: "var(--bg-surface)",
        border: "1px solid var(--overlay-border)",
        borderRadius: 10,
        overflow: "hidden",
      }}
    >
      {/* Highlighted Hero: Wartość zlecenia */}
      <div
        style={{
          padding: "16px 16px 14px",
          background:
            "linear-gradient(180deg, rgba(56, 189, 248, 0.08) 0%, rgba(17, 22, 29, 0) 100%)",
          borderTop: "2px solid rgba(56, 189, 248, 0.6)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            marginBottom: 8,
          }}
        >
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.06em",
              color: "var(--tone-info)",
            }}
          >
            Wartość zlecenia (netto)
          </span>
          {!isEditingValue && (
            <button
              type="button"
              title="Edytuj wartość netto"
              onClick={() => {
                ignoreBlurRef.current = false;
                setTempValue(String(valueNetto));
                setIsEditingValue(true);
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                padding: "2px 6px",
                borderRadius: 5,
                border: "none",
                background: "transparent",
                color: "var(--text-dim)",
                fontSize: 11,
                cursor: "pointer",
              }}
            >
              <Pencil size={11} />
              Edytuj
            </button>
          )}
        </div>

        {isEditingValue ? (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input
              type="text"
              value={tempValue}
              onChange={(e) => setTempValue(e.target.value)}
              onBlur={() => {
                if (ignoreBlurRef.current) return;
                void handleSaveValue();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleSaveValue();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  ignoreBlurRef.current = true;
                  setIsEditingValue(false);
                }
              }}
              placeholder="Kwota netto..."
              className="fluent-input"
              style={{
                padding: "5px 8px",
                fontSize: 18,
                fontWeight: 700,
                fontFamily: "var(--mono)",
                width: "100%",
                textAlign: "right",
              }}
              autoFocus
            />
            <span style={{ fontSize: 13, color: "var(--text-muted)", fontWeight: 600 }}>zł</span>
          </div>
        ) : (
          <div
            onClick={() => {
              ignoreBlurRef.current = false;
              setTempValue(String(valueNetto));
              setIsEditingValue(true);
            }}
            title="Kliknij, aby edytować wartość netto"
            style={{
              fontFamily: "var(--mono)",
              fontSize: 24,
              fontWeight: 700,
              color: "var(--text-primary)",
              letterSpacing: "-0.02em",
              lineHeight: 1.15,
              cursor: "pointer",
            }}
          >
            {formatPLN(valueNetto)}
          </div>
        )}

        <div
          style={{
            marginTop: 6,
            fontSize: 11.5,
            color: "var(--text-dim)",
            fontFamily: "var(--mono)",
          }}
        >
          Brutto: {formatPLN(valueBrutto)} · VAT {vatRate}%
        </div>
      </div>

      {/* Section Underneath: Koszty z zamówień */}
      <div
        style={{
          borderTop: "1px solid var(--overlay-border)",
          padding: "13px 16px",
          display: "flex",
          flexDirection: "column",
          gap: 10,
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
              color: "var(--text-muted)",
            }}
          >
            Koszty z zamówień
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
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            Zamówienia
            <ArrowUpRight size={12} />
          </button>
        </div>

        {costRows.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
            Brak wczytanych zamówień.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {costRows.map((row) => (
              <div
                key={row.id}
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  gap: 10,
                  fontSize: 12,
                }}
              >
                <div
                  style={{
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    color: "var(--text-secondary)",
                  }}
                  title={`${row.supplier} · ${row.material}`}
                >
                  <span>{row.supplier}</span>
                  <span style={{ color: "var(--text-dim)", marginLeft: 5, fontSize: 11 }}>
                    · {row.material}
                  </span>
                </div>
                <span
                  style={{
                    fontFamily: "var(--mono)",
                    color: "var(--text-muted)",
                    flexShrink: 0,
                  }}
                >
                  {formatPLN(row.amount)}
                </span>
              </div>
            ))}
          </div>
        )}

        <div
          style={{
            borderTop: "1px solid var(--overlay-border)",
            paddingTop: 8,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 12.5,
          }}
        >
          <span style={{ color: "var(--text-muted)", fontWeight: 500 }}>Suma kosztów</span>
          <span
            style={{
              fontFamily: "var(--mono)",
              fontWeight: 600,
              color: "#f59e0b",
            }}
          >
            {formatPLN(totalCosts)}
          </span>
        </div>
      </div>

      {/* Footer: Marża / Udział kosztów */}
      {valueNetto > 0 && (
        <div
          style={{
            borderTop: "1px solid var(--overlay-border)",
            padding: "11px 16px 13px",
            background: "rgba(255, 255, 255, 0.015)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div
            style={{
              height: 4,
              borderRadius: 999,
              background: "var(--overlay-hover)",
              overflow: "hidden",
            }}
            title={`Koszty: ${costRatioPct.toLocaleString("pl-PL")}% · Marża: ${marginPct.toLocaleString("pl-PL")}%`}
          >
            <div
              style={{
                width: `${costRatioPct}%`,
                height: "100%",
                borderRadius: 999,
                background: isOverBudget ? "#f87171" : "#f59e0b",
                transition: "width 0.2s ease",
              }}
            />
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: 8,
            }}
            title="Wartość netto minus suma kosztów z zamówień"
          >
            <span style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 500 }}>
              Marża{" "}
              <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "#6e7681" }}>
                ({marginPct.toLocaleString("pl-PL")}%)
              </span>
            </span>
            <span
              style={{
                fontFamily: "var(--mono)",
                fontSize: 14,
                fontWeight: 700,
                color: isOverBudget ? "var(--tone-danger)" : "var(--tone-success)",
              }}
            >
              {formatPLN(marginAmount)}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
