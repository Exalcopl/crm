"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type {
  DashboardLinkedStageSummary,
  DashboardStageBrief,
  DashboardTimingKind,
  MaterialOrderEditableStatus,
  MaterialOrderPickupStatus,
  MaterialOrderPrePickupStatus,
} from "@/convex/orderMaterialOrders";
import {
  MATERIAL_ORDER_PICKUP_STATUS_META,
  MaterialOrderStatusSelect,
} from "@/components/ui/material-order-status-select";
export { MATERIAL_ORDER_PICKUP_STATUS_META };
import { toast } from "sonner";
import {
  ArrowUpRight,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  Factory,
  Package,
  RotateCcw,
  Truck,
  X,
} from "lucide-react";

type PickupFilter = "pending" | "odebrane";

export function computeClientReceiptSummary(doc: {
  pickedUp: boolean;
  orderStatus?: MaterialOrderPrePickupStatus;
  items: Array<{
    quantity: number;
    pickedUp: boolean;
    pickedUpQuantity?: number;
  }>;
}): {
  pickupStatus: MaterialOrderPickupStatus;
  pickedPieces: number;
  totalPieces: number;
} {
  const prePickupStatus: MaterialOrderPrePickupStatus = doc.orderStatus ?? "oczekuje";
  if (doc.items.length === 0) {
    return {
      pickupStatus: doc.pickedUp ? "odebrane" : prePickupStatus,
      pickedPieces: doc.pickedUp ? 1 : 0,
      totalPieces: 1,
    };
  }
  let totalPieces = 0;
  let pickedPieces = 0;
  for (const it of doc.items) {
    const qty = it.quantity > 0 ? it.quantity : 1;
    const itemPicked = doc.pickedUp || it.pickedUp;
    const pickedQty = itemPicked
      ? qty
      : Math.min(qty, Math.max(0, it.pickedUpQuantity ?? 0));
    totalPieces += qty;
    pickedPieces += pickedQty;
  }
  const isFull = doc.pickedUp || (totalPieces > 0 && pickedPieces >= totalPieces);
  return {
    pickupStatus: isFull ? "odebrane" : pickedPieces > 0 ? "czesciowo" : prePickupStatus,
    pickedPieces: Math.round(pickedPieces * 100) / 100,
    totalPieces: Math.round(totalPieces * 100) / 100,
  };
}

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getDaysUntilDate(isoDate: string): number | null {
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const targetUtc = Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!);
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

function formatFullDatePl(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function formatShortDatePl(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}`;
}

function getPickupDateTone(
  isoDate: string | undefined,
  isDone: boolean
): {
  shortRelative: string | null;
  color: string;
  bg: string;
  border: string;
} {
  if (!isoDate) {
    return {
      shortRelative: null,
      color: "var(--text-dim)",
      bg: "transparent",
      border: "var(--overlay-border)",
    };
  }

  if (isDone) {
    return {
      shortRelative: null,
      color: "var(--text-muted)",
      bg: "rgba(255, 255, 255, 0.03)",
      border: "var(--overlay-border)",
    };
  }

  const days = getDaysUntilDate(isoDate);
  if (days === null) {
    return {
      shortRelative: null,
      color: "var(--text-secondary)",
      bg: "rgba(255, 255, 255, 0.04)",
      border: "rgba(255, 255, 255, 0.1)",
    };
  }

  if (days < 0) {
    const overdue = Math.abs(days);
    return {
      shortRelative: `${overdue} ${overdue === 1 ? "dzień" : "dni"} po terminie`,
      color: "var(--tone-danger)",
      bg: "var(--tone-danger-bg)",
      border: "var(--tone-danger-border)",
    };
  }
  if (days === 0) {
    return {
      shortRelative: "dziś",
      color: "var(--tone-orange)",
      bg: "var(--tone-orange-bg)",
      border: "var(--tone-orange-border)",
    };
  }
  if (days === 1) {
    return {
      shortRelative: "jutro",
      color: "var(--tone-warning)",
      bg: "var(--tone-warning-bg)",
      border: "var(--tone-warning-border)",
    };
  }
  if (days <= 5) {
    return {
      shortRelative: `za ${days} dni`,
      color: "var(--tone-warning)",
      bg: "var(--tone-warning-bg)",
      border: "var(--tone-warning-border)",
    };
  }
  return {
    shortRelative: `za ${days} dni`,
    color: "var(--text-secondary)",
    bg: "var(--overlay-subtle)",
    border: "var(--border-default)",
  };
}

function formatRelativeCountdownLabel(daysUntil: number): string {
  if (daysUntil > 1) return `za ${daysUntil} dni`;
  if (daysUntil === 1) return "jutro";
  if (daysUntil === 0) return "dziś";
  const overdue = Math.abs(daysUntil);
  return `${overdue} ${overdue === 1 ? "dzień" : "dni"} temu`;
}

function getProductionBadgeMeta(
  earliestTargetDate: string | undefined,
  hasStages: boolean,
  isDone: boolean,
  stage?: DashboardStageBrief,
  linkedStages?: DashboardLinkedStageSummary[],
  timingKind: DashboardTimingKind = "production"
): {
  label: string;
  hasDate: boolean;
  isDone: boolean;
  timingKind: DashboardTimingKind;
  stage?: { name: string; color: string };
  extraStagesCount: number;
  color: string;
  bg: string;
  border: string;
  title: string;
} | null {
  const daysUntilTarget = earliestTargetDate ? getDaysUntilDate(earliestTargetDate) : null;
  let color = "var(--text-muted)";
  let bg = "rgba(255, 255, 255, 0.04)";
  let border = "var(--overlay-border)";

  const extraStagesCount =
    linkedStages && stage
      ? Math.max(0, linkedStages.filter((s) => s._id !== stage._id).length)
      : 0;

  const buildStagesBreakdownTitle = (baseTitle: string): string => {
    if (!linkedStages || linkedStages.length <= 1) return baseTitle;
    const lines = linkedStages.map((s) => {
      const sKind: DashboardTimingKind = s.timingKind ?? "production";
      const sDate = sKind === "delivery" ? s.deliveryDate : s.productionStartDate;
      const d = sDate ? getDaysUntilDate(sDate) : null;
      const prefix = sKind === "delivery" ? "Odbiór" : "Produkcja";
      const dateStr = sDate
        ? `${prefix} ${formatFullDatePl(sDate)}${d !== null ? ` (${formatRelativeCountdownLabel(d)})` : ""}`
        : "brak daty prod./odb.";
      return `• ${s.name} (${s.pendingItemsCount}/${s.totalItemsCount} poz. do odbioru): ${dateStr}`;
    });
    return `${baseTitle}\nPowiązane etapy:\n${lines.join("\n")}`;
  };

  if (daysUntilTarget !== null && earliestTargetDate) {
    const label = formatRelativeCountdownLabel(daysUntilTarget);

    if (!isDone) {
      if (daysUntilTarget < 0) {
        // Po terminie -> czerwony
        color = "var(--tone-danger)";
        bg = "var(--tone-danger-bg)";
        border = "var(--tone-danger-border)";
      } else if (daysUntilTarget <= 3) {
        // dziś, jutro, 2–3 dni -> pomarańczowy
        color = "var(--tone-orange)";
        bg = "var(--tone-orange-bg)";
        border = "var(--tone-orange-border)";
      } else if (daysUntilTarget <= 10) {
        // 4–10 dni -> żółty
        color = "var(--tone-warning)";
        bg = "var(--tone-warning-bg)";
        border = "var(--tone-warning-border)";
      } else {
        // > 10 dni -> zielony
        color = "var(--tone-success)";
        bg = "var(--tone-success-bg)";
        border = "var(--tone-success-border)";
      }
    }

    const kindLabel = timingKind === "delivery" ? "Odbiór" : "Start produkcji";
    const baseTitle = stage
      ? `Etap: ${stage.name} · ${kindLabel}: ${formatFullDatePl(earliestTargetDate)}`
      : `${kindLabel}: ${formatFullDatePl(earliestTargetDate)}`;

    return {
      label,
      hasDate: true,
      isDone,
      timingKind,
      ...(stage ? { stage: { name: stage.name, color: stage.color } } : {}),
      extraStagesCount,
      color,
      bg,
      border,
      title: buildStagesBreakdownTitle(baseTitle),
    };
  }

  if (!isDone || hasStages || Boolean(stage)) {
    const baseTitle = stage
      ? `Etap „${stage.name}” nie ma jeszcze zaplanowanej daty produkcji ani odbioru (bez montażu) w harmonogramie etapów`
      : hasStages
        ? "Zlecenie ani przypisane etapy nie mają jeszcze zaplanowanej daty produkcji ani odbioru (bez montażu) w harmonogramie"
        : "Zlecenie nie ma jeszcze zaplanowanej daty produkcji ani odbioru (bez montażu) w harmonogramie";

    return {
      label: "nie zaplanowano",
      hasDate: false,
      isDone,
      timingKind,
      ...(stage ? { stage: { name: stage.name, color: stage.color } } : {}),
      extraStagesCount,
      color,
      bg,
      border,
      title: buildStagesBreakdownTitle(baseTitle),
    };
  }

  return null;
}

function ProductionTimingBadge({
  meta,
}: {
  meta: NonNullable<ReturnType<typeof getProductionBadgeMeta>>;
}) {
  const isDelivery = meta.timingKind === "delivery";
  const phaseMeta = isDelivery
    ? {
        label: "Odbiór",
        Icon: Truck,
        color: meta.isDone ? "var(--text-muted)" : "var(--tone-info)",
        bg: meta.isDone ? "var(--overlay-subtle)" : "var(--tone-info-bg)",
        border: meta.isDone ? "var(--border-default)" : "var(--tone-info-border)",
      }
    : {
        label: "Produkcja",
        Icon: Factory,
        color: meta.isDone ? "var(--text-muted)" : "var(--tone-orange)",
        bg: meta.isDone ? "var(--overlay-subtle)" : "var(--tone-orange-bg)",
        border: meta.isDone ? "var(--border-default)" : "var(--tone-orange-border)",
      };
  const PhaseIcon = phaseMeta.Icon;

  return (
    <span
      title={meta.title}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        padding: meta.hasDate ? "2px 4px 2px 7px" : "2px 8px",
        borderRadius: 6,
        fontSize: 11,
        fontWeight: 600,
        color: meta.hasDate ? "var(--text-secondary)" : meta.color,
        background: meta.hasDate ? "var(--overlay-subtle)" : meta.bg,
        border: meta.hasDate ? "1px solid var(--overlay-border)" : `1px solid ${meta.border}`,
        whiteSpace: "nowrap",
      }}
    >
      {meta.stage && (
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            color: meta.isDone ? "var(--text-muted)" : "var(--text-primary)",
            paddingRight: 2,
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: meta.stage.color,
              flexShrink: 0,
            }}
          />
          <span>{meta.stage.name}</span>
        </span>
      )}

      {meta.hasDate ? (
        <>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "1px 6px",
              borderRadius: 4,
              fontSize: 10.5,
              fontWeight: 600,
              color: phaseMeta.color,
              background: phaseMeta.bg,
              border: `1px solid ${phaseMeta.border}`,
            }}
          >
            <PhaseIcon size={10} style={{ flexShrink: 0 }} />
            <span>{phaseMeta.label}</span>
          </span>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "1px 6px",
              borderRadius: 4,
              color: meta.color,
              background: meta.bg,
              border: `1px solid ${meta.border}`,
            }}
          >
            <Clock size={10} style={{ flexShrink: 0 }} />
            <span>{meta.label}</span>
          </span>
        </>
      ) : (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <Clock size={11} style={{ flexShrink: 0 }} />
          <span>{meta.label}</span>
        </span>
      )}

      {meta.extraStagesCount > 0 && (
        <span
          style={{
            opacity: 0.72,
            fontSize: 10,
            paddingRight: 2,
          }}
        >
          +{meta.extraStagesCount}
        </span>
      )}
    </span>
  );
}

export function OrdersMaterialDashboardCard() {
  const groups = useQuery(api.orderMaterialOrders.listForDashboard, {});
  const orderCategories = useQuery(api.orderCategories.list, {});
  const updateExpectedPickupDateMut = useMutation(
    api.orderMaterialOrders.updateExpectedPickupDate
  );
  const toggleOrderPickedUpMut = useMutation(api.orderMaterialOrders.toggleOrderPickedUp);
  const updateStatusMut = useMutation(api.orderMaterialOrders.updateStatus);
  const toggleItemPickedUpMut = useMutation(api.orderMaterialOrders.toggleItemPickedUp);

  const [pickupFilter, setPickupFilter] = useState<PickupFilter>("pending");
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});
  const [editingDateForId, setEditingDateForId] = useState<Id<"orderMaterialOrders"> | null>(null);
  const [draftDate, setDraftDate] = useState<string>("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [hoveredRowId, setHoveredRowId] = useState<string | null>(null);

  const groupsList = useMemo(() => groups ?? [], [groups]);

  const categoryColorMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const cat of orderCategories ?? []) {
      if (cat.color) {
        map.set(cat.nameNormalized, cat.color);
      }
    }
    return map;
  }, [orderCategories]);

  const pickupCounts = useMemo(() => {
    const counts = {
      total: 0,
      pending: 0,
      oczekuje: 0,
      zamowione: 0,
      potwierdzone: 0,
      czesciowo: 0,
      odebrane: 0,
    };
    for (const g of groupsList) {
      for (const mo of g.materialOrders) {
        counts.total += 1;
        counts[mo.pickupStatus] += 1;
        if (mo.pickupStatus !== "odebrane") {
          counts.pending += 1;
        }
      }
    }
    return counts;
  }, [groupsList]);

  const filteredGroups = useMemo(() => {
    return groupsList
      .map((g) => {
        const visibleOrders = g.materialOrders.filter((mo) => {
          if (pickupFilter === "pending") return mo.pickupStatus !== "odebrane";
          return mo.pickupStatus === "odebrane";
        });
        return {
          ...g,
          visibleOrders,
        };
      })
      .filter((g) => g.visibleOrders.length > 0);
  }, [groupsList, pickupFilter]);

  const visibleOrdersCount = useMemo(
    () => filteredGroups.reduce((acc, g) => acc + g.visibleOrders.length, 0),
    [filteredGroups]
  );

  const allVisibleExpanded =
    filteredGroups.length > 0 &&
    filteredGroups.every((g) => Boolean(expandedOrderIds[g._id]));

  function toggleGroupExpand(orderId: string) {
    setExpandedOrderIds((prev) => ({
      ...prev,
      [orderId]: !prev[orderId],
    }));
  }

  function toggleExpandAll() {
    if (allVisibleExpanded) {
      setExpandedOrderIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const g of filteredGroups) {
        next[g._id] = true;
      }
      setExpandedOrderIds(next);
    }
  }

  function openDateEditor(
    matOrderId: Id<"orderMaterialOrders">,
    currentExpectedDate?: string
  ) {
    setEditingDateForId(matOrderId);
    setDraftDate(currentExpectedDate || todayIso());
  }

  async function handleSaveExpectedDate(
    matOrderId: Id<"orderMaterialOrders">,
    nextDate: string | null
  ) {
    setBusyId(matOrderId);
    try {
      await updateExpectedPickupDateMut({
        id: matOrderId,
        expectedPickupDate: nextDate,
      });
      toast.success(
        nextDate
          ? `Przewidywany odbiór: ${formatFullDatePl(nextDate)}`
          : "Wyczyszczono datę przewidywanego odbioru"
      );
      setEditingDateForId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu daty odbioru");
    } finally {
      setBusyId(null);
    }
  }

  async function handleStatusChange(
    matOrderId: Id<"orderMaterialOrders">,
    materialName: string,
    nextStatus: MaterialOrderEditableStatus
  ) {
    setBusyId(matOrderId);
    try {
      await updateStatusMut({ id: matOrderId, status: nextStatus });
      toast.success(
        `Zmieniono status (${materialName}): ${MATERIAL_ORDER_PICKUP_STATUS_META[nextStatus].label}`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd aktualizacji statusu");
    } finally {
      setBusyId(null);
    }
  }

  async function handleTogglePickedUp(
    matOrderId: Id<"orderMaterialOrders">,
    materialName: string,
    nextVal: boolean
  ) {
    setBusyId(matOrderId);
    try {
      await toggleOrderPickedUpMut({ id: matOrderId, pickedUp: nextVal });
      toast.success(
        nextVal
          ? `Potwierdzono odbiór: ${materialName}`
          : `Cofnięto odbiór: ${materialName}`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd aktualizacji odbioru");
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleItemPickedUp(
    matOrderId: Id<"orderMaterialOrders">,
    lp: number,
    currentlyPicked: boolean
  ) {
    const key = `${matOrderId}:${lp}`;
    setBusyId(key);
    try {
      await toggleItemPickedUpMut({ id: matOrderId, lp });
      toast.success(
        currentlyPicked
          ? `Cofnięto odbiór pozycji Lp. ${lp}`
          : `Odebrano pozycję Lp. ${lp}`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd aktualizacji pozycji");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      style={{
        width: "100%",
        background: "var(--bg-surface)",
        border: "1px solid var(--overlay-border)",
        borderRadius: 10,
        overflow: "hidden",
      }}
    >
      {/* Minimal Header (NO search input per AGENTS.md rule) */}
      <div
        style={{
          padding: "12px 16px",
          borderBottom: "1px solid var(--overlay-border)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: "#38bdf8",
              }}
            />
            <span
              style={{
                fontSize: 13.5,
                fontWeight: 600,
                color: "var(--text-primary)",
                letterSpacing: "-0.01em",
              }}
            >
              Zamówienia ze zleceń
            </span>
            <span style={{ fontSize: 12, color: "var(--text-dim)" }}>{visibleOrdersCount}</span>
          </div>

          {/* Segmented Pickup Status Filter */}
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 2,
              padding: 3,
              borderRadius: 8,
              background: "var(--bg-elevated)",
              border: "1px solid var(--border-default)",
            }}
          >
            {(
              [
                {
                  id: "pending",
                  label: "Zamówione",
                  count: pickupCounts.pending,
                  dotColor: MATERIAL_ORDER_PICKUP_STATUS_META.zamowione.color,
                },
                {
                  id: "odebrane",
                  label: MATERIAL_ORDER_PICKUP_STATUS_META.odebrane.label,
                  count: pickupCounts.odebrane,
                  dotColor: MATERIAL_ORDER_PICKUP_STATUS_META.odebrane.color,
                },
              ] as Array<{
                id: PickupFilter;
                label: string;
                count: number;
                dotColor?: string;
                dividerBefore?: boolean;
              }>
            ).map((tab) => {
              const active = pickupFilter === tab.id;
              const isEmpty = tab.count === 0 && !active;
              return (
                <React.Fragment key={tab.id}>
                  {tab.dividerBefore && (
                    <span
                      aria-hidden="true"
                      style={{
                        width: 1,
                        height: 14,
                        background: "var(--border-default)",
                        margin: "0 3px",
                      }}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setPickupFilter(tab.id)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "3px 9px",
                      borderRadius: 6,
                      border: active ? "1px solid var(--border-default)" : "1px solid transparent",
                      fontSize: 11.5,
                      fontWeight: active ? 600 : 500,
                      cursor: "pointer",
                      background: active ? "var(--bg-surface)" : "transparent",
                      color: active ? "var(--text-primary)" : "var(--text-muted)",
                      boxShadow: active ? "var(--shadow-pill)" : "none",
                      opacity: isEmpty ? 0.55 : 1,
                      transition: "background 0.12s, color 0.12s, opacity 0.12s",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {tab.dotColor && (
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: "50%",
                          background: tab.dotColor,
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <span>{tab.label}</span>
                    <span
                      style={{
                        opacity: active ? 0.75 : 0.65,
                        fontSize: 10.5,
                        fontFamily: "var(--mono)",
                      }}
                    >
                      {tab.count}
                    </span>
                  </button>
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {filteredGroups.length > 0 && (
          <button
            type="button"
            onClick={toggleExpandAll}
            title={allVisibleExpanded ? "Zwiń wszystkie zlecenia" : "Rozwiń wszystkie zlecenia"}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              padding: "3px 8px",
              borderRadius: 6,
              border: "1px solid var(--overlay-border)",
              background: "var(--overlay-subtle)",
              color: "var(--text-muted)",
              fontSize: 11,
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            {allVisibleExpanded ? (
              <>
                <ChevronsDownUp size={12} />
                Zwiń
              </>
            ) : (
              <>
                <ChevronsUpDown size={12} />
                Rozwiń
              </>
            )}
          </button>
        )}
      </div>

      {/* Body: Orders Grouped by Zlecenie */}
      {groups === undefined ? (
        <div
          style={{
            padding: "28px 16px",
            textAlign: "center",
            color: "var(--text-dim)",
            fontSize: 12.5,
          }}
        >
          Ładowanie zamówień…
        </div>
      ) : filteredGroups.length === 0 ? (
        <div
          style={{
            padding: "28px 16px",
            textAlign: "center",
            color: "var(--text-dim)",
            fontSize: 12.5,
          }}
        >
          {groupsList.length === 0
            ? "Brak zamówień przypisanych do aktywnych zleceń."
            : "Brak zamówień spełniających wybrany filtr."}
        </div>
      ) : (
        <div>
          {/* Column Header Strip */}
          <div
            style={{
              padding: "6px 16px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              background: "var(--table-header-bg)",
              borderBottom: "1px solid var(--border-default)",
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: "0.05em",
              textTransform: "uppercase",
              color: "var(--text-muted)",
            }}
          >
            <div style={{ flex: 1, minWidth: 0, paddingLeft: 22 }}>Zlecenie</div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
              <div style={{ width: 185 }}>Kategoria</div>
              <div style={{ width: 170 }}>Dostawa materiału</div>
              <div style={{ width: 210 }}>Harmonogram (start)</div>
              <div style={{ width: 92, textAlign: "right" }}>Odebrano</div>
            </div>
          </div>

          {filteredGroups.map((group, groupIdx) => {
            const isExpanded = Boolean(expandedOrderIds[group._id]);
            const allGroupPicked = group.pickedOrdersCount === group.totalOrdersCount;
            const progressPct =
              group.totalOrdersCount > 0
                ? Math.round((group.pickedOrdersCount / group.totalOrdersCount) * 100)
                : 0;

            const visiblePendingOrders = group.visibleOrders.filter(
              (m) => m.pickupStatus !== "odebrane"
            );
            const activeGroupOrders =
              visiblePendingOrders.length > 0 ? visiblePendingOrders : group.visibleOrders;
            const isVisibleGroupDone = visiblePendingOrders.length === 0;

            const activeGroupWithDates = [...activeGroupOrders]
              .filter(
                (m): m is typeof m & { nearestProductionStartDate: string } =>
                  Boolean(m.nearestProductionStartDate)
              )
              .sort((a, b) => {
                if (a.nearestProductionStartDate !== b.nearestProductionStartDate) {
                  return a.nearestProductionStartDate.localeCompare(
                    b.nearestProductionStartDate
                  );
                }
                const aHasStage = Boolean(a.nearestProductionStage);
                const bHasStage = Boolean(b.nearestProductionStage);
                if (aHasStage !== bHasStage) return aHasStage ? -1 : 1;
                return 0;
              });

            const effectiveGroupProdDate =
              activeGroupWithDates.length > 0
                ? activeGroupWithDates[0]!.nearestProductionStartDate
                : undefined;
            const effectiveGroupTimingKind: DashboardTimingKind =
              activeGroupWithDates.length > 0
                ? (activeGroupWithDates[0]!.nearestTimingKind ?? "production")
                : "production";
            const effectiveGroupProdStage =
              activeGroupWithDates.length > 0
                ? activeGroupWithDates[0]!.nearestProductionStage
                : activeGroupOrders.find((m) => m.nearestProductionStage)
                    ?.nearestProductionStage;

            const mergedGroupStagesMap = new Map<string, DashboardLinkedStageSummary>();
            for (const m of activeGroupOrders) {
              for (const ls of m.linkedStages ?? []) {
                const key = String(ls._id);
                const prev = mergedGroupStagesMap.get(key);
                if (!prev) {
                  mergedGroupStagesMap.set(key, { ...ls });
                } else {
                  mergedGroupStagesMap.set(key, {
                    ...prev,
                    totalItemsCount: prev.totalItemsCount + ls.totalItemsCount,
                    pendingItemsCount: prev.pendingItemsCount + ls.pendingItemsCount,
                  });
                }
              }
            }
            const mergedGroupStages = Array.from(mergedGroupStagesMap.values()).sort(
              (a, b) => a.order - b.order
            );

            const groupStageBadges = (() => {
              if (mergedGroupStages.length > 0) {
                const relevantStages = isVisibleGroupDone
                  ? mergedGroupStages
                  : mergedGroupStages.filter((s) => s.pendingItemsCount > 0);
                const list = relevantStages.length > 0 ? relevantStages : mergedGroupStages;
                return [...list]
                  .sort((a, b) => {
                    const aKind: DashboardTimingKind = a.timingKind ?? "production";
                    const bKind: DashboardTimingKind = b.timingKind ?? "production";
                    const aDate = aKind === "delivery" ? a.deliveryDate : a.productionStartDate;
                    const bDate = bKind === "delivery" ? b.deliveryDate : b.productionStartDate;
                    if (Boolean(aDate) !== Boolean(bDate)) return aDate ? -1 : 1;
                    if (aDate && bDate && aDate !== bDate) return aDate.localeCompare(bDate);
                    return a.order - b.order;
                  })
                  .map((ls) => {
                    const lsKind: DashboardTimingKind = ls.timingKind ?? "production";
                    const lsDate = lsKind === "delivery" ? ls.deliveryDate : ls.productionStartDate;
                    return getProductionBadgeMeta(
                      lsDate,
                      group.hasStages,
                      isVisibleGroupDone,
                      ls,
                      undefined,
                      lsKind
                    );
                  })
                  .filter((m): m is NonNullable<typeof m> => Boolean(m));
              }
              const fallbackMeta = getProductionBadgeMeta(
                effectiveGroupProdDate,
                group.hasStages,
                isVisibleGroupDone,
                effectiveGroupProdStage,
                mergedGroupStages,
                effectiveGroupTimingKind
              );
              return fallbackMeta ? [fallbackMeta] : [];
            })();

            const earliestPickupTone = group.earliestPendingPickupDate
              ? getPickupDateTone(group.earliestPendingPickupDate, false)
              : null;

            return (
              <div
                key={group._id}
                style={{
                  borderTop:
                    groupIdx === 0 ? "none" : "1px solid var(--border-subtle)",
                }}
              >
                {/* Zlecenie Group Row */}
                <div
                  onClick={() => toggleGroupExpand(group._id)}
                  style={{
                    padding: "10px 16px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    background: isExpanded ? "var(--overlay-subtle)" : "transparent",
                    cursor: "pointer",
                    userSelect: "none",
                    transition: "background 0.12s",
                    flexWrap: "wrap",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      minWidth: 0,
                      flex: 1,
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        color: "var(--text-dim)",
                        flexShrink: 0,
                      }}
                    >
                      {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </span>
                    <Link
                      href={`/admin/zlecenia/${group._id}?tab=zamowienia`}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 12,
                        fontWeight: 600,
                        color: "var(--text-muted)",
                        textDecoration: "none",
                        flexShrink: 0,
                      }}
                      title="Otwórz zakładkę Zamówienia w zleceniu"
                    >
                      {group.orderNumber}
                    </Link>
                    <Link
                      href={`/admin/zlecenia/${group._id}`}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        color: allGroupPicked ? "var(--text-muted)" : "var(--text-primary)",
                        textDecoration: "none",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {group.clientName}
                    </Link>
                    {group.customLabel && (
                      <span
                        style={{
                          padding: "1px 6px",
                          borderRadius: 4,
                          fontSize: 10.5,
                          color: "var(--text-muted)",
                          background: "var(--overlay-subtle)",
                          border: "1px solid var(--overlay-border)",
                          whiteSpace: "nowrap",
                          flexShrink: 0,
                        }}
                      >
                        {group.customLabel}
                      </span>
                    )}
                  </div>

                  {/* Right Summary: Aligned Columns (Kategoria | Dostawa materiału | Harmonogram | Odebrano) */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 12,
                      flexShrink: 0,
                      flexWrap: "wrap",
                    }}
                  >
                    {/* Col 0: Kategoria zamówienia */}
                    <div
                      style={{
                        width: 185,
                        display: "flex",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 4,
                      }}
                    >
                      {(() => {
                        const catCounts = new Map<string, number>();
                        for (const mo of group.visibleOrders) {
                          const label = mo.materialName.trim();
                          if (!label) continue;
                          catCounts.set(label, (catCounts.get(label) ?? 0) + 1);
                        }
                        if (catCounts.size === 0) {
                          return (
                            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                              — brak kategorii
                            </span>
                          );
                        }
                        return Array.from(catCounts.entries()).map(([catName, count]) => {
                          const catColor = categoryColorMap.get(catName.toLowerCase());
                          return (
                            <span
                              key={catName}
                              title={count > 1 ? `${catName} (${count} zamówienia)` : catName}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                padding: "2px 7px",
                                borderRadius: 5,
                                fontSize: 10.5,
                                fontWeight: 600,
                                color: catColor ?? "var(--text-secondary)",
                                background: catColor ? `${catColor}1f` : "var(--overlay-subtle)",
                                border: `1px solid ${catColor ? `${catColor}44` : "var(--overlay-border)"}`,
                                whiteSpace: "nowrap",
                                maxWidth: "100%",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                              }}
                            >
                              {catColor && (
                                <span
                                  style={{
                                    width: 5,
                                    height: 5,
                                    borderRadius: "50%",
                                    background: catColor,
                                    flexShrink: 0,
                                  }}
                                />
                              )}
                              <span
                                style={{
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {catName}
                              </span>
                              {count > 1 && (
                                <span
                                  style={{
                                    opacity: 0.75,
                                    fontFamily: "var(--mono)",
                                    fontSize: 10,
                                  }}
                                >
                                  ×{count}
                                </span>
                              )}
                            </span>
                          );
                        });
                      })()}
                    </div>

                    {/* Col 1: Dostawa materiału */}
                    <div style={{ width: 170, display: "flex", alignItems: "center" }}>
                      {group.earliestPendingPickupDate && earliestPickupTone ? (
                        <span
                          title={`Najbliższa przewidywana dostawa / odbiór materiału: ${formatFullDatePl(
                            group.earliestPendingPickupDate
                          )}`}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "2px 8px",
                            borderRadius: 6,
                            fontSize: 11,
                            fontWeight: 600,
                            color: earliestPickupTone.color,
                            background: earliestPickupTone.bg,
                            border: `1px solid ${earliestPickupTone.border}`,
                            whiteSpace: "nowrap",
                          }}
                        >
                          <Calendar size={11} style={{ flexShrink: 0 }} />
                          {formatShortDatePl(group.earliestPendingPickupDate)}
                          {earliestPickupTone.shortRelative
                            ? ` (${earliestPickupTone.shortRelative})`
                            : ""}
                        </span>
                      ) : (
                        <span
                          title="Brak ustawionej daty dostawy / odbioru materiału"
                          style={{
                            fontSize: 11,
                            color: "var(--text-dim)",
                          }}
                        >
                          — brak daty
                        </span>
                      )}
                    </div>

                    {/* Col 2: Harmonogram (start produkcji / odbioru) */}
                    <div
                      style={{
                        width: 210,
                        display: "flex",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 4,
                      }}
                    >
                      {groupStageBadges.length > 0 ? (
                        groupStageBadges.map((badge, idx) =>
                          badge.hasDate ? (
                            <ProductionTimingBadge
                              key={`${badge.stage?.name ?? "fallback"}-${idx}`}
                              meta={badge}
                            />
                          ) : (
                            <span
                              key={`${badge.stage?.name ?? "fallback"}-${idx}`}
                              title={badge.title}
                              style={{
                                fontSize: 11,
                                color: "var(--text-dim)",
                              }}
                            >
                              — nie zaplanowano
                            </span>
                          )
                        )
                      ) : (
                        <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                          — nie zaplanowano
                        </span>
                      )}
                    </div>

                    {/* Col 3: Odebrano */}
                    <div
                      title={`Odebrane zamówienia: ${group.pickedOrdersCount} z ${group.totalOrdersCount} (${progressPct}%)`}
                      style={{
                        width: 92,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "flex-end",
                        gap: 7,
                        flexShrink: 0,
                      }}
                    >
                      <div
                        style={{
                          width: 56,
                          height: 5,
                          borderRadius: 999,
                          background: "var(--bg-progress-track)",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${progressPct}%`,
                            height: "100%",
                            borderRadius: 999,
                            background: allGroupPicked
                              ? "var(--tone-success-strong)"
                              : "var(--tone-info-strong)",
                            transition: "width 0.2s ease",
                          }}
                        />
                      </div>
                      <span
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 11,
                          fontWeight: 600,
                          color: allGroupPicked ? "#34d399" : "var(--text-muted)",
                          minWidth: 28,
                          textAlign: "right",
                        }}
                      >
                        {group.pickedOrdersCount}/{group.totalOrdersCount}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Expanded Material Orders List */}
                {isExpanded && (
                  <div>
                    {group.visibleOrders.map((mo) => {
                      const isEditingDate = editingDateForId === mo._id;
                      const isBusy = busyId === mo._id;
                      const isHovered = hoveredRowId === mo._id;
                      const isDone = mo.pickupStatus === "odebrane";
                      const pickupMeta = MATERIAL_ORDER_PICKUP_STATUS_META[mo.pickupStatus];
                      const dateTone = getPickupDateTone(mo.expectedPickupDate, isDone);
                      const moProdMeta = getProductionBadgeMeta(
                        mo.nearestProductionStartDate,
                        group.hasStages,
                        isDone,
                        mo.nearestProductionStage,
                        mo.linkedStages,
                        mo.nearestTimingKind ?? "production"
                      );

                      const barColor =
                        mo.pickupStatus === "odebrane"
                          ? "rgba(52, 211, 153, 0.55)"
                          : mo.pickupStatus === "czesciowo"
                            ? "rgba(251, 191, 36, 0.75)"
                            : mo.pickupStatus === "potwierdzone"
                              ? "rgba(167, 139, 250, 0.75)"
                              : mo.pickupStatus === "zamowione"
                                ? "rgba(96, 165, 250, 0.75)"
                                : "rgba(56, 189, 248, 0.65)";

                      return (
                        <div
                          key={mo._id}
                          onMouseEnter={() => setHoveredRowId(mo._id)}
                          onMouseLeave={() =>
                            setHoveredRowId((prev) => (prev === mo._id ? null : prev))
                          }
                          style={{
                            borderTop: "1px solid var(--overlay-border)",
                            background: isHovered
                              ? "rgba(255, 255, 255, 0.02)"
                              : "transparent",
                            transition: "background 0.12s",
                          }}
                        >
                          <div
                            style={{
                              padding: "10px 16px 10px 24px",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 12,
                              flexWrap: "wrap",
                            }}
                          >
                            {/* Left: Material / Category + Supplier + Order Number */}
                            <div
                              style={{
                                display: "flex",
                                alignItems: "stretch",
                                gap: 10,
                                minWidth: 210,
                                flex: "1 1 240px",
                              }}
                            >
                              <span
                                style={{
                                  width: 3,
                                  minHeight: 32,
                                  borderRadius: 2,
                                  background: barColor,
                                  flexShrink: 0,
                                }}
                              />
                              <div
                                style={{
                                  display: "flex",
                                  flexDirection: "column",
                                  justifyContent: "center",
                                  gap: 3,
                                  minWidth: 0,
                                }}
                              >
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 6,
                                    flexWrap: "wrap",
                                  }}
                                >
                                  <Link
                                    href={`/admin/zlecenia/${group._id}?tab=zamowienia`}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 4,
                                      fontSize: 12.5,
                                      fontWeight: 600,
                                      color: isDone ? "var(--text-muted)" : "var(--text-primary)",
                                      textDecoration: isDone ? "line-through" : "none",
                                    }}
                                    title="Przejdź do zamówienia w zleceniu"
                                  >
                                    <Package
                                      size={12}
                                      style={{ opacity: 0.65, flexShrink: 0 }}
                                    />
                                    <span>{mo.materialName}</span>
                                    <ArrowUpRight size={11} style={{ opacity: 0.45 }} />
                                  </Link>
                                  {mo.thicknessLabel && (
                                    <span
                                      style={{
                                        fontFamily: "var(--mono)",
                                        fontSize: 11,
                                        color: "var(--text-muted)",
                                      }}
                                    >
                                      {mo.thicknessLabel}
                                    </span>
                                  )}
                                </div>
                                <div
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 6,
                                    flexWrap: "wrap",
                                    fontSize: 11.5,
                                    color: "var(--text-muted)",
                                  }}
                                >
                                  <span>{mo.supplierName}</span>
                                  <span style={{ opacity: 0.35 }}>·</span>
                                  <span
                                    style={{
                                      fontFamily: "var(--mono)",
                                      fontSize: 11,
                                      color: "var(--text-dim)",
                                    }}
                                  >
                                    {mo.orderNumber}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Right Controls: 0) Stage Production Timing (when no item rows), 1) Expected Pickup Date, 2) Pickup Status + Action */}
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                                flexWrap: "wrap",
                                flexShrink: 0,
                              }}
                            >
                              {moProdMeta &&
                                (!(mo.items && mo.items.length > 0) ||
                                  (mo.linkedStages?.length ?? 0) === 0) && (
                                  <ProductionTimingBadge meta={moProdMeta} />
                                )}

                              {/* 1. Przewidywana data odbioru */}
                              <button
                                type="button"
                                disabled={isBusy}
                                title={
                                  mo.expectedPickupDateSource === "supplier_email"
                                    ? mo.expectedPickupDateNote ||
                                      "Data wskazana przez dostawcę w odpowiedzi e-mail (kliknij, aby edytować)"
                                    : "Ustaw lub zmień przewidywaną datę odbioru"
                                }
                                onClick={() =>
                                  isEditingDate
                                    ? setEditingDateForId(null)
                                    : openDateEditor(mo._id, mo.expectedPickupDate)
                                }
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 6,
                                  padding: "4px 9px",
                                  borderRadius: 6,
                                  border: `1px solid ${
                                    isEditingDate
                                      ? "rgba(255, 255, 255, 0.22)"
                                      : dateTone.border
                                  }`,
                                  background: isEditingDate
                                    ? "rgba(255, 255, 255, 0.07)"
                                    : dateTone.bg,
                                  color: mo.expectedPickupDate ? dateTone.color : "var(--text-dim)",
                                  fontSize: 11.5,
                                  fontWeight: mo.expectedPickupDate ? 600 : 500,
                                  cursor: isBusy ? "not-allowed" : "pointer",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                <Calendar size={12} style={{ opacity: 0.8 }} />
                                {mo.expectedPickupDate ? (
                                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                                    <span>
                                      {formatFullDatePl(mo.expectedPickupDate)}
                                      {dateTone.shortRelative
                                        ? ` · ${dateTone.shortRelative}`
                                        : ""}
                                    </span>
                                    {mo.expectedPickupDateSource === "supplier_email" && (
                                      <span
                                        style={{
                                          padding: "0 5px",
                                          borderRadius: 4,
                                          background: "var(--tone-orange-bg)",
                                          border: "1px solid var(--tone-orange-border)",
                                          color: "var(--tone-orange)",
                                          fontSize: 10,
                                          fontWeight: 600,
                                        }}
                                      >
                                        od dostawcy
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span>Data odbioru</span>
                                )}
                              </button>

                              {/* 2. Status odbioru + Akcja potwierdzenia / cofnięcia */}
                              <MaterialOrderStatusSelect
                                status={mo.pickupStatus}
                                disabled={isBusy}
                                labelOverride={
                                  mo.pickupStatus === "czesciowo"
                                    ? `${pickupMeta.label} · ${mo.pickedPieces}/${mo.totalPieces}`
                                    : isDone && mo.pickedUpAt
                                      ? `${pickupMeta.label} · ${new Date(mo.pickedUpAt).toLocaleDateString(
                                          "pl-PL",
                                          {
                                            day: "2-digit",
                                            month: "2-digit",
                                          }
                                        )}`
                                      : pickupMeta.label
                                }
                                title={
                                  mo.totalItemsCount > 0 && mo.pickupStatus !== "odebrane"
                                    ? `Status: ${pickupMeta.label} (${mo.pickedPieces}/${mo.totalPieces} szt.)`
                                    : `Zmień status zamówienia (${pickupMeta.label})`
                                }
                                onChange={(nextStatus) =>
                                  void handleStatusChange(mo._id, mo.materialName, nextStatus)
                                }
                              />

                              {isDone ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  title="Cofnij potwierdzenie odbioru"
                                  onClick={() =>
                                    void handleTogglePickedUp(
                                      mo._id,
                                      mo.materialName,
                                      false
                                    )
                                  }
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    width: 26,
                                    height: 26,
                                    borderRadius: 6,
                                    border: "1px solid var(--overlay-border)",
                                    background: "transparent",
                                    color: "var(--text-dim)",
                                    cursor: isBusy ? "not-allowed" : "pointer",
                                  }}
                                >
                                  <RotateCcw size={12} />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void handleTogglePickedUp(mo._id, mo.materialName, true)
                                  }
                                  title="Potwierdź pełny odbiór zamówienia"
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 4,
                                    padding: "4px 9px",
                                    borderRadius: 6,
                                    border: "1px solid rgba(52, 211, 153, 0.3)",
                                    background: "rgba(16, 185, 129, 0.08)",
                                    color: "var(--tone-success)",
                                    fontSize: 11.5,
                                    fontWeight: 600,
                                    cursor: isBusy ? "not-allowed" : "pointer",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  <Check size={12} />
                                  <span>Odbierz</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Pozycje zamówienia (Lp., wymiary/opis, ilość, powiązany etap + timing, odbiór pozycji) */}
                          {mo.items && mo.items.length > 0 && (
                            <div
                              style={{
                                borderTop: "1px solid var(--overlay-border)",
                                background: "rgba(0, 0, 0, 0.14)",
                                padding: "4px 16px 6px 38px",
                                display: "flex",
                                flexDirection: "column",
                              }}
                            >
                              {mo.items.map((it, itIdx) => {
                                const isItemDone = it.pickupStatus === "odebrane";
                                const isItemBusy = busyId === `${mo._id}:${it.lp}`;
                                const dims =
                                  it.widthMm !== undefined && it.heightMm !== undefined
                                    ? `${it.widthMm} × ${it.heightMm} mm`
                                    : null;
                                const primaryLabel =
                                  it.description ||
                                  dims ||
                                  it.glassPosition ||
                                  "Pozycja";
                                const secondaryDims =
                                  it.description && dims ? dims : null;
                                const itemBadge = it.stage
                                  ? getProductionBadgeMeta(
                                      it.timingDate,
                                      group.hasStages,
                                      isItemDone,
                                      it.stage,
                                      undefined,
                                      it.timingKind ?? "production"
                                    )
                                  : null;

                                return (
                                  <div
                                    key={`${mo._id}-item-${it.lp}`}
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "space-between",
                                      gap: 10,
                                      padding: "5px 0",
                                      borderTop:
                                        itIdx === 0
                                          ? "none"
                                          : "1px solid rgba(255, 255, 255, 0.035)",
                                      flexWrap: "wrap",
                                    }}
                                  >
                                    <div
                                      style={{
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 8,
                                        minWidth: 180,
                                        flex: "1 1 220px",
                                      }}
                                    >
                                      <span
                                        style={{
                                          fontFamily: "var(--mono)",
                                          fontSize: 10.5,
                                          color: "var(--text-dim)",
                                          minWidth: 34,
                                          flexShrink: 0,
                                        }}
                                      >
                                        Lp. {it.lp}
                                      </span>
                                      <span
                                        style={{
                                          fontSize: 11.5,
                                          color: isItemDone ? "var(--text-muted)" : "var(--text-primary)",
                                          textDecoration: isItemDone
                                            ? "line-through"
                                            : "none",
                                        }}
                                      >
                                        {primaryLabel}
                                      </span>
                                      {secondaryDims && (
                                        <span
                                          style={{
                                            fontFamily: "var(--mono)",
                                            fontSize: 11,
                                            color: "var(--text-muted)",
                                          }}
                                        >
                                          {secondaryDims}
                                        </span>
                                      )}
                                      {it.glassPosition &&
                                        it.glassPosition !== primaryLabel && (
                                          <span
                                            style={{
                                              fontFamily: "var(--mono)",
                                              fontSize: 10.5,
                                              color: "var(--text-dim)",
                                            }}
                                          >
                                            {it.glassPosition}
                                          </span>
                                        )}
                                    </div>

                                    <div
                                      style={{
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 8,
                                        flexShrink: 0,
                                        flexWrap: "wrap",
                                      }}
                                    >
                                      <span
                                        style={{
                                          fontFamily: "var(--mono)",
                                          fontSize: 11,
                                          color: "var(--text-muted)",
                                          minWidth: 46,
                                          textAlign: "right",
                                        }}
                                      >
                                        {it.quantity} {it.unit || "szt."}
                                      </span>

                                      {itemBadge ? (
                                        <ProductionTimingBadge meta={itemBadge} />
                                      ) : (
                                        <span
                                          title="Pozycja nie jest jeszcze powiązana z żadnym etapem produkcji"
                                          style={{
                                            display: "inline-flex",
                                            alignItems: "center",
                                            gap: 4,
                                            padding: "2px 8px",
                                            borderRadius: 6,
                                            fontSize: 10.5,
                                            color: "var(--text-dim)",
                                            background: "rgba(255, 255, 255, 0.025)",
                                            border: "1px solid var(--overlay-border)",
                                            whiteSpace: "nowrap",
                                          }}
                                        >
                                          Nieprzypisane
                                        </span>
                                      )}

                                      <button
                                        type="button"
                                        disabled={isItemBusy || isBusy}
                                        onClick={() =>
                                          void handleToggleItemPickedUp(
                                            mo._id,
                                            it.lp,
                                            isItemDone
                                          )
                                        }
                                        title={
                                          isItemDone
                                            ? `Cofnij odbiór pozycji Lp. ${it.lp}`
                                            : `Oznacz pozycję Lp. ${it.lp} jako odebraną`
                                        }
                                        style={{
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: 4,
                                          padding: "2px 8px",
                                          borderRadius: 5,
                                          border: isItemDone
                                            ? "1px solid var(--tone-success-border)"
                                            : it.pickupStatus === "czesciowo"
                                              ? "1px solid var(--tone-warning-border)"
                                              : "1px solid var(--border-hover)",
                                          background: isItemDone
                                            ? "var(--tone-success-bg)"
                                            : it.pickupStatus === "czesciowo"
                                              ? "var(--tone-warning-bg)"
                                              : "var(--bg-elevated)",
                                          color: isItemDone
                                            ? "var(--tone-success)"
                                            : it.pickupStatus === "czesciowo"
                                              ? "var(--tone-warning)"
                                              : "var(--text-primary)",
                                          fontSize: 11,
                                          fontWeight: 600,
                                          cursor:
                                            isItemBusy || isBusy
                                              ? "not-allowed"
                                              : "pointer",
                                          whiteSpace: "nowrap",
                                        }}
                                      >
                                        <Check
                                          size={10}
                                          style={{ opacity: isItemDone ? 1 : 0.45 }}
                                        />
                                        <span>
                                          {isItemDone
                                            ? "Odebrano"
                                            : it.pickupStatus === "czesciowo"
                                              ? `${it.pickedQuantity}/${it.quantity}`
                                              : "Odbierz"}
                                        </span>
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Inline Expected Pickup Date Editor */}
                          {isEditingDate && (
                            <div
                              style={{
                                padding: "8px 16px 12px 37px",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "flex-end",
                                gap: 8,
                                flexWrap: "wrap",
                                background: "rgba(255, 255, 255, 0.015)",
                              }}
                            >
                              <label
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 6,
                                  fontSize: 11.5,
                                  color: "var(--text-muted)",
                                }}
                              >
                                <span>Przewidywany odbiór:</span>
                                <input
                                  type="date"
                                  value={draftDate}
                                  onClick={(e) => {
                                    try {
                                      (e.currentTarget as HTMLInputElement).showPicker?.();
                                    } catch {}
                                  }}
                                  onChange={(e) => setDraftDate(e.target.value)}
                                  style={{
                                    background: "var(--bg-base)",
                                    border: "1px solid var(--overlay-border)",
                                    color: "var(--text-primary)",
                                    borderRadius: 5,
                                    padding: "3px 8px",
                                    fontSize: 12,
                                    cursor: "pointer",
                                  }}
                                />
                              </label>

                              <button
                                type="button"
                                disabled={isBusy || !draftDate}
                                onClick={() =>
                                  void handleSaveExpectedDate(mo._id, draftDate || null)
                                }
                                style={{
                                  padding: "4px 10px",
                                  borderRadius: 5,
                                  border: "1px solid var(--overlay-border)",
                                  background: "var(--text-primary)",
                                  color: "var(--bg-base)",
                                  fontSize: 11.5,
                                  fontWeight: 600,
                                  cursor: isBusy ? "not-allowed" : "pointer",
                                }}
                              >
                                Zapisz
                              </button>

                              {mo.expectedPickupDate && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleSaveExpectedDate(mo._id, null)}
                                  style={{
                                    padding: "4px 9px",
                                    borderRadius: 5,
                                    border: "1px solid rgba(248, 113, 113, 0.25)",
                                    background: "rgba(239, 68, 68, 0.08)",
                                    color: "var(--tone-danger)",
                                    fontSize: 11.5,
                                    fontWeight: 500,
                                    cursor: isBusy ? "not-allowed" : "pointer",
                                  }}
                                >
                                  Wyczyść
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={isBusy}
                                title="Anuluj"
                                onClick={() => setEditingDateForId(null)}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  width: 24,
                                  height: 24,
                                  borderRadius: 5,
                                  border: "none",
                                  background: "transparent",
                                  color: "var(--text-muted)",
                                  cursor: "pointer",
                                }}
                              >
                                <X size={14} />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
