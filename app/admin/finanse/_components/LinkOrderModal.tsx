"use client";

import React, { useMemo, useState } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { Link2, Search, X } from "lucide-react";

export interface OrderOptionItem {
  _id: Id<"orders">;
  orderNumber: string;
  clientName: string;
}

export function LinkOrderModal({
  invoiceNumber,
  currentOrderId,
  orders,
  onSelect,
  onClose,
}: {
  invoiceNumber: string;
  currentOrderId?: Id<"orders"> | null;
  orders: OrderOptionItem[];
  onSelect: (orderId: Id<"orders"> | null) => Promise<void>;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders.slice(0, 40);
    return orders
      .filter(
        (o) =>
          o.orderNumber.toLowerCase().includes(q) ||
          o.clientName.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [orders, search]);

  async function handlePick(orderId: Id<"orders"> | null) {
    if (saving) return;
    setSaving(true);
    try {
      await onSelect(orderId);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.65)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9998,
        padding: 16,
      }}
      onClick={() => !saving && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 480,
          maxHeight: "82vh",
          display: "flex",
          flexDirection: "column",
          background: "var(--bg-surface)",
          border: "1px solid var(--border-default)",
          borderRadius: 10,
          padding: 16,
          gap: 12,
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.5)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 700, color: "var(--text-primary)" }}>
              Powiąż fakturę {invoiceNumber} ze zleceniem
            </h3>
            <div style={{ fontSize: 11.5, color: "var(--text-dim)", marginTop: 2 }}>
              Wybierz zlecenie CRM z listy poniżej
            </div>
          </div>
          <button
            type="button"
            onClick={() => !saving && onClose()}
            style={{ background: "transparent", border: "none", color: "var(--text-muted)", cursor: "pointer", padding: 4 }}
          >
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 10px",
            borderRadius: 6,
            background: "var(--bg-input)",
            border: "1px solid var(--border-default)",
          }}
        >
          <Search size={14} style={{ color: "var(--text-muted)" }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Szukaj po numerze zlecenia lub kliencie..."
            autoFocus
            style={{
              width: "100%",
              border: "none",
              outline: "none",
              background: "transparent",
              color: "var(--text-primary)",
              fontSize: 12.5,
            }}
          />
        </div>

        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 5, maxHeight: 340 }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 20, textAlign: "center", fontSize: 12, color: "var(--text-dim)" }}>
              Brak zleceń pasujących do wyszukiwania.
            </div>
          ) : (
            filtered.map((o) => {
              const active = currentOrderId === o._id;
              return (
                <button
                  key={o._id}
                  type="button"
                  disabled={saving}
                  onClick={() => void handlePick(o._id)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "8px 10px",
                    borderRadius: 7,
                    border: active ? "1px solid var(--accent-primary)" : "1px solid var(--border-subtle)",
                    background: active ? "var(--accent-primary)" : "var(--bg-nested)",
                    color: active ? "var(--text-on-primary)" : "var(--text-primary)",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, fontFamily: "var(--mono)" }}>
                      {o.orderNumber}
                    </div>
                    <div style={{ fontSize: 11, opacity: 0.78, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {o.clientName}
                    </div>
                  </div>
                  <Link2 size={13} style={{ flexShrink: 0, opacity: 0.7 }} />
                </button>
              );
            })
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, paddingTop: 8, borderTop: "1px solid var(--border-subtle)" }}>
          {currentOrderId ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handlePick(null)}
              style={{
                padding: "6px 12px",
                borderRadius: 6,
                border: "1px solid var(--border-default)",
                background: "transparent",
                color: "var(--text-accent)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Odepnij zlecenie
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            style={{
              padding: "6px 14px",
              borderRadius: 6,
              border: "1px solid var(--border-default)",
              background: "transparent",
              color: "var(--text-muted)",
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Anuluj
          </button>
        </div>
      </div>
    </div>
  );
}
