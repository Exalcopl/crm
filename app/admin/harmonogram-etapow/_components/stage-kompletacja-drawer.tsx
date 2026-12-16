"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { CheckCircle2, Clock, Package, Plus, Trash2, X } from "lucide-react";
import type { KompletacjaStatus } from "@/convex/orderStageKompletacja";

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
  kompletacjaStartDate?: string;
  kompletacjaEndDate?: string;
}

interface OrderInfo {
  _id: Id<"orders">;
  orderNumber: string;
  clientName: string;
  items?: OrderItemRow[];
}

const STATUS_META: Record<
  KompletacjaStatus,
  { label: string; bg: string; border: string; color: string }
> = {
  todo: {
    label: "Do zrobienia",
    bg: "rgba(110, 118, 129, 0.16)",
    border: "rgba(110, 118, 129, 0.45)",
    color: "var(--text-secondary)",
  },
  ordered: {
    label: "Zamówione",
    bg: "rgba(250, 204, 21, 0.15)",
    border: "rgba(250, 204, 21, 0.45)",
    color: "var(--tone-warning)",
  },
  ready: {
    label: "Skompletowane",
    bg: "rgba(16, 185, 129, 0.18)",
    border: "rgba(16, 185, 129, 0.5)",
    color: "var(--tone-success)",
  },
};

const NEXT_STATUS: Record<KompletacjaStatus, KompletacjaStatus> = {
  todo: "ordered",
  ordered: "ready",
  ready: "todo",
};

export function StageKompletacjaDrawer({
  stage,
  order,
  onClose,
}: {
  stage: StageInfo;
  order: OrderInfo;
  onClose: () => void;
}) {
  const items = useQuery(api.orderStageKompletacja.listByStage, { stageId: stage._id }) ?? [];
  const addMut = useMutation(api.orderStageKompletacja.add);
  const updateMut = useMutation(api.orderStageKompletacja.update);
  const removeMut = useMutation(api.orderStageKompletacja.remove);

  const [drafts, setDrafts] = useState<
    Record<number, { name: string; quantity: string; unit: string }>
  >({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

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

  const itemsByLp = useMemo(() => {
    const map = new Map<number, typeof items>();
    for (const kItem of items) {
      const list = map.get(kItem.itemLp) ?? [];
      list.push(kItem);
      map.set(kItem.itemLp, list);
    }
    return map;
  }, [items]);

  const totalCount = items.length;
  const readyCount = items.filter((it) => it.status === "ready").length;
  const progressPct = totalCount > 0 ? Math.round((readyCount / totalCount) * 100) : 0;

  async function handleAdd(itemLp: number) {
    const draft = drafts[itemLp] ?? { name: "", quantity: "1", unit: "szt." };
    const trimmed = draft.name.trim();
    if (!trimmed) {
      toast.error("Wpisz nazwę elementu kompletacji");
      return;
    }
    const parsedQty = draft.quantity.trim() ? Number(draft.quantity) : undefined;
    if (parsedQty !== undefined && Number.isNaN(parsedQty)) {
      toast.error("Niepoprawna ilość");
      return;
    }

    setBusyKey(`add-${itemLp}`);
    try {
      await addMut({
        orderId: order._id,
        stageId: stage._id,
        itemLp,
        name: trimmed,
        quantity: parsedQty,
        unit: draft.unit.trim() || undefined,
      });
      setDrafts((prev) => ({
        ...prev,
        [itemLp]: { name: "", quantity: "1", unit: draft.unit || "szt." },
      }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd dodawania elementu");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleStatus(
    id: Id<"orderStageKompletacjaItems">,
    currentStatus: KompletacjaStatus
  ) {
    try {
      await updateMut({ id, status: NEXT_STATUS[currentStatus] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zmiany statusu");
    }
  }

  async function handleChangeStatus(
    id: Id<"orderStageKompletacjaItems">,
    status: KompletacjaStatus
  ) {
    try {
      await updateMut({ id, status });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zmiany statusu");
    }
  }

  async function handleRemove(id: Id<"orderStageKompletacjaItems">) {
    try {
      await removeMut({ id });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd usuwania elementu");
    }
  }

  const stageColor = stage.color || "#facc15";

  return (
    <div
      onClick={handleClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.55)",
        backdropFilter: "blur(2px)",
        zIndex: 1400,
        display: "flex",
        justifyContent: "flex-end",
        opacity: isVisible ? 1 : 0,
        transition: `opacity ${backdropDurationMs}ms ease`,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          height: "100%",
          background: "var(--bg-base)",
          display: "flex",
          flexDirection: "column",
          color: "var(--text-primary)",
          transform: isVisible ? "translateX(0)" : "translateX(100%)",
          transition: `transform ${slideDurationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
          willChange: "transform",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "18px 28px",
            background: "var(--bg-surface)",
            borderBottom: "1px solid var(--border-subtle)",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: "50%",
                    background: stageColor,
                    flexShrink: 0,
                  }}
                />
                <span style={{ fontSize: 11, fontWeight: 700, color: "var(--tone-warning)", textTransform: "uppercase", letterSpacing: "0.4px" }}>
                  Kompletacja etapu
                </span>
              </div>
              <h3 style={{ margin: "4px 0 2px", fontSize: 17, fontWeight: 700, color: "var(--text-primary)" }}>
                {stage.name}
              </h3>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                {order.orderNumber} · {order.clientName}
                {stage.kompletacjaStartDate && stage.kompletacjaEndDate && (
                  <span style={{ color: "var(--tone-warning)", marginLeft: 8 }}>
                    ({stage.kompletacjaStartDate} – {stage.kompletacjaEndDate})
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handleClose}
              title="Zamknij (Esc)"
              style={{
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-subtle)",
                color: "var(--text-secondary)",
                borderRadius: 6,
                width: 30,
                height: 30,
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

          {/* Progress */}
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "var(--text-muted)" }}>
              <span>
                Postęp kompletacji: <strong style={{ color: "var(--text-primary)" }}>{readyCount} / {totalCount}</strong> elementów
              </span>
              <span style={{ color: progressPct === 100 && totalCount > 0 ? "var(--tone-success)" : "var(--tone-warning)", fontWeight: 700 }}>
                {progressPct}%
              </span>
            </div>
            <div style={{ height: 6, borderRadius: 999, background: "var(--bg-elevated)", overflow: "hidden" }}>
              <div
                style={{
                  width: `${progressPct}%`,
                  height: "100%",
                  background: progressPct === 100 && totalCount > 0 ? "#10b981" : "#eab308",
                  transition: "width 0.2s ease",
                }}
              />
            </div>
          </div>
        </div>

        {/* Body: per-item sections */}
        <div style={{ flex: 1, overflowY: "auto", padding: "20px 28px", display: "flex", flexDirection: "column", gap: 16 }}>
          {stageOrderItems.length === 0 ? (
            <div
              style={{
                padding: 28,
                textAlign: "center",
                borderRadius: 8,
                border: "1px dashed var(--border-subtle)",
                color: "var(--text-muted)",
                fontSize: 13,
              }}
            >
              Ten etap nie ma jeszcze przypisanych pozycji ze zlecenia.
            </div>
          ) : (
            stageOrderItems.map((itemRow) => {
              const kItems = itemsByLp.get(itemRow.lp) ?? [];
              const itemReady = kItems.filter((k) => k.status === "ready").length;
              const draft = drafts[itemRow.lp] ?? { name: "", quantity: "1", unit: "szt." };

              return (
                <div
                  key={itemRow.lp}
                  style={{
                    borderRadius: 8,
                    border: "1px solid var(--border-subtle)",
                    background: "var(--bg-surface)",
                    overflow: "hidden",
                  }}
                >
                  {/* Item header */}
                  <div
                    style={{
                      padding: "10px 12px",
                      borderBottom: "1px solid var(--border-default)",
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 10,
                      background: "var(--bg-nested)",
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3 }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: "var(--tone-info)",
                            background: "rgba(56, 189, 248, 0.12)",
                            border: "1px solid rgba(56, 189, 248, 0.35)",
                            borderRadius: 4,
                            padding: "1px 6px",
                          }}
                        >
                          Lp. {itemRow.lp}
                        </span>
                        <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                          {itemRow.quantity ?? "—"} {itemRow.unit ?? ""}
                        </span>
                        <span
                          style={{
                            marginLeft: "auto",
                            fontSize: 11,
                            fontWeight: 600,
                            color: kItems.length > 0 && itemReady === kItems.length ? "#34d399" : "var(--text-muted)",
                          }}
                        >
                          {itemReady}/{kItems.length} got.
                        </span>
                      </div>
                      <div style={{ fontSize: 12.5, color: "var(--text-primary)", lineHeight: 1.35 }}>
                        {itemRow.description}
                      </div>
                    </div>
                  </div>

                  {/* Kompletacja elements for this item */}
                  <div style={{ padding: "8px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
                    {kItems.length === 0 ? (
                      <div
                        style={{
                          padding: "4px 0",
                          fontSize: 12,
                          color: "var(--text-dim)",
                        }}
                      >
                        Brak elementów kompletacji dla tej pozycji
                      </div>
                    ) : (
                      kItems.map((k) => {
                        const st = STATUS_META[k.status];
                        return (
                          <div
                            key={k._id}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              padding: "6px 8px",
                              borderRadius: 6,
                              background: "var(--bg-base)",
                              border: "1px solid var(--border-default)",
                            }}
                          >
                            <button
                              type="button"
                              title="Kliknij, aby zmienić status"
                              onClick={() => void handleToggleStatus(k._id, k.status)}
                              style={{
                                background: "none",
                                border: "none",
                                padding: 0,
                                cursor: "pointer",
                                color: st.color,
                                display: "inline-flex",
                                alignItems: "center",
                                flexShrink: 0,
                              }}
                            >
                              {k.status === "ready" ? (
                                <CheckCircle2 size={16} />
                              ) : k.status === "ordered" ? (
                                <Clock size={16} />
                              ) : (
                                <Package size={16} />
                              )}
                            </button>

                            <span
                              style={{
                                flex: 1,
                                fontSize: 12.5,
                                color: k.status === "ready" ? "var(--text-muted)" : "var(--text-primary)",
                                textDecoration: k.status === "ready" ? "line-through" : "none",
                                minWidth: 0,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                              title={k.name}
                            >
                              {k.name}
                            </span>

                            {k.quantity != null && (
                              <span style={{ fontSize: 11.5, color: "var(--text-muted)", flexShrink: 0 }}>
                                {k.quantity} {k.unit || ""}
                              </span>
                            )}

                            <select
                              value={k.status}
                              onChange={(e) =>
                                void handleChangeStatus(k._id, e.target.value as KompletacjaStatus)
                              }
                              style={{
                                background: st.bg,
                                border: `1px solid ${st.border}`,
                                color: st.color,
                                borderRadius: 4,
                                padding: "2px 6px",
                                fontSize: 11,
                                fontWeight: 600,
                                cursor: "pointer",
                              }}
                            >
                              <option value="todo">Do zrobienia</option>
                              <option value="ordered">Zamówione</option>
                              <option value="ready">Skompletowane</option>
                            </select>

                            <button
                              type="button"
                              title="Usuń element"
                              onClick={() => void handleRemove(k._id)}
                              style={{
                                background: "none",
                                border: "none",
                                color: "var(--text-dim)",
                                cursor: "pointer",
                                padding: 2,
                                display: "inline-flex",
                                alignItems: "center",
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        );
                      })
                    )}

                    {/* Inline add form */}
                    <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
                      <input
                        type="text"
                        value={draft.name}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [itemRow.lp]: { ...draft, name: e.target.value },
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleAdd(itemRow.lp);
                        }}
                        placeholder="Dodaj element (np. Profile, Okucia, Szyba)..."
                        style={{
                          flex: 1,
                          minWidth: 0,
                          background: "var(--bg-base)",
                          border: "1px solid var(--border-subtle)",
                          color: "var(--text-primary)",
                          borderRadius: 5,
                          padding: "5px 8px",
                          fontSize: 12,
                        }}
                      />
                      <input
                        type="number"
                        value={draft.quantity}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [itemRow.lp]: { ...draft, quantity: e.target.value },
                          }))
                        }
                        style={{
                          width: 56,
                          background: "var(--bg-base)",
                          border: "1px solid var(--border-subtle)",
                          color: "var(--text-primary)",
                          borderRadius: 5,
                          padding: "5px 6px",
                          fontSize: 12,
                          textAlign: "right",
                        }}
                        placeholder="Ilość"
                      />
                      <input
                        type="text"
                        value={draft.unit}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [itemRow.lp]: { ...draft, unit: e.target.value },
                          }))
                        }
                        style={{
                          width: 50,
                          background: "var(--bg-base)",
                          border: "1px solid var(--border-subtle)",
                          color: "var(--text-primary)",
                          borderRadius: 5,
                          padding: "5px 6px",
                          fontSize: 12,
                        }}
                        placeholder="szt."
                      />
                      <button
                        type="button"
                        disabled={busyKey === `add-${itemRow.lp}`}
                        onClick={() => void handleAdd(itemRow.lp)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "5px 10px",
                          borderRadius: 5,
                          border: "1px solid var(--border-subtle)",
                          background: "var(--bg-elevated)",
                          color: "var(--text-primary)",
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: "pointer",
                          flexShrink: 0,
                        }}
                      >
                        <Plus size={13} /> Dodaj
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
