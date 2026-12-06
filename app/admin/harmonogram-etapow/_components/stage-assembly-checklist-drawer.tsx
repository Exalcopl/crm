"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { Check, ClipboardCheck, Plus, Trash2, Wrench, X } from "lucide-react";

interface OrderItemRow {
  lp: number;
  description: string;
  quantity: number | null;
  unit?: string;
}

interface StageInfo {
  _id: Id<"orderProductionStages">;
  orderId: Id<"orders">;
  name: string;
  color?: string;
  itemLps: number[];
  assemblyStartDate?: string;
  assemblyEndDate?: string;
}

interface OrderInfo {
  _id: Id<"orders">;
  orderNumber: string;
  clientName: string;
  items?: OrderItemRow[];
}

const ASSEMBLY_PRESETS = [
  "Piany i silikony",
  "Taśmy montażowe",
  "Kotwy / śruby",
  "Kliny i podkładki",
  "Przyssawki / manipulator",
  "Drabina / rusztowanie",
  "Narzędzia / wkrętarki",
  "Dokumentacja / rysunki",
  "Protokół odbioru",
];

function formatDatePl(dateStr?: string): string {
  if (!dateStr) return "";
  const parts = dateStr.split("-");
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function StageAssemblyChecklistDrawer({
  stage,
  order,
  onClose,
}: {
  stage: StageInfo;
  order: OrderInfo;
  onClose: () => void;
}) {
  const itemsQuery = useQuery(api.orderStageAssemblyChecklist.listByStage, {
    stageId: stage._id,
  });
  const items = useMemo(() => itemsQuery ?? [], [itemsQuery]);
  const addMut = useMutation(api.orderStageAssemblyChecklist.add);
  const addBatchMut = useMutation(api.orderStageAssemblyChecklist.addBatch);
  const updateMut = useMutation(api.orderStageAssemblyChecklist.update);
  const removeMut = useMutation(api.orderStageAssemblyChecklist.remove);

  const [label, setLabel] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [showOrderItems, setShowOrderItems] = useState(false);

  const [isVisible, setIsVisible] = useState(false);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const slideDurationMs = prefersReducedMotion ? 0 : 320;
  const backdropDurationMs = prefersReducedMotion ? 0 : 260;

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setIsVisible(true);
    });
    return () => {
      cancelAnimationFrame(raf);
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setIsVisible(false);
    if (slideDurationMs === 0) {
      onClose();
      return;
    }
    closeTimerRef.current = setTimeout(() => {
      onClose();
    }, slideDurationMs);
  }, [onClose, slideDurationMs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleClose]);

  const stageOrderItems = useMemo(() => {
    const lpSet = new Set(stage.itemLps);
    return (order.items ?? []).filter((it) => lpSet.has(it.lp));
  }, [order.items, stage.itemLps]);

  const existingLabelSet = useMemo(
    () => new Set(items.map((it) => it.label.trim().toLowerCase())),
    [items]
  );

  const totalCount = items.length;
  const checkedCount = items.filter((it) => it.checked).length;
  const progressPct = totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0;

  async function handleAdd(e?: React.FormEvent) {
    e?.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) return;
    const parsedQty = quantity.trim() ? Number(quantity.replace(",", ".")) : undefined;
    if (parsedQty !== undefined && (Number.isNaN(parsedQty) || parsedQty <= 0)) {
      toast.error("Podaj poprawną ilość.");
      return;
    }
    setBusyKey("add");
    try {
      await addMut({
        orderId: order._id,
        stageId: stage._id,
        label: trimmed,
        quantity: parsedQty,
        unit: unit.trim() || undefined,
      });
      setLabel("");
      setQuantity("");
      setUnit("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd dodawania pozycji");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAddPreset(presetLabel: string) {
    if (existingLabelSet.has(presetLabel.trim().toLowerCase())) return;
    setBusyKey(`preset-${presetLabel}`);
    try {
      await addMut({
        orderId: order._id,
        stageId: stage._id,
        label: presetLabel,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd dodawania pozycji");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAddAllPresets() {
    const missing = ASSEMBLY_PRESETS.filter(
      (p) => !existingLabelSet.has(p.trim().toLowerCase())
    );
    if (missing.length === 0) return;
    setBusyKey("add-all-presets");
    try {
      await addBatchMut({
        orderId: order._id,
        stageId: stage._id,
        labels: missing,
      });
      toast.success(`Dodano ${missing.length} pozycji na checklistę montażu`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd dodawania presetów");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggle(id: Id<"orderStageAssemblyChecklistItems">, nextChecked: boolean) {
    setBusyKey(`toggle-${id}`);
    try {
      await updateMut({ id, checked: nextChecked });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd aktualizacji statusu");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRemove(id: Id<"orderStageAssemblyChecklistItems">) {
    setBusyKey(`remove-${id}`);
    try {
      await removeMut({ id });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd usuwania pozycji");
    } finally {
      setBusyKey(null);
    }
  }

  const stageColor = stage.color || "#10b981";
  const missingPresetsCount = ASSEMBLY_PRESETS.filter(
    (p) => !existingLabelSet.has(p.trim().toLowerCase())
  ).length;

  return (
    <div
      onClick={handleClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1500,
        background: isVisible ? "rgba(1, 4, 9, 0.62)" : "rgba(1, 4, 9, 0)",
        backdropFilter: isVisible ? "blur(3px)" : "blur(0px)",
        transition: `background ${backdropDurationMs}ms ease, backdrop-filter ${backdropDurationMs}ms ease`,
        display: "flex",
        justifyContent: "flex-end",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(540px, 95vw)",
          height: "100%",
          background: "#0d1117",
          borderLeft: "1px solid #30363d",
          boxShadow: "-12px 0 40px rgba(0, 0, 0, 0.65)",
          display: "flex",
          flexDirection: "column",
          transform: isVisible ? "translateX(0)" : "translateX(100%)",
          transition: `transform ${slideDurationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "16px 20px",
            borderBottom: "1px solid #21262d",
            background: "#161b22",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 8,
                  background: "rgba(16, 185, 129, 0.14)",
                  border: "1px solid rgba(16, 185, 129, 0.35)",
                  color: "#34d399",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <Wrench size={16} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 15, fontWeight: 700, color: "#f0f6fc" }}>
                    Checklista na montaż
                  </span>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "1px 8px",
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 600,
                      color: stageColor,
                      background: `${stageColor}1f`,
                      border: `1px solid ${stageColor}55`,
                    }}
                  >
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: "50%",
                        background: stageColor,
                      }}
                    />
                    {stage.name}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: "#8b949e", marginTop: 2 }}>
                  <span style={{ fontFamily: "var(--mono)", color: "#c9d1d9", fontWeight: 600 }}>
                    {order.orderNumber}
                  </span>
                  <span> · {order.clientName}</span>
                  {stage.assemblyStartDate && (
                    <span>
                      {" "}
                      · Montaż: {formatDatePl(stage.assemblyStartDate)}
                      {stage.assemblyEndDate && stage.assemblyEndDate !== stage.assemblyStartDate
                        ? ` – ${formatDatePl(stage.assemblyEndDate)}`
                        : ""}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleClose}
              title="Zamknij (Esc)"
              style={{
                width: 30,
                height: 30,
                borderRadius: 6,
                border: "1px solid #30363d",
                background: "transparent",
                color: "#8b949e",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <X size={16} />
            </button>
          </div>

          {/* Progress Bar */}
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                flex: 1,
                height: 6,
                borderRadius: 999,
                background: "rgba(255, 255, 255, 0.08)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${progressPct}%`,
                  height: "100%",
                  borderRadius: 999,
                  background: checkedCount === totalCount && totalCount > 0 ? "#34d399" : "#10b981",
                  transition: "width 0.2s ease",
                }}
              />
            </div>
            <span
              style={{
                fontFamily: "var(--mono)",
                fontSize: 11.5,
                fontWeight: 600,
                color: checkedCount === totalCount && totalCount > 0 ? "#34d399" : "#c9d1d9",
                whiteSpace: "nowrap",
              }}
            >
              {checkedCount}/{totalCount} gotowe
            </span>
          </div>
        </div>

        {/* Body */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "16px 20px",
            display: "flex",
            flexDirection: "column",
            gap: 16,
          }}
        >
          {/* Collapsible Stage Positions Context */}
          {stageOrderItems.length > 0 && (
            <div
              style={{
                background: "#161b22",
                border: "1px solid #21262d",
                borderRadius: 8,
                overflow: "hidden",
              }}
            >
              <button
                type="button"
                onClick={() => setShowOrderItems((v) => !v)}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  background: "transparent",
                  border: "none",
                  color: "#8b949e",
                  fontSize: 11.5,
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span>Pozycje zlecenia w tym etapie ({stageOrderItems.length})</span>
                <span style={{ fontSize: 11 }}>{showOrderItems ? "Ukryj ▲" : "Pokaż ▼"}</span>
              </button>
              {showOrderItems && (
                <div
                  style={{
                    borderTop: "1px solid #21262d",
                    padding: "8px 12px",
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                  }}
                >
                  {stageOrderItems.map((it) => (
                    <div
                      key={it.lp}
                      style={{
                        fontSize: 12,
                        color: "#c9d1d9",
                        lineHeight: 1.4,
                        display: "flex",
                        gap: 8,
                      }}
                    >
                      <span
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 11,
                          color: "#8b949e",
                          flexShrink: 0,
                        }}
                      >
                        Lp. {it.lp}
                      </span>
                      <span style={{ flex: 1 }}>{it.description}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Add new checklist item form */}
          <form
            onSubmit={(e) => void handleAdd(e)}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 8,
              background: "#161b22",
              border: "1px solid #21262d",
              borderRadius: 8,
              padding: 12,
            }}
          >
            <div style={{ display: "flex", gap: 6 }}>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Dodaj rzecz do przygotowania na montaż…"
                style={{
                  flex: 1,
                  minWidth: 0,
                  background: "#0d1117",
                  border: "1px solid #30363d",
                  color: "#f0f6fc",
                  borderRadius: 6,
                  padding: "7px 10px",
                  fontSize: 12.5,
                  outline: "none",
                }}
              />
              <input
                type="text"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="Ilość"
                style={{
                  width: 62,
                  background: "#0d1117",
                  border: "1px solid #30363d",
                  color: "#f0f6fc",
                  borderRadius: 6,
                  padding: "7px 8px",
                  fontSize: 12.5,
                  outline: "none",
                }}
              />
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="Jedn."
                style={{
                  width: 58,
                  background: "#0d1117",
                  border: "1px solid #30363d",
                  color: "#f0f6fc",
                  borderRadius: 6,
                  padding: "7px 8px",
                  fontSize: 12.5,
                  outline: "none",
                }}
              />
              <button
                type="submit"
                disabled={busyKey === "add" || !label.trim()}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "0 12px",
                  borderRadius: 6,
                  border: "1px solid rgba(52, 211, 153, 0.35)",
                  background: "rgba(16, 185, 129, 0.16)",
                  color: "#34d399",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: busyKey === "add" || !label.trim() ? "not-allowed" : "pointer",
                  opacity: !label.trim() ? 0.5 : 1,
                  flexShrink: 0,
                }}
              >
                <Plus size={14} />
                <span>Dodaj</span>
              </button>
            </div>
          </form>

          {/* Quick Presets */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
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
                  fontSize: 10.5,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                  color: "#8b949e",
                }}
              >
                Szybkie dodawanie
              </span>
              {missingPresetsCount > 0 && (
                <button
                  type="button"
                  disabled={busyKey === "add-all-presets"}
                  onClick={() => void handleAddAllPresets()}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#34d399",
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                    padding: 0,
                  }}
                >
                  + Dodaj wszystkie ({missingPresetsCount})
                </button>
              )}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {ASSEMBLY_PRESETS.map((preset) => {
                const alreadyAdded = existingLabelSet.has(preset.toLowerCase());
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={alreadyAdded || busyKey === `preset-${preset}`}
                    onClick={() => void handleAddPreset(preset)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "3px 9px",
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 500,
                      border: `1px solid ${
                        alreadyAdded ? "rgba(52, 211, 153, 0.25)" : "rgba(255, 255, 255, 0.1)"
                      }`,
                      background: alreadyAdded
                        ? "rgba(16, 185, 129, 0.08)"
                        : "rgba(255, 255, 255, 0.03)",
                      color: alreadyAdded ? "#34d399" : "#c9d1d9",
                      cursor: alreadyAdded ? "default" : "pointer",
                      opacity: alreadyAdded ? 0.7 : 1,
                    }}
                  >
                    {alreadyAdded ? <Check size={11} /> : <Plus size={11} />}
                    <span>{preset}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Checklist Items */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.04em",
                color: "#8b949e",
              }}
            >
              Lista rzeczy ({totalCount})
            </div>

            {items.length === 0 ? (
              <div
                style={{
                  padding: "28px 16px",
                  textAlign: "center",
                  color: "#6e7681",
                  fontSize: 12.5,
                  background: "#161b22",
                  border: "1px dashed #30363d",
                  borderRadius: 8,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <ClipboardCheck size={22} style={{ opacity: 0.45 }} />
                <span>Brak pozycji na checkliście montażu.</span>
                <span style={{ fontSize: 11.5 }}>
                  Dodaj własną pozycję powyżej lub kliknij szybkie podpowiedzi.
                </span>
              </div>
            ) : (
              <div
                style={{
                  background: "#161b22",
                  border: "1px solid #21262d",
                  borderRadius: 8,
                  overflow: "hidden",
                }}
              >
                {items.map((item, idx) => {
                  const isBusy =
                    busyKey === `toggle-${item._id}` || busyKey === `remove-${item._id}`;
                  return (
                    <div
                      key={item._id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        padding: "10px 12px",
                        borderTop: idx === 0 ? "none" : "1px solid #21262d",
                        background: item.checked ? "rgba(16, 185, 129, 0.04)" : "transparent",
                      }}
                    >
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggle(item._id, !item.checked)}
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 5,
                          border: `1.5px solid ${item.checked ? "#34d399" : "#484f58"}`,
                          background: item.checked ? "#10b981" : "transparent",
                          color: "#0d1117",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: isBusy ? "not-allowed" : "pointer",
                          flexShrink: 0,
                          transition: "background 0.12s, border-color 0.12s",
                        }}
                      >
                        {item.checked && <Check size={13} strokeWidth={3} />}
                      </button>

                      <div
                        onClick={() => !isBusy && void handleToggle(item._id, !item.checked)}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <span
                          style={{
                            fontSize: 13,
                            fontWeight: 500,
                            color: item.checked ? "#8b949e" : "#f0f6fc",
                            textDecoration: item.checked ? "line-through" : "none",
                            wordBreak: "break-word",
                          }}
                        >
                          {item.label}
                        </span>
                        {(item.quantity !== undefined || item.unit) && (
                          <span
                            style={{
                              fontFamily: "var(--mono)",
                              fontSize: 11,
                              color: "#8b949e",
                              background: "rgba(255, 255, 255, 0.05)",
                              border: "1px solid rgba(255, 255, 255, 0.08)",
                              borderRadius: 4,
                              padding: "1px 6px",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {[item.quantity, item.unit].filter(Boolean).join(" ")}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        title="Usuń pozycję"
                        onClick={() => void handleRemove(item._id)}
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 5,
                          border: "none",
                          background: "transparent",
                          color: "#6e7681",
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          cursor: isBusy ? "not-allowed" : "pointer",
                          flexShrink: 0,
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.background = "rgba(248, 81, 73, 0.14)";
                          e.currentTarget.style.color = "#f85149";
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.background = "transparent";
                          e.currentTarget.style.color = "#6e7681";
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
