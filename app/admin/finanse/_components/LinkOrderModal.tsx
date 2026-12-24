"use client";

import React, { useMemo, useState } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { ArrowLeft, Check, Link2, Loader2, Plus, Search, Tag, X } from "lucide-react";
import { toast } from "sonner";

export interface OrderOptionItem {
  _id: Id<"orders">;
  orderNumber: string;
  clientName: string;
  customLabel?: string | null;
}

export interface InvoiceCategoryOption {
  _id: Id<"financeInvoiceCategories">;
  name: string;
  color?: string;
}

export function LinkOrderModal({
  invoiceNumber,
  currentOrderId,
  currentCategoryId,
  orders,
  categories,
  onCreateCategory,
  onSave,
  onClose,
}: {
  invoiceNumber: string;
  currentOrderId?: Id<"orders"> | null;
  currentCategoryId?: Id<"financeInvoiceCategories"> | null;
  orders: OrderOptionItem[];
  categories: InvoiceCategoryOption[];
  onCreateCategory: (name: string) => Promise<InvoiceCategoryOption | null>;
  onSave: (payload: {
    orderId: Id<"orders"> | null;
    customCategoryId: Id<"financeInvoiceCategories"> | null;
  }) => Promise<void>;
  onClose: () => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedOrderId, setSelectedOrderId] = useState<Id<"orders"> | null>(
    currentOrderId ?? null
  );
  const [selectedCategoryId, setSelectedCategoryId] =
    useState<Id<"financeInvoiceCategories"> | null>(currentCategoryId ?? null);
  const [search, setSearch] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [addingCategory, setAddingCategory] = useState(false);
  const [saving, setSaving] = useState(false);

  const selectedOrder = useMemo(
    () => (selectedOrderId ? orders.find((o) => o._id === selectedOrderId) ?? null : null),
    [orders, selectedOrderId]
  );

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders.slice(0, 40);
    return orders
      .filter(
        (o) =>
          o.orderNumber.toLowerCase().includes(q) ||
          o.clientName.toLowerCase().includes(q) ||
          (o.customLabel ?? "").toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [orders, search]);

  function handlePickOrder(orderId: Id<"orders"> | null) {
    setSelectedOrderId(orderId);
    setStep(2);
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    const clean = newCategoryName.trim();
    if (!clean || addingCategory) return;
    setAddingCategory(true);
    try {
      const created = await onCreateCategory(clean);
      if (created) {
        setSelectedCategoryId(created._id);
        setNewCategoryName("");
        toast.success(`Dodano kategorię „${created.name}”`);
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Nie udało się dodać kategorii."
      );
    } finally {
      setAddingCategory(false);
    }
  }

  async function handleFinalSave() {
    if (saving) return;
    setSaving(true);
    try {
      await onSave({
        orderId: selectedOrderId,
        customCategoryId: selectedCategoryId,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  async function handleUnlinkAll() {
    if (saving) return;
    setSaving(true);
    try {
      await onSave({
        orderId: null,
        customCategoryId: selectedCategoryId,
      });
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
        background: "rgba(0, 0, 0, 0.55)",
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
          maxWidth: 500,
          maxHeight: "84vh",
          display: "flex",
          flexDirection: "column",
          background: "var(--bg-surface)",
          border: "1px solid var(--border-default)",
          borderRadius: 12,
          padding: 18,
          gap: 14,
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)",
        }}
      >
        {/* Nagłówek + wskaźnik kroków */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>
              Przypisz fakturę {invoiceNumber}
            </h3>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
              <button
                type="button"
                onClick={() => !saving && setStep(1)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "3px 9px",
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 700,
                  border: step === 1 ? "1px solid var(--accent-primary)" : "1px solid var(--border-default)",
                  background: step === 1 ? "var(--accent-primary)" : "var(--bg-nested)",
                  color: step === 1 ? "var(--text-on-primary)" : "var(--text-secondary)",
                  cursor: "pointer",
                }}
              >
                <span>1</span>
                <span>Zlecenie</span>
                {step === 2 && <Check size={12} />}
              </button>
              <span style={{ color: "var(--text-dim)", fontSize: 12 }}>→</span>
              <button
                type="button"
                onClick={() => !saving && setStep(2)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "3px 9px",
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 700,
                  border: step === 2 ? "1px solid var(--accent-primary)" : "1px solid var(--border-default)",
                  background: step === 2 ? "var(--accent-primary)" : "var(--bg-nested)",
                  color: step === 2 ? "var(--text-on-primary)" : "var(--text-secondary)",
                  cursor: "pointer",
                }}
              >
                <span>2</span>
                <span>Kategoria</span>
              </button>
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

        {step === 1 ? (
          <>
            <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
              Krok 1: Wybierz zlecenie CRM (możesz też przejść dalej bez powiązania ze zleceniem).
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "7px 10px",
                borderRadius: 7,
                background: "var(--bg-input)",
                border: "1px solid var(--border-default)",
              }}
            >
              <Search size={14} style={{ color: "var(--text-muted)" }} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Szukaj po numerze zlecenia, tekście własnym lub kliencie..."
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

            <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 5, maxHeight: 330 }}>
              {filteredOrders.length === 0 ? (
                <div style={{ padding: 20, textAlign: "center", fontSize: 12, color: "var(--text-dim)" }}>
                  Brak zleceń pasujących do wyszukiwania.
                </div>
              ) : (
                filteredOrders.map((o) => {
                  const active = selectedOrderId === o._id;
                  return (
                    <button
                      key={o._id}
                      type="button"
                      disabled={saving}
                      onClick={() => handlePickOrder(o._id)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        padding: "9px 11px",
                        borderRadius: 8,
                        border: active ? "1px solid var(--accent-primary)" : "1px solid var(--border-subtle)",
                        background: active ? "var(--accent-primary)" : "var(--bg-nested)",
                        color: active ? "var(--text-on-primary)" : "var(--text-primary)",
                        textAlign: "left",
                        cursor: "pointer",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 12.5, fontWeight: 700, fontFamily: "var(--mono)" }}>
                            {o.orderNumber}
                          </span>
                          {o.customLabel && (
                            <span style={{ fontSize: 12, fontWeight: 600, opacity: 0.9 }}>
                              {o.customLabel}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 11, opacity: 0.78, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: 1 }}>
                          {o.clientName}
                        </div>
                      </div>
                      <Link2 size={13} style={{ flexShrink: 0, opacity: 0.75 }} />
                    </button>
                  );
                })
              )}
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, paddingTop: 10, borderTop: "1px solid var(--border-subtle)" }}>
              <div style={{ display: "flex", gap: 6 }}>
                {currentOrderId && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleUnlinkAll()}
                    style={{
                      padding: "6px 11px",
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
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handlePickOrder(null)}
                  style={{
                    padding: "6px 11px",
                    borderRadius: 6,
                    border: "1px solid var(--border-default)",
                    background: "var(--bg-nested)",
                    color: "var(--text-secondary)",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Pomiń zlecenie →
                </button>
              </div>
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
          </>
        ) : (
          <>
            {/* Podsumowanie wybranego zlecenia */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                padding: "8px 11px",
                borderRadius: 8,
                background: "var(--bg-nested)",
                border: "1px solid var(--border-subtle)",
                fontSize: 12,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <span style={{ color: "var(--text-dim)", marginRight: 6 }}>Zlecenie:</span>
                {selectedOrder ? (
                  <>
                    <strong style={{ fontFamily: "var(--mono)", color: "var(--text-primary)" }}>
                      {selectedOrder.orderNumber}
                    </strong>
                    {selectedOrder.customLabel && (
                      <span style={{ marginLeft: 6, fontWeight: 600, color: "var(--text-secondary)" }}>
                        {selectedOrder.customLabel}
                      </span>
                    )}
                  </>
                ) : (
                  <span style={{ color: "var(--text-secondary)", fontWeight: 600 }}>
                    Bez powiązanego zlecenia
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--text-accent)",
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                Zmień
              </button>
            </div>

            <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
              Krok 2: Wybierz kategorię faktury albo dodaj nową poniżej.
            </div>

            {/* Dodawanie nowej kategorii w locie */}
            <form onSubmit={handleAddCategory} style={{ display: "flex", gap: 6 }}>
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="Nowa kategoria, np. Materiały, Transport, Montaż..."
                disabled={addingCategory || saving}
                style={{
                  flex: 1,
                  padding: "7px 10px",
                  borderRadius: 7,
                  border: "1px solid var(--border-default)",
                  background: "var(--bg-input)",
                  color: "var(--text-primary)",
                  fontSize: 12.5,
                  outline: "none",
                }}
              />
              <button
                type="submit"
                disabled={!newCategoryName.trim() || addingCategory || saving}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "7px 12px",
                  borderRadius: 7,
                  border: "none",
                  background:
                    !newCategoryName.trim() || addingCategory
                      ? "var(--bg-elevated)"
                      : "var(--accent-primary)",
                  color:
                    !newCategoryName.trim() || addingCategory
                      ? "var(--text-muted)"
                      : "var(--text-on-primary)",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: !newCategoryName.trim() || addingCategory ? "not-allowed" : "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                {addingCategory ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Plus size={13} />
                )}
                Dodaj
              </button>
            </form>

            {/* Lista kategorii */}
            <div style={{ overflowY: "auto", display: "flex", flexWrap: "wrap", gap: 7, maxHeight: 240, padding: "2px 0" }}>
              <button
                type="button"
                onClick={() => setSelectedCategoryId(null)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "6px 11px",
                  borderRadius: 7,
                  fontSize: 12,
                  fontWeight: selectedCategoryId === null ? 700 : 500,
                  border:
                    selectedCategoryId === null
                      ? "1px solid var(--accent-primary)"
                      : "1px solid var(--border-default)",
                  background:
                    selectedCategoryId === null
                      ? "var(--accent-primary)"
                      : "var(--bg-nested)",
                  color:
                    selectedCategoryId === null
                      ? "var(--text-on-primary)"
                      : "var(--text-secondary)",
                  cursor: "pointer",
                }}
              >
                Bez kategorii
              </button>

              {categories.map((cat) => {
                const active = selectedCategoryId === cat._id;
                return (
                  <button
                    key={cat._id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat._id)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "6px 11px",
                      borderRadius: 7,
                      fontSize: 12,
                      fontWeight: active ? 700 : 500,
                      border: active
                        ? "1px solid var(--accent-primary)"
                        : "1px solid var(--border-default)",
                      background: active ? "var(--accent-primary)" : "var(--bg-nested)",
                      color: active ? "var(--text-on-primary)" : "var(--text-primary)",
                      cursor: "pointer",
                    }}
                  >
                    <Tag size={12} />
                    {cat.name}
                  </button>
                );
              })}

              {categories.length === 0 && (
                <div style={{ width: "100%", fontSize: 11.5, color: "var(--text-dim)", paddingTop: 4 }}>
                  Nie masz jeszcze własnych kategorii — dodaj pierwszą w polu powyżej.
                </div>
              )}
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, paddingTop: 10, borderTop: "1px solid var(--border-subtle)" }}>
              <button
                type="button"
                disabled={saving}
                onClick={() => setStep(1)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "6px 12px",
                  borderRadius: 6,
                  border: "1px solid var(--border-default)",
                  background: "transparent",
                  color: "var(--text-secondary)",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <ArrowLeft size={13} /> Wstecz
              </button>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  disabled={saving}
                  onClick={onClose}
                  style={{
                    padding: "6px 13px",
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
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleFinalSave()}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "6px 14px",
                    borderRadius: 6,
                    border: "none",
                    background: "var(--accent-primary)",
                    color: "var(--text-on-primary)",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: saving ? "not-allowed" : "pointer",
                  }}
                >
                  {saving ? (
                    <>
                      <Loader2 size={13} className="animate-spin" /> Zapisywanie…
                    </>
                  ) : (
                    <>
                      <Check size={13} /> Zapisz powiązanie
                    </>
                  )}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
