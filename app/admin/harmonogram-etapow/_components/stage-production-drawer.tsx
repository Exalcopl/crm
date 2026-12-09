"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import {
  Check,
  CheckCheck,
  Factory,
  RotateCcw,
  X,
} from "lucide-react";

interface StageProductionOrderItem {
  lp: number;
  description: string;
  quantity: number;
  unit?: string;
}

interface StageProductionStageProp {
  _id: Id<"orderProductionStages">;
  name: string;
  color?: string;
  itemLps: number[];
  producedItemLps?: number[];
  startDate?: string;
  endDate?: string;
  productionStartDate?: string;
  productionEndDate?: string;
}

interface StageProductionOrderProp {
  _id: Id<"orders">;
  orderNumber: string;
  clientName: string;
  items?: StageProductionOrderItem[];
}

interface StageProductionDrawerProps {
  stage: StageProductionStageProp;
  order: StageProductionOrderProp;
  onClose: () => void;
}

function formatPlDate(iso?: string): string {
  if (!iso) return "";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function StageProductionDrawer({
  stage,
  order,
  onClose,
}: StageProductionDrawerProps) {
  const toggleProducedItem = useMutation(api.orderProductionStages.toggleProducedItem);
  const setAllProduced = useMutation(api.orderProductionStages.setAllProduced);

  const [isVisible, setIsVisible] = useState(false);
  const [busyLp, setBusyLp] = useState<number | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isClosingRef = useRef(false);

  const prefersReducedMotion = useMemo(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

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

  const handleClose = () => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    if (prefersReducedMotion) {
      onClose();
      return;
    }
    setIsVisible(false);
    closeTimerRef.current = setTimeout(() => {
      onClose();
    }, 280);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stageItems = useMemo(() => {
    const uniqueLps = Array.from(new Set(stage.itemLps)).sort((a, b) => a - b);
    const itemsByLp = new Map<number, StageProductionOrderItem>();
    for (const item of order.items ?? []) {
      itemsByLp.set(item.lp, item);
    }
    return uniqueLps.map((lp) => {
      const found = itemsByLp.get(lp);
      return {
        lp,
        description: found?.description ?? `Pozycja Lp. ${lp}`,
        quantity: found?.quantity ?? 1,
        unit: found?.unit ?? "szt.",
      };
    });
  }, [stage.itemLps, order.items]);

  const producedSet = useMemo(() => {
    const validLps = new Set(stage.itemLps);
    const set = new Set<number>();
    for (const lp of stage.producedItemLps ?? []) {
      if (validLps.has(lp)) set.add(lp);
    }
    return set;
  }, [stage.itemLps, stage.producedItemLps]);

  const totalCount = stageItems.length;
  const producedCount = producedSet.size;
  const progressPct = totalCount > 0 ? Math.round((producedCount / totalCount) * 100) : 0;
  const allProduced = totalCount > 0 && producedCount === totalCount;

  const prodStart = stage.productionStartDate ?? stage.startDate;
  const prodEnd = stage.productionEndDate ?? stage.endDate;
  const dateLabel =
    prodStart && prodEnd
      ? prodStart === prodEnd
        ? formatPlDate(prodStart)
        : `${formatPlDate(prodStart)} – ${formatPlDate(prodEnd)}`
      : prodStart
        ? `od ${formatPlDate(prodStart)}`
        : prodEnd
          ? `do ${formatPlDate(prodEnd)}`
          : null;

  const handleToggleItem = async (lp: number) => {
    if (busyLp !== null || bulkBusy) return;
    const nextProduced = !producedSet.has(lp);
    setBusyLp(lp);
    try {
      await toggleProducedItem({
        id: stage._id,
        lp,
        produced: nextProduced,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się zapisać statusu pozycji");
    } finally {
      setBusyLp(null);
    }
  };

  const handleToggleAll = async () => {
    if (totalCount === 0 || bulkBusy || busyLp !== null) return;
    const targetProduced = !allProduced;
    setBulkBusy(true);
    try {
      await setAllProduced({
        id: stage._id,
        produced: targetProduced,
      });
      toast.success(
        targetProduced
          ? "Oznaczono wszystkie pozycje jako wyprodukowane"
          : "Odznaczono wszystkie pozycje"
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się zaktualizować pozycji");
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 120,
        display: "flex",
        justifyContent: "flex-end",
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Produkcja etapu ${stage.name}`}
    >
      {/* Backdrop */}
      <div
        onClick={handleClose}
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: "rgba(3, 7, 18, 0.68)",
          backdropFilter: "blur(3px)",
          opacity: isVisible ? 1 : 0,
          transition: prefersReducedMotion ? "none" : "opacity 280ms ease",
        }}
      />

      {/* Drawer panel */}
      <aside
        style={{
          position: "relative",
          zIndex: 1,
          width: "min(480px, 94vw)",
          height: "100%",
          backgroundColor: "#0c111d",
          borderLeft: "1px solid rgba(255, 255, 255, 0.1)",
          boxShadow: "-16px 0 48px rgba(0, 0, 0, 0.55)",
          display: "flex",
          flexDirection: "column",
          color: "#f8fafc",
          transform: isVisible ? "translateX(0)" : "translateX(100%)",
          transition: prefersReducedMotion
            ? "none"
            : "transform 320ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "18px 20px 14px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "#fb923c",
              }}
            >
              <Factory size={13} />
              Produkcja etapu
            </span>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Zamknij panel"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 30,
                height: 30,
                borderRadius: 8,
                border: "1px solid rgba(255, 255, 255, 0.1)",
                background: "rgba(255, 255, 255, 0.04)",
                color: "#94a3b8",
                cursor: "pointer",
              }}
            >
              <X size={16} />
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: "9999px",
                backgroundColor: stage.color || "#f97316",
                flexShrink: 0,
              }}
            />
            <h2
              style={{
                margin: 0,
                fontSize: 18,
                fontWeight: 700,
                color: "#f8fafc",
                lineHeight: 1.25,
              }}
            >
              {stage.name}
            </h2>
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 8,
              fontSize: 12.5,
              color: "#94a3b8",
            }}
          >
            <span
              style={{
                fontFamily: "var(--font-mono), monospace",
                fontWeight: 600,
                color: "#e2e8f0",
                background: "rgba(255, 255, 255, 0.06)",
                padding: "2px 7px",
                borderRadius: 5,
              }}
            >
              {order.orderNumber}
            </span>
            <span>·</span>
            <span style={{ color: "#cbd5e1", fontWeight: 500 }}>{order.clientName}</span>
            {dateLabel && (
              <>
                <span>·</span>
                <span style={{ color: "#fdba74", fontWeight: 500 }}>{dateLabel}</span>
              </>
            )}
          </div>

          {/* Progress */}
          <div
            style={{
              marginTop: 4,
              padding: "10px 12px",
              borderRadius: 10,
              background: "rgba(255, 255, 255, 0.03)",
              border: "1px solid rgba(255, 255, 255, 0.07)",
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12.5 }}>
              <span style={{ color: "#cbd5e1" }}>
                Wyprodukowano:{" "}
                <strong style={{ color: allProduced ? "#4ade80" : "#f8fafc" }}>
                  {producedCount} / {totalCount}
                </strong>{" "}
                {totalCount === 1 ? "pozycja" : totalCount >= 2 && totalCount <= 4 ? "pozycje" : "pozycji"}
              </span>
              <span
                style={{
                  fontWeight: 700,
                  fontSize: 12,
                  color: allProduced ? "#4ade80" : "#fb923c",
                }}
              >
                {progressPct}%
              </span>
            </div>
            <div
              style={{
                height: 6,
                borderRadius: 9999,
                background: "rgba(255, 255, 255, 0.08)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${progressPct}%`,
                  height: "100%",
                  borderRadius: 9999,
                  background: allProduced
                    ? "linear-gradient(90deg, #22c55e, #4ade80)"
                    : "linear-gradient(90deg, #ea580c, #fb923c)",
                  transition: "width 240ms ease",
                }}
              />
            </div>

            {totalCount > 0 && (
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 2 }}>
                <button
                  type="button"
                  onClick={handleToggleAll}
                  disabled={bulkBusy || busyLp !== null}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    padding: "5px 10px",
                    borderRadius: 7,
                    border: allProduced
                      ? "1px solid rgba(148, 163, 184, 0.25)"
                      : "1px solid rgba(251, 146, 60, 0.35)",
                    background: allProduced
                      ? "rgba(255, 255, 255, 0.04)"
                      : "rgba(249, 115, 22, 0.14)",
                    color: allProduced ? "#cbd5e1" : "#fdba74",
                    cursor: bulkBusy || busyLp !== null ? "wait" : "pointer",
                    opacity: bulkBusy || busyLp !== null ? 0.65 : 1,
                  }}
                >
                  {allProduced ? <RotateCcw size={13} /> : <CheckCheck size={13} />}
                  {allProduced ? "Odznacz wszystkie" : "Oznacz wszystkie"}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Body: Checklist of items */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "14px 20px 24px",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          {totalCount === 0 ? (
            <div
              style={{
                padding: "32px 18px",
                textAlign: "center",
                borderRadius: 12,
                border: "1px dashed rgba(255, 255, 255, 0.12)",
                background: "rgba(255, 255, 255, 0.02)",
                color: "#94a3b8",
                fontSize: 13,
                lineHeight: 1.5,
              }}
            >
              Brak pozycji przypisanych do tego etapu. Przypisz pozycje w widoku zlecenia.
            </div>
          ) : (
            stageItems.map((item) => {
              const isProduced = producedSet.has(item.lp);
              const isRowBusy = busyLp === item.lp || bulkBusy;
              return (
                <button
                  key={item.lp}
                  type="button"
                  onClick={() => handleToggleItem(item.lp)}
                  disabled={busyLp !== null || bulkBusy}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "12px 13px",
                    borderRadius: 10,
                    border: isProduced
                      ? "1px solid rgba(34, 197, 94, 0.35)"
                      : "1px solid rgba(255, 255, 255, 0.08)",
                    background: isProduced
                      ? "rgba(34, 197, 94, 0.08)"
                      : "rgba(255, 255, 255, 0.025)",
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 12,
                    cursor: isRowBusy ? "wait" : "pointer",
                    opacity: isRowBusy ? 0.72 : 1,
                    transition: "background-color 160ms ease, border-color 160ms ease",
                  }}
                >
                  {/* Checkbox */}
                  <span
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 6,
                      marginTop: 1,
                      flexShrink: 0,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      border: isProduced
                        ? "1px solid #22c55e"
                        : "1.5px solid rgba(148, 163, 184, 0.45)",
                      background: isProduced ? "#22c55e" : "rgba(15, 23, 42, 0.8)",
                      color: "#052e16",
                      transition: "all 150ms ease",
                    }}
                  >
                    {isProduced && <Check size={13} strokeWidth={3} />}
                  </span>

                  {/* Content */}
                  <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: "2px 6px",
                            borderRadius: 5,
                            background: "rgba(255, 255, 255, 0.08)",
                            color: "#e2e8f0",
                          }}
                        >
                          Lp. {item.lp}
                        </span>
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: "#94a3b8",
                          }}
                        >
                          {item.quantity} {item.unit}
                        </span>
                      </div>

                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: "2px 8px",
                          borderRadius: 9999,
                          background: isProduced
                            ? "rgba(34, 197, 94, 0.16)"
                            : "rgba(249, 115, 22, 0.14)",
                          color: isProduced ? "#4ade80" : "#fdba74",
                          border: isProduced
                            ? "1px solid rgba(34, 197, 94, 0.28)"
                            : "1px solid rgba(249, 115, 22, 0.26)",
                        }}
                      >
                        {isProduced ? "Wyprodukowano" : "Do produkcji"}
                      </span>
                    </div>

                    <div
                      style={{
                        fontSize: 13.5,
                        lineHeight: 1.4,
                        color: isProduced ? "#cbd5e1" : "#f1f5f9",
                        textDecoration: isProduced ? "line-through" : "none",
                        textDecorationColor: "rgba(74, 222, 128, 0.45)",
                        wordBreak: "break-word",
                      }}
                    >
                      {item.description}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
