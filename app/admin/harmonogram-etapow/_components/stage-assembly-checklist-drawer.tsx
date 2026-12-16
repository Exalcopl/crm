"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { Check, Plus, Trash2, Wrench, X } from "lucide-react";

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
}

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
  const updateMut = useMutation(api.orderStageAssemblyChecklist.update);
  const removeMut = useMutation(api.orderStageAssemblyChecklist.remove);

  const [label, setLabel] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [isVisible, setIsVisible] = useState(false);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefersReducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const slideDurationMs = prefersReducedMotion ? 0 : 280;
  const backdropDurationMs = prefersReducedMotion ? 0 : 220;

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setIsVisible(true);
      inputRef.current?.focus();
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

  const totalCount = items.length;
  const checkedCount = items.filter((it) => it.checked).length;
  const progressPct = totalCount > 0 ? Math.round((checkedCount / totalCount) * 100) : 0;

  async function handleAdd(e?: React.FormEvent) {
    e?.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) return;
    setBusyKey("add");
    try {
      await addMut({
        orderId: order._id,
        stageId: stage._id,
        label: trimmed,
      });
      setLabel("");
      inputRef.current?.focus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd dodawania pozycji");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggle(id: Id<"orderStageAssemblyChecklistItems">, nextChecked: boolean) {
    setBusyKey(`toggle-${id}`);
    try {
      await updateMut({ id, checked: nextChecked });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd aktualizacji");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRemove(id: Id<"orderStageAssemblyChecklistItems">) {
    setBusyKey(`remove-${id}`);
    try {
      await removeMut({ id });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd usuwania");
    } finally {
      setBusyKey(null);
    }
  }

  const stageColor = stage.color || "#10b981";

  return (
    <div
      onClick={handleClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1500,
        background: isVisible ? "rgba(1, 4, 9, 0.58)" : "rgba(1, 4, 9, 0)",
        backdropFilter: isVisible ? "blur(2px)" : "blur(0px)",
        transition: `background ${backdropDurationMs}ms ease, backdrop-filter ${backdropDurationMs}ms ease`,
        display: "flex",
        justifyContent: "flex-end",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(440px, 94vw)",
          height: "100%",
          background: "var(--bg-base)",
          borderLeft: "1px solid var(--border-subtle)",
          boxShadow: "-12px 0 40px rgba(0, 0, 0, 0.65)",
          display: "flex",
          flexDirection: "column",
          transform: isVisible ? "translateX(0)" : "translateX(100%)",
          transition: `transform ${slideDurationMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
        }}
      >
        {/* Minimal Header */}
        <div
          style={{
            padding: "16px 18px",
            borderBottom: "1px solid var(--border-default)",
            background: "var(--bg-surface)",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
              <div
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 7,
                  background: "rgba(16, 185, 129, 0.14)",
                  border: "1px solid rgba(16, 185, 129, 0.35)",
                  color: "var(--tone-success)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <Wrench size={15} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 14.5, fontWeight: 700, color: "var(--text-primary)" }}>
                    Montaż
                  </span>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "1px 7px",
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
                        width: 5,
                        height: 5,
                        borderRadius: "50%",
                        background: stageColor,
                      }}
                    />
                    {stage.name}
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                  <span style={{ fontFamily: "var(--mono)", color: "#c9d1d9", fontWeight: 600 }}>
                    {order.orderNumber}
                  </span>
                  <span> · {order.clientName}</span>
                  {stage.assemblyStartDate && (
                    <span>
                      {" "}
                      · {formatDatePl(stage.assemblyStartDate)}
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
                width: 28,
                height: 28,
                borderRadius: 6,
                border: "1px solid var(--border-subtle)",
                background: "transparent",
                color: "var(--text-muted)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <X size={15} />
            </button>
          </div>

          {/* Slim progress bar */}
          {totalCount > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div
                style={{
                  flex: 1,
                  height: 5,
                  borderRadius: 999,
                  background: "var(--overlay-hover)",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${progressPct}%`,
                    height: "100%",
                    borderRadius: 999,
                    background: "#34d399",
                    transition: "width 0.2s ease",
                  }}
                />
              </div>
              <span
                style={{
                  fontFamily: "var(--mono)",
                  fontSize: 11,
                  fontWeight: 600,
                  color: checkedCount === totalCount ? "#34d399" : "var(--text-muted)",
                }}
              >
                {checkedCount}/{totalCount}
              </span>
            </div>
          )}
        </div>

        {/* Simple To-Do Input */}
        <form
          onSubmit={(e) => void handleAdd(e)}
          style={{
            padding: "12px 18px",
            borderBottom: "1px solid var(--border-default)",
            display: "flex",
            gap: 8,
          }}
        >
          <input
            ref={inputRef}
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Dodaj punkt do checklisty… (Enter)"
            style={{
              flex: 1,
              minWidth: 0,
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              color: "var(--text-primary)",
              borderRadius: 6,
              padding: "8px 11px",
              fontSize: 13,
              outline: "none",
            }}
          />
          <button
            type="submit"
            disabled={busyKey === "add" || !label.trim()}
            title="Dodaj"
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 36,
              height: 36,
              borderRadius: 6,
              border: "1px solid rgba(52, 211, 153, 0.35)",
              background: "rgba(16, 185, 129, 0.16)",
              color: "var(--tone-success)",
              cursor: busyKey === "add" || !label.trim() ? "not-allowed" : "pointer",
              opacity: !label.trim() ? 0.45 : 1,
              flexShrink: 0,
            }}
          >
            <Plus size={16} />
          </button>
        </form>

        {/* Simple To-Do List */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "8px 10px",
          }}
        >
          {items.length === 0 ? (
            <div
              style={{
                padding: "36px 16px",
                textAlign: "center",
                color: "var(--text-dim)",
                fontSize: 12.5,
              }}
            >
              Brak punktów na liście. Wpisz powyżej i naciśnij Enter.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {items.map((item) => {
                const isBusy =
                  busyKey === `toggle-${item._id}` || busyKey === `remove-${item._id}`;
                return (
                  <div
                    key={item._id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      padding: "8px 10px",
                      borderRadius: 6,
                      transition: "background 0.12s",
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = "var(--overlay-subtle)";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = "transparent";
                    }}
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggle(item._id, !item.checked)}
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: 4,
                        border: `1.5px solid ${item.checked ? "#34d399" : "var(--border-hover)"}`,
                        background: item.checked ? "#10b981" : "transparent",
                        color: "var(--bg-base)",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: isBusy ? "not-allowed" : "pointer",
                        flexShrink: 0,
                        transition: "background 0.12s, border-color 0.12s",
                      }}
                    >
                      {item.checked && <Check size={12} strokeWidth={3} />}
                    </button>

                    <span
                      onClick={() => !isBusy && void handleToggle(item._id, !item.checked)}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: 13.5,
                        lineHeight: 1.4,
                        color: item.checked ? "var(--text-dim)" : "var(--text-primary)",
                        textDecoration: item.checked ? "line-through" : "none",
                        cursor: "pointer",
                        wordBreak: "break-word",
                      }}
                    >
                      {item.label}
                    </span>

                    <button
                      type="button"
                      disabled={isBusy}
                      title="Usuń"
                      onClick={() => void handleRemove(item._id)}
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 5,
                        border: "none",
                        background: "transparent",
                        color: "var(--text-faint)",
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
                        e.currentTarget.style.color = "var(--text-faint)";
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
  );
}
