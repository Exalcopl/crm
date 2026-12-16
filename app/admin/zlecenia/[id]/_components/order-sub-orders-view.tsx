"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { Calendar, Check, ChevronDown, ChevronRight, FileUp, Mail, Plus, Trash2, X } from "lucide-react";
import { OrderSharePointOcrModal } from "./order-sharepoint-ocr-modal";
import { OrderEmailComposeModal } from "./order-email-compose-modal";
import { OrderEmailThreadModal } from "./order-email-thread-modal";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { SupplierCombobox } from "@/components/ui/supplier-combobox";
import { OrderCategoryCombobox } from "@/components/ui/order-category-combobox";
import {
  WmsIndexCombobox,
  type WmsIndexSelection,
} from "@/components/ui/wms-index-combobox";
import { WmsIndexQuickCreateModal } from "@/components/ui/wms-index-quick-create-modal";
import {
  MATERIAL_ORDER_PICKUP_STATUS_META,
  MaterialOrderStatusSelect,
} from "@/components/ui/material-order-status-select";
import type { MaterialOrderEditableStatus } from "@/convex/orderMaterialOrders";
import {
  computeClientReceiptSummary,
} from "../../../dashboard/_components/orders-material-dashboard-card";

function formatNum(value: number | undefined, decimals = 2): string {
  if (value === undefined || value === null) return "—";
  return value.toLocaleString("pl-PL", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatPLN(value: number): string {
  return `${formatNum(value, 2)} zł`;
}

function parseInputNum(val: string): number | undefined {
  const cleaned = val.trim().replace(/\s+/g, "").replace(",", ".");
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

interface DraftItemState {
  materialId: Id<"materials"> | null;
  materialSku: string;
  description: string;
  unit: string;
  widthMm: string;
  heightMm: string;
  quantity: string;
  weightTotalKg: string;
  pricePerM2: string;
  pricePerUnit: string;
  priceTotal: string;
  glassPosition: string;
  totalManuallyEdited: boolean;
}

const EMPTY_DRAFT_ITEM: DraftItemState = {
  materialId: null,
  materialSku: "",
  description: "",
  unit: "szt.",
  widthMm: "",
  heightMm: "",
  quantity: "1",
  weightTotalKg: "",
  pricePerM2: "",
  pricePerUnit: "",
  priceTotal: "",
  glassPosition: "",
  totalManuallyEdited: false,
};

const INLINE_INPUT_STYLE: React.CSSProperties = {
  background: "var(--bg-base)",
  border: "1px solid rgba(255, 255, 255, 0.1)",
  color: "var(--text-primary)",
  borderRadius: 5,
  padding: "4px 6px",
  fontSize: 11.5,
  fontFamily: "var(--mono)",
  outline: "none",
};

export function OrderSubOrdersView({
  orderId,
  order,
  quote,
}: {
  orderId: Id<"orders">;
  order: Doc<"orders">;
  quote?: {
    _id: Doc<"quotes">["_id"];
    sharepoint?: { subfolderItemId?: string; driveId?: string };
  } | null;
}) {
  const materialOrders = useQuery(api.orderMaterialOrders.listByOrder, { orderId });
  const activeSuppliers = useQuery(api.suppliers.list, { onlyActive: true });
  const updateStatusMut = useMutation(api.orderMaterialOrders.updateStatus);
  const toggleItemPickedUpMut = useMutation(api.orderMaterialOrders.toggleItemPickedUp);
  const removeOrderMut = useMutation(api.orderMaterialOrders.remove);
  const createManualMut = useMutation(api.orderMaterialOrders.createManual);
  const addItemMut = useMutation(api.orderMaterialOrders.addItem);
  const removeItemMut = useMutation(api.orderMaterialOrders.removeItem);
  const updateExpectedPickupDateMut = useMutation(
    api.orderMaterialOrders.updateExpectedPickupDate
  );
  const markThreadReadMut = useMutation(api.orderEmailsDb.markThreadRead);

  const [supplierFilter, setSupplierFilter] = useState<string>("all");
  const [onlyPickedUp, setOnlyPickedUp] = useState(false);
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [showOcrModal, setShowOcrModal] = useState(false);

  // Manual order creation bar
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualCategoryId, setManualCategoryId] = useState<Id<"orderCategories"> | null>(null);
  const [manualMaterial, setManualMaterial] = useState("");
  const [manualSupplier, setManualSupplier] = useState("");
  const [manualExpectedPickupDate, setManualExpectedPickupDate] = useState("");
  const [creatingManual, setCreatingManual] = useState(false);

  // Inline item addition per order card
  const [addingForOrderId, setAddingForOrderId] = useState<Id<"orderMaterialOrders"> | null>(null);
  const [draftItem, setDraftItem] = useState<DraftItemState>(EMPTY_DRAFT_ITEM);
  const [savingItem, setSavingItem] = useState(false);
  const [quickCreateState, setQuickCreateState] = useState<{
    initialQuery: string;
    supplierName: string;
  } | null>(null);

  // Email compose & thread modals
  const [emailComposeOrderId, setEmailComposeOrderId] =
    useState<Id<"orderMaterialOrders"> | null>(null);
  const [emailThreadOrder, setEmailThreadOrder] = useState<{
    id: Id<"orderMaterialOrders">;
    title: string;
  } | null>(null);

  // Confirm delete modal state
  const [pendingDeleteOrder, setPendingDeleteOrder] = useState<{
    id: Id<"orderMaterialOrders">;
    orderNumber: string;
  } | null>(null);
  const [deletingOrder, setDeletingOrder] = useState(false);

  const orders = useMemo(() => materialOrders ?? [], [materialOrders]);

  // Powiązania pozycji zamówień z etapami produkcji (tylko podgląd)
  const productionStages = useQuery(api.orderProductionStages.listByOrder, { orderId });
  const stageByItemKey = useMemo(() => {
    const map = new Map<string, { name: string; color: string }>();
    for (const s of productionStages ?? []) {
      for (const r of s.materialOrderItems ?? []) {
        map.set(`${r.materialOrderId}:${r.lp}`, { name: s.name, color: s.color || "#0ea5e9" });
      }
    }
    return map;
  }, [productionStages]);

  function renderStageBadge(matOrderId: string, lp: number) {
    const st = stageByItemKey.get(`${matOrderId}:${lp}`);
    if (!st) return null;
    return (
      <span
        title={`Przypisane do etapu „${st.name}”`}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          marginLeft: 8,
          padding: "1px 7px",
          borderRadius: 999,
          border: "1px solid rgba(255, 255, 255, 0.1)",
          fontSize: 10.5,
          fontFamily: "inherit",
          fontWeight: 500,
          color: "var(--text-secondary)",
          verticalAlign: "middle",
          whiteSpace: "nowrap",
        }}
      >
        <span style={{ width: 6, height: 6, borderRadius: "50%", background: st.color }} />
        {st.name}
      </span>
    );
  }

  const importedFileIds = useMemo(() => {
    const set = new Set<string>();
    for (const o of orders) {
      if (o.fileItemId) set.add(o.fileItemId);
    }
    return set;
  }, [orders]);

  const suppliers = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of orders) {
      map.set(o.supplierName, (map.get(o.supplierName) ?? 0) + 1);
    }
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [orders]);

  const pickedUpCount = useMemo(
    () => orders.filter((o) => o.pickedUp).length,
    [orders]
  );

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (supplierFilter !== "all" && o.supplierName !== supplierFilter) return false;
      if (onlyPickedUp && !o.pickedUp) return false;
      return true;
    });
  }, [orders, supplierFilter, onlyPickedUp]);

  const computedDraft = useMemo(() => {
    const w = parseInputNum(draftItem.widthMm);
    const h = parseInputNum(draftItem.heightMm);
    const qty = Math.max(0.01, parseInputNum(draftItem.quantity) ?? 1);
    const areaUnit =
      w !== undefined && h !== undefined && w > 0 && h > 0
        ? Math.round(((w * h) / 1_000_000) * 100) / 100
        : undefined;
    const areaTotal =
      areaUnit !== undefined ? Math.round(areaUnit * qty * 100) / 100 : undefined;

    const pM2 = parseInputNum(draftItem.pricePerM2);
    const pUnitInput = parseInputNum(draftItem.pricePerUnit);
    const pUnit =
      pUnitInput !== undefined
        ? pUnitInput
        : pM2 !== undefined && areaUnit !== undefined
          ? Math.round(pM2 * areaUnit * 100) / 100
          : undefined;

    const pTotalInput = parseInputNum(draftItem.priceTotal);
    const pTotal = draftItem.totalManuallyEdited
      ? (pTotalInput ?? 0)
      : pM2 !== undefined && areaTotal !== undefined
        ? Math.round(pM2 * areaTotal * 100) / 100
        : pUnit !== undefined
          ? Math.round(pUnit * qty * 100) / 100
          : (pTotalInput ?? 0);

    return {
      widthMm: w,
      heightMm: h,
      quantity: qty,
      areaUnitM2: areaUnit,
      areaTotalM2: areaTotal,
      weightTotalKg: parseInputNum(draftItem.weightTotalKg),
      pricePerM2: pM2,
      pricePerUnit: pUnit,
      priceTotal: pTotal,
    };
  }, [draftItem]);

  function toggleExpand(id: string) {
    setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function openAddItemRow(id: Id<"orderMaterialOrders">) {
    setCollapsedIds((prev) => ({ ...prev, [id]: false }));
    setAddingForOrderId(id);
    setDraftItem(EMPTY_DRAFT_ITEM);
  }

  async function handleCreateManualOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!manualMaterial.trim() || !manualSupplier.trim()) {
      toast.error("Podaj nazwę zamówienia i dostawcę.");
      return;
    }
    setCreatingManual(true);
    try {
      const newId = await createManualMut({
        orderId,
        materialName: manualMaterial.trim(),
        supplierName: manualSupplier.trim(),
        expectedPickupDate: manualExpectedPickupDate || undefined,
      });
      toast.success("Dodano zamówienie");
      setManualCategoryId(null);
      setManualMaterial("");
      setManualSupplier("");
      setManualExpectedPickupDate("");
      setShowManualForm(false);
      openAddItemRow(newId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd tworzenia zamówienia");
    } finally {
      setCreatingManual(false);
    }
  }

  async function handleExpectedPickupDateChange(
    id: Id<"orderMaterialOrders">,
    nextDate: string | null
  ) {
    try {
      await updateExpectedPickupDateMut({
        id,
        expectedPickupDate: nextDate,
      });
      toast.success(
        nextDate
          ? "Zaktualizowano przewidywaną datę odbioru"
          : "Wyczyszczono przewidywaną datę odbioru"
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu daty odbioru");
    }
  }

  function applySelectedWmsIndex(sel: WmsIndexSelection) {
    setDraftItem((prev) => ({
      ...prev,
      materialId: sel.materialId,
      materialSku: sel.sku,
      description: sel.name,
      unit: sel.unit || "szt.",
      pricePerUnit: sel.priceUnit > 0 ? String(sel.priceUnit) : prev.pricePerUnit,
      totalManuallyEdited: false,
    }));
  }

  async function handleSaveNewItem(matOrderId: Id<"orderMaterialOrders">, isManual: boolean) {
    if (savingItem) return;
    if (isManual && !draftItem.description.trim()) {
      toast.error("Podaj opis pozycji lub wybierz indeks WMS.");
      return;
    }
    setSavingItem(true);
    try {
      await addItemMut({
        id: matOrderId,
        materialId: isManual && draftItem.materialId ? draftItem.materialId : undefined,
        materialSku: isManual && draftItem.materialSku ? draftItem.materialSku : undefined,
        description: isManual ? draftItem.description.trim() : undefined,
        unit: isManual ? (draftItem.unit.trim() || "szt.") : undefined,
        widthMm: isManual ? undefined : computedDraft.widthMm,
        heightMm: isManual ? undefined : computedDraft.heightMm,
        quantity: computedDraft.quantity,
        areaUnitM2: isManual ? undefined : computedDraft.areaUnitM2,
        areaTotalM2: isManual ? undefined : computedDraft.areaTotalM2,
        weightTotalKg: isManual ? undefined : computedDraft.weightTotalKg,
        pricePerM2: isManual ? undefined : computedDraft.pricePerM2,
        pricePerUnit: computedDraft.pricePerUnit,
        priceTotal: computedDraft.priceTotal,
        glassPosition: isManual ? undefined : (draftItem.glassPosition.trim() || undefined),
      });
      toast.success("Dodano pozycję");
      setDraftItem(EMPTY_DRAFT_ITEM);
      setAddingForOrderId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd dodawania pozycji");
    } finally {
      setSavingItem(false);
    }
  }

  async function handleRemoveItem(matOrderId: Id<"orderMaterialOrders">, lp: number) {
    try {
      await removeItemMut({ id: matOrderId, lp });
      toast.success(`Usunięto pozycję lp ${lp}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd usuwania pozycji");
    }
  }

  function openEmailThread(matOrder: Doc<"orderMaterialOrders">) {
    setEmailThreadOrder({
      id: matOrder._id,
      title: `${matOrder.materialName} · ${matOrder.supplierName}`,
    });
    if ((matOrder.unreadRepliesCount ?? 0) > 0) {
      void markThreadReadMut({ materialOrderId: matOrder._id });
    }
  }

  async function handleOrderStatusChange(
    id: Id<"orderMaterialOrders">,
    orderNumber: string,
    nextStatus: MaterialOrderEditableStatus,
    emailsCount = 0
  ) {
    if (nextStatus === "zamowione" && emailsCount === 0) {
      setEmailComposeOrderId(id);
      return;
    }
    try {
      await updateStatusMut({ id, status: nextStatus });
      toast.success(
        `Zmieniono status (${orderNumber}): ${MATERIAL_ORDER_PICKUP_STATUS_META[nextStatus].label}`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd aktualizacji statusu");
    }
  }

  async function handleToggleItemPickedUp(id: Id<"orderMaterialOrders">, lp: number) {
    try {
      await toggleItemPickedUpMut({ id, lp });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd aktualizacji pozycji");
    }
  }

  function handleRemoveOrder(
    id: Id<"orderMaterialOrders">,
    orderNumber: string,
    e: React.MouseEvent
  ) {
    e.stopPropagation();
    setPendingDeleteOrder({ id, orderNumber });
  }

  async function confirmRemoveOrder() {
    if (!pendingDeleteOrder || deletingOrder) return;
    setDeletingOrder(true);
    try {
      await removeOrderMut({ id: pendingDeleteOrder.id });
      toast.success(`Usunięto ${pendingDeleteOrder.orderNumber}`);
      setPendingDeleteOrder(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd usuwania zamówienia");
    } finally {
      setDeletingOrder(false);
    }
  }

  return (
    <div
      data-order-id={orderId}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        width: "100%",
      }}
    >
      {/* Minimal Single-Row Toolbar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          padding: "2px 0",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => setSupplierFilter("all")}
              style={{
                padding: "4px 9px",
                borderRadius: 6,
                border: "none",
                background: supplierFilter === "all" ? "var(--overlay-hover)" : "transparent",
                color: supplierFilter === "all" ? "var(--text-primary)" : "var(--text-muted)",
                fontSize: 12,
                fontWeight: supplierFilter === "all" ? 600 : 500,
                cursor: "pointer",
              }}
            >
              Wszyscy
              <span style={{ marginLeft: 5, opacity: 0.5, fontSize: 11 }}>{orders.length}</span>
            </button>
            {suppliers.map((sup) => {
              const active = supplierFilter === sup.name;
              return (
                <button
                  key={sup.name}
                  type="button"
                  onClick={() => setSupplierFilter(sup.name)}
                  style={{
                    padding: "4px 9px",
                    borderRadius: 6,
                    border: "none",
                    background: active ? "var(--overlay-hover)" : "transparent",
                    color: active ? "var(--text-primary)" : "var(--text-muted)",
                    fontSize: 12,
                    fontWeight: active ? 600 : 500,
                    cursor: "pointer",
                  }}
                >
                  {sup.name}
                  <span style={{ marginLeft: 5, opacity: 0.5, fontSize: 11 }}>{sup.count}</span>
                </button>
              );
            })}
          </div>

          {orders.length > 0 && (
            <>
              <span
                style={{
                  width: 1,
                  height: 14,
                  background: "var(--overlay-hover)",
                }}
              />

              <button
                type="button"
                onClick={() => setOnlyPickedUp((prev) => !prev)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "4px 9px",
                  borderRadius: 6,
                  border: "none",
                  background: onlyPickedUp ? "rgba(16, 185, 129, 0.14)" : "transparent",
                  color: onlyPickedUp ? "var(--tone-success)" : "var(--text-muted)",
                  fontSize: 12,
                  fontWeight: onlyPickedUp ? 600 : 500,
                  cursor: "pointer",
                }}
              >
                <Check size={12} style={{ opacity: onlyPickedUp ? 1 : 0.6 }} />
                Odebrano
                <span style={{ marginLeft: 2, opacity: 0.6, fontSize: 11 }}>{pickedUpCount}</span>
              </button>
            </>
          )}
        </div>

        {/* Actions */}
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button
            type="button"
            onClick={() => setShowManualForm((prev) => !prev)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              padding: "5px 10px",
              borderRadius: 6,
              border: "1px solid var(--overlay-border)",
              background: showManualForm ? "var(--overlay-hover)" : "transparent",
              color: showManualForm ? "var(--text-primary)" : "var(--text-muted)",
              fontSize: 12,
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            <Plus size={13} />
            Nowe zamówienie
          </button>

          <button
            type="button"
            onClick={() => setShowOcrModal(true)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "5px 11px",
              borderRadius: 6,
              border: "1px solid rgba(255, 255, 255, 0.1)",
              background: "var(--overlay-subtle)",
              color: "var(--text-secondary)",
              fontSize: 12,
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            <FileUp size={13} style={{ opacity: 0.75 }} />
            Odczytaj z SharePoint (OCR)
          </button>
        </div>
      </div>

      {/* Minimal Inline Form: Create Manual Order */}
      {showManualForm && (
        <form
          onSubmit={(e) => void handleCreateManualOrder(e)}
          style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--overlay-border)",
            borderRadius: 8,
            padding: "10px 14px",
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <OrderCategoryCombobox
            value={manualMaterial}
            selectedCategoryId={manualCategoryId}
            onSelect={(sel) => {
              const prevCategoryId = manualCategoryId;
              setManualMaterial(sel.name);
              setManualCategoryId(sel.id);

              if (sel.id && sel.id !== prevCategoryId) {
                const matching = (activeSuppliers ?? []).filter((s) =>
                  (s.orderCategoryIds ?? []).includes(sel.id!)
                );
                const currentStillValid = matching.some(
                  (s) => s.name.trim().toLowerCase() === manualSupplier.trim().toLowerCase()
                );
                if (!currentStillValid) {
                  setManualSupplier(matching.length === 1 ? matching[0]!.name : "");
                }
              }
            }}
            placeholder="Wybierz kategorię zamówienia..."
            required
            autoFocus
            style={{ flex: "1.6 1 220px" }}
          />
          <SupplierCombobox
            value={manualSupplier}
            onChange={setManualSupplier}
            orderCategoryId={manualCategoryId}
            orderCategoryName={manualMaterial}
            placeholder={
              manualCategoryId
                ? "Wybierz dostawcę z tej kategorii..."
                : "Szukaj lub wybierz dostawcę..."
            }
            required
            style={{ flex: "1.6 1 220px" }}
          />
          <label
            title="Przewidywana data odbioru (opcjonalnie)"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "4px 8px",
              borderRadius: 5,
              border: "1px solid rgba(255, 255, 255, 0.1)",
              background: "var(--bg-base)",
              cursor: "pointer",
            }}
          >
            <span
              style={{
                fontSize: 11.5,
                color: "var(--text-muted)",
                whiteSpace: "nowrap",
              }}
            >
              Przew. data odbioru:
            </span>
            <input
              type="date"
              value={manualExpectedPickupDate}
              onChange={(e) => setManualExpectedPickupDate(e.target.value)}
              style={{
                background: "transparent",
                border: "none",
                color: manualExpectedPickupDate ? "var(--text-primary)" : "var(--text-muted)",
                fontSize: 12,
                fontFamily: "var(--mono)",
                outline: "none",
                cursor: "pointer",
                width: 116,
              }}
            />
          </label>
          <button
            type="submit"
            disabled={creatingManual}
            style={{
              padding: "5px 12px",
              borderRadius: 5,
              border: "none",
              background: "var(--text-primary)",
              color: "var(--bg-base)",
              fontSize: 12,
              fontWeight: 600,
              cursor: creatingManual ? "not-allowed" : "pointer",
            }}
          >
            {creatingManual ? "Zapis…" : "Utwórz"}
          </button>
          <button
            type="button"
            onClick={() => setShowManualForm(false)}
            title="Anuluj"
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 26,
              height: 26,
              borderRadius: 5,
              border: "none",
              background: "transparent",
              color: "var(--text-dim)",
              cursor: "pointer",
            }}
          >
            <X size={14} />
          </button>
        </form>
      )}

      {/* Content */}
      {materialOrders === undefined ? (
        <div
          style={{
            padding: "32px 16px",
            textAlign: "center",
            color: "var(--text-dim)",
            fontSize: 12.5,
            border: "1px solid var(--overlay-border)",
            borderRadius: 8,
            background: "var(--bg-surface)",
          }}
        >
          Ładowanie zamówień…
        </div>
      ) : filteredOrders.length === 0 ? (
        <div
          style={{
            padding: "36px 16px",
            textAlign: "center",
            color: "var(--text-dim)",
            fontSize: 12.5,
            border: "1px solid var(--overlay-border)",
            borderRadius: 8,
            background: "var(--bg-surface)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 10,
          }}
        >
          <div>
            {orders.length === 0
              ? "Brak wczytanych zamówień dla tego zlecenia."
              : "Brak pasujących zamówień."}
          </div>
          {orders.length === 0 && (
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                onClick={() => setShowOcrModal(true)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "6px 12px",
                  borderRadius: 6,
                  border: "1px solid var(--overlay-border)",
                  background: "var(--overlay-subtle)",
                  color: "var(--text-primary)",
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                <FileUp size={13} />
                Wybierz pliki PDF z SharePoint
              </button>
              <button
                type="button"
                onClick={() => setShowManualForm(true)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "6px 12px",
                  borderRadius: 6,
                  border: "1px solid var(--overlay-border)",
                  background: "transparent",
                  color: "var(--text-muted)",
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                <Plus size={13} />
                Dodaj ręcznie
              </button>
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {filteredOrders.map((matOrder) => {
            const isExpanded = !collapsedIds[matOrder._id];
            const isManualOrder =
              matOrder.sourceType === "manual" ||
              (!matOrder.sourceType && !matOrder.fileItemId);
            const pickedItemsCount = matOrder.items.filter((it) => it.pickedUp).length;
            const totalItemsCount = matOrder.items.length;
            const receipt = computeClientReceiptSummary(matOrder);
            const isAddingHere = addingForOrderId === matOrder._id;

            return (
              <section
                key={matOrder._id}
                style={{
                  background: "var(--bg-surface)",
                  border: "1px solid var(--overlay-border)",
                  borderRadius: 8,
                  overflow: "hidden",
                }}
              >
                {/* Compact Single-Row Header */}
                <div
                  onClick={() => toggleExpand(matOrder._id)}
                  style={{
                    padding: "11px 14px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 14,
                    flexWrap: "wrap",
                    cursor: "pointer",
                    userSelect: "none",
                    borderBottom: isExpanded ? "1px solid var(--overlay-border)" : "none",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      minWidth: 0,
                      flex: 1,
                      flexWrap: "wrap",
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

                    <span
                      style={{
                        fontSize: 13.5,
                        fontWeight: 600,
                        color: "var(--text-primary)",
                        letterSpacing: "-0.01em",
                      }}
                    >
                      {matOrder.materialName}
                    </span>

                    {!isManualOrder && matOrder.thicknessLabel && (
                      <span
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 11.5,
                          color: "var(--text-muted)",
                        }}
                      >
                        {matOrder.thicknessLabel}
                      </span>
                    )}

                    <span style={{ color: "rgba(255,255,255,0.14)" }}>·</span>

                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{matOrder.supplierName}</span>

                    <span style={{ color: "rgba(255,255,255,0.14)" }}>·</span>

                    <span
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 11.5,
                        color: "var(--text-dim)",
                      }}
                    >
                      {matOrder.orderNumber}
                    </span>

                    {matOrder.documentDate && (
                      <span
                        style={{
                          fontFamily: "var(--mono)",
                          fontSize: 11,
                          color: "var(--text-faint)",
                        }}
                      >
                        {matOrder.documentDate}
                      </span>
                    )}
                  </div>

                  {/* Right: Quiet Inline Totals + Order Status + Expected Pickup Date + Pickup Status Toggle + Remove */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                      flexShrink: 0,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        fontFamily: "var(--mono)",
                        fontSize: 12,
                        color: "var(--text-muted)",
                        marginRight: 4,
                      }}
                    >
                      {isManualOrder ? (
                        <span>{matOrder.totals.positionsCount} poz.</span>
                      ) : (
                        <>
                          <span>{matOrder.totals.quantity} szt.</span>
                          <span style={{ opacity: 0.3 }}>·</span>
                          <span>{formatNum(matOrder.totals.areaTotalM2)} m²</span>
                          <span style={{ opacity: 0.3 }}>·</span>
                          <span>{formatNum(matOrder.totals.weightTotalKg)} kg</span>
                        </>
                      )}
                      <span style={{ opacity: 0.3 }}>·</span>
                      <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>
                        {formatPLN(matOrder.totals.priceTotal)}
                      </span>
                    </div>

                    {/* Przewidywana data odbioru */}
                    <label
                      onClick={(e) => e.stopPropagation()}
                      title={
                        matOrder.expectedPickupDateSource === "supplier_email"
                          ? matOrder.expectedPickupDateNote ||
                            "Data odbioru wskazana przez dostawcę w odpowiedzi e-mail"
                          : "Przewidywana data odbioru zamówienia"
                      }
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        padding: "2px 7px",
                        borderRadius: 5,
                        border:
                          matOrder.expectedPickupDate &&
                          matOrder.expectedPickupDateSource === "supplier_email"
                            ? "1px solid var(--tone-orange-border)"
                            : "1px solid var(--border-default)",
                        background:
                          matOrder.expectedPickupDate &&
                          matOrder.expectedPickupDateSource === "supplier_email"
                            ? "var(--tone-orange-bg)"
                            : matOrder.expectedPickupDate
                              ? "var(--overlay-subtle)"
                              : "transparent",
                        color: matOrder.expectedPickupDate ? "var(--text-secondary)" : "var(--text-dim)",
                        fontSize: 11.5,
                        cursor: "pointer",
                      }}
                    >
                      <Calendar
                        size={12}
                        style={{
                          opacity: 0.9,
                          flexShrink: 0,
                          color:
                            matOrder.expectedPickupDate &&
                            matOrder.expectedPickupDateSource === "supplier_email"
                              ? "var(--tone-orange)"
                              : undefined,
                        }}
                      />
                      <input
                        type="date"
                        value={matOrder.expectedPickupDate ?? ""}
                        onChange={(e) =>
                          void handleExpectedPickupDateChange(
                            matOrder._id,
                            e.target.value || null
                          )
                        }
                        style={{
                          background: "transparent",
                          border: "none",
                          color: matOrder.expectedPickupDate ? "var(--text-primary)" : "var(--text-dim)",
                          fontSize: 11.5,
                          fontFamily: "var(--mono)",
                          outline: "none",
                          cursor: "pointer",
                          width: 112,
                        }}
                      />
                      {matOrder.expectedPickupDate &&
                        matOrder.expectedPickupDateSource === "supplier_email" && (
                          <span
                            style={{
                              padding: "1px 5px",
                              borderRadius: 4,
                              background: "var(--tone-orange-bg)",
                              border: "1px solid var(--tone-orange-border)",
                              color: "var(--tone-orange)",
                              fontSize: 10,
                              fontWeight: 600,
                              whiteSpace: "nowrap",
                            }}
                          >
                            od dostawcy
                          </span>
                        )}
                    </label>

                    {/* Wątek e-mail */}
                    <button
                      type="button"
                      title="Otwórz podgląd i wątek wiadomości e-mail z dostawcą"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEmailThread(matOrder);
                      }}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        padding: "3px 9px",
                        borderRadius: 5,
                        border:
                          (matOrder.unreadRepliesCount ?? 0) > 0
                            ? "1px solid var(--tone-success-border)"
                            : (matOrder.emailsCount ?? 0) > 0
                              ? "1px solid var(--tone-info-border)"
                              : "1px solid var(--border-default)",
                        background:
                          (matOrder.unreadRepliesCount ?? 0) > 0
                            ? "var(--tone-success-bg)"
                            : (matOrder.emailsCount ?? 0) > 0
                              ? "var(--tone-info-bg)"
                              : "var(--overlay-subtle)",
                        color:
                          (matOrder.unreadRepliesCount ?? 0) > 0
                            ? "var(--tone-success)"
                            : (matOrder.emailsCount ?? 0) > 0
                              ? "var(--tone-info)"
                              : "var(--text-muted)",
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <Mail size={12} />
                      <span>
                        {(matOrder.emailsCount ?? 0) > 0
                          ? `Wątek (${matOrder.emailsCount})`
                          : "E-mail"}
                      </span>
                      {(matOrder.unreadRepliesCount ?? 0) > 0 && (
                        <span
                          style={{
                            padding: "0 5px",
                            borderRadius: 999,
                            background: "var(--tone-success-strong)",
                            color: "#ffffff",
                            fontSize: 10,
                            fontWeight: 800,
                          }}
                        >
                          +{matOrder.unreadRepliesCount}
                        </span>
                      )}
                    </button>

                    {/* Status zamówienia (Oczekuje / Zamówione / Potwierdzone / Odebrane) */}
                    <MaterialOrderStatusSelect
                      status={receipt.pickupStatus}
                      labelOverride={
                        receipt.pickupStatus === "czesciowo"
                          ? `Częściowo ${receipt.pickedPieces}/${receipt.totalPieces}`
                          : undefined
                      }
                      title="Zmień status zamówienia"
                      onChange={(nextStatus) =>
                        void handleOrderStatusChange(
                          matOrder._id,
                          matOrder.orderNumber,
                          nextStatus,
                          matOrder.emailsCount ?? 0
                        )
                      }
                    />

                    <button
                      type="button"
                      title="Usuń zamówienie"
                      onClick={(e) =>
                        void handleRemoveOrder(matOrder._id, matOrder.orderNumber, e)
                      }
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 24,
                        height: 24,
                        borderRadius: 5,
                        border: "none",
                        background: "transparent",
                        color: "var(--text-faint)",
                        cursor: "pointer",
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {/* Table */}
                {isExpanded && (
                  <div style={{ overflowX: "auto" }}>
                    {isManualOrder ? (
                      /* Universal Minimalist Table for Manual / Unique Items */
                      <table
                        style={{
                          width: "100%",
                          borderCollapse: "collapse",
                          fontSize: 12,
                        }}
                      >
                        <thead>
                          <tr
                            style={{
                              borderBottom: "1px solid var(--overlay-border)",
                              color: "var(--text-dim)",
                              fontSize: 10.5,
                              fontWeight: 600,
                              textTransform: "uppercase",
                              letterSpacing: "0.04em",
                            }}
                          >
                            <th style={{ padding: "8px 10px 8px 14px", textAlign: "center", width: 42 }}>
                              Lp
                            </th>
                            <th style={{ padding: "8px 10px", textAlign: "left" }}>
                              Pozycja / Opis
                            </th>
                            <th style={{ padding: "8px 10px", textAlign: "right", width: 80 }}>
                              Ilość
                            </th>
                            <th style={{ padding: "8px 10px", textAlign: "left", width: 70 }}>
                              J.m.
                            </th>
                            <th style={{ padding: "8px 10px", textAlign: "right", width: 110 }}>
                              Cena jedn.
                            </th>
                            <th style={{ padding: "8px 10px", textAlign: "right", width: 120 }}>
                              Razem
                            </th>
                            <th style={{ padding: "8px 10px", textAlign: "left", width: 140 }}>
                              Dokument PZ
                            </th>
                            <th style={{ padding: "8px 14px 8px 10px", textAlign: "right", width: 150 }}>
                              Status
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {matOrder.items.map((item) => {
                            const displayDesc =
                              item.description ||
                              item.glassPosition ||
                              (item.widthMm && item.heightMm
                                ? `${item.widthMm} × ${item.heightMm} mm`
                                : "Pozycja");
                            return (
                              <tr
                                key={`${matOrder._id}-${item.lp}`}
                                style={{
                                  borderBottom: "1px solid rgba(255, 255, 255, 0.035)",
                                  color: item.pickedUp ? "var(--text-muted)" : "var(--text-secondary)",
                                }}
                              >
                                <td
                                  style={{
                                    padding: "8px 10px 8px 14px",
                                    textAlign: "center",
                                    fontFamily: "var(--mono)",
                                    color: "var(--text-faint)",
                                  }}
                                >
                                  {item.lp}
                                </td>
                                <td
                                  style={{
                                    padding: "8px 10px",
                                    color: item.pickedUp ? "var(--text-muted)" : "var(--text-primary)",
                                    fontWeight: 500,
                                  }}
                                >
                                  {item.materialSku && (
                                    <span
                                      title={`Indeks WMS: ${item.materialSku}`}
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        marginRight: 7,
                                        padding: "1px 6px",
                                        borderRadius: 4,
                                        background: "rgba(56, 189, 248, 0.12)",
                                        border: "1px solid rgba(56, 189, 248, 0.25)",
                                        color: "var(--tone-info)",
                                        fontFamily: "var(--mono)",
                                        fontSize: 10.5,
                                        fontWeight: 700,
                                        verticalAlign: "middle",
                                      }}
                                    >
                                      {item.materialSku}
                                    </span>
                                  )}
                                  {displayDesc}
                                  {renderStageBadge(matOrder._id, item.lp)}
                                </td>
                                <td
                                  style={{
                                    padding: "8px 10px",
                                    textAlign: "right",
                                    fontFamily: "var(--mono)",
                                    color: item.pickedUp ? "var(--text-muted)" : "var(--text-primary)",
                                  }}
                                >
                                  {item.quantity}
                                </td>
                                <td
                                  style={{
                                    padding: "8px 10px",
                                    fontFamily: "var(--mono)",
                                    color: "var(--text-dim)",
                                  }}
                                >
                                  {item.unit || "szt."}
                                </td>
                                <td
                                  style={{
                                    padding: "8px 10px",
                                    textAlign: "right",
                                    fontFamily: "var(--mono)",
                                    color: "var(--text-muted)",
                                  }}
                                >
                                  {formatNum(item.pricePerUnit)}
                                </td>
                                <td
                                  style={{
                                    padding: "8px 10px",
                                    textAlign: "right",
                                    fontFamily: "var(--mono)",
                                    color: item.pickedUp ? "var(--text-muted)" : "var(--text-primary)",
                                    fontWeight: 500,
                                  }}
                                >
                                  {formatPLN(item.priceTotal)}
                                </td>
                                <td style={{ padding: "6px 10px", whiteSpace: "nowrap" }}>
                                  {item.pzReceipts && item.pzReceipts.length > 0 ? (
                                    <div style={{ display: "inline-flex", flexWrap: "wrap", gap: 4 }}>
                                      {item.pzReceipts.map((r) => (
                                        <Link
                                          key={`${r.documentId}-${r.receivedAt}`}
                                          href={`/admin/wms/pz/${r.documentId}`}
                                          title={`Otwórz dokument ${r.documentNumber} w WMS (+${r.quantity} szt.)`}
                                          style={{
                                            display: "inline-flex",
                                            alignItems: "center",
                                            gap: 3,
                                            padding: "2px 7px",
                                            borderRadius: 4,
                                            background: "rgba(56, 189, 248, 0.1)",
                                            border: "1px solid rgba(56, 189, 248, 0.25)",
                                            color: "var(--tone-info)",
                                            fontFamily: "var(--mono)",
                                            fontSize: 10.5,
                                            fontWeight: 600,
                                            textDecoration: "none",
                                            whiteSpace: "nowrap",
                                          }}
                                        >
                                          {r.documentNumber} ↗
                                        </Link>
                                      ))}
                                    </div>
                                  ) : (
                                    <span style={{ color: "var(--text-faint)", fontSize: 11 }}>—</span>
                                  )}
                                </td>
                                <td
                                  style={{
                                    padding: "6px 14px 6px 10px",
                                    textAlign: "right",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  <div
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 5,
                                    }}
                                  >
                                    {!item.pickedUp &&
                                      (item.pickedUpQuantity ?? 0) > 0 && (
                                        <span
                                          title={`Częściowo odebrano: ${item.pickedUpQuantity}/${item.quantity} szt.`}
                                          style={{
                                            padding: "2px 6px",
                                            borderRadius: 5,
                                            background: "rgba(245, 158, 11, 0.14)",
                                            color: "#f59e0b",
                                            fontFamily: "var(--mono)",
                                            fontSize: 10.5,
                                            fontWeight: 600,
                                          }}
                                        >
                                          {item.pickedUpQuantity}/{item.quantity}
                                        </span>
                                      )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleToggleItemPickedUp(matOrder._id, item.lp)
                                      }
                                      title={
                                        item.pickedUp
                                          ? "Cofnij odbiór pozycji"
                                          : "Oznacz pozycję jako odebraną"
                                      }
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 5,
                                        padding: "4px 10px",
                                        borderRadius: 6,
                                        border: item.pickedUp
                                          ? "1px solid var(--tone-success-border)"
                                          : "1px solid var(--border-hover)",
                                        background: item.pickedUp
                                          ? "var(--tone-success-bg)"
                                          : "var(--bg-elevated)",
                                        color: item.pickedUp
                                          ? "var(--tone-success)"
                                          : "var(--text-primary)",
                                        fontSize: 11.5,
                                        fontWeight: 600,
                                        cursor: "pointer",
                                      }}
                                    >
                                      <Check size={12} strokeWidth={2.4} style={{ opacity: item.pickedUp ? 1 : 0.7 }} />
                                      {item.pickedUp ? "Odebrano" : "Odbierz"}
                                    </button>
                                    <button
                                      type="button"
                                      title="Usuń pozycję"
                                      onClick={() => void handleRemoveItem(matOrder._id, item.lp)}
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        width: 20,
                                        height: 20,
                                        borderRadius: 4,
                                        border: "none",
                                        background: "transparent",
                                        color: "var(--text-faint)",
                                        cursor: "pointer",
                                      }}
                                    >
                                      <X size={11} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}

                          {/* Inline Unique Item Row */}
                          {isAddingHere && (
                            <tr
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void handleSaveNewItem(matOrder._id, true);
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  setAddingForOrderId(null);
                                }
                              }}
                              style={{
                                borderBottom: "1px solid var(--overlay-border)",
                                background: "rgba(56, 189, 248, 0.04)",
                              }}
                            >
                              <td
                                style={{
                                  padding: "6px 10px 6px 14px",
                                  textAlign: "center",
                                  fontFamily: "var(--mono)",
                                  color: "var(--tone-info)",
                                  fontSize: 11,
                                }}
                              >
                                +
                              </td>
                              <td style={{ padding: "6px 10px", minWidth: 260 }}>
                                <WmsIndexCombobox
                                  value={draftItem.description}
                                  selectedMaterialId={draftItem.materialId}
                                  selectedMaterialSku={draftItem.materialSku}
                                  onSelectIndex={applySelectedWmsIndex}
                                  onChangeText={(text) =>
                                    setDraftItem((p) => ({
                                      ...p,
                                      materialId: null,
                                      materialSku: "",
                                      description: text,
                                    }))
                                  }
                                  onCreateNew={(q) =>
                                    setQuickCreateState({
                                      initialQuery: q,
                                      supplierName: matOrder.supplierName,
                                    })
                                  }
                                  autoFocus
                                />
                              </td>
                              <td style={{ padding: "6px 10px", textAlign: "right" }}>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="1"
                                  value={draftItem.quantity}
                                  onChange={(e) =>
                                    setDraftItem((p) => ({
                                      ...p,
                                      quantity: e.target.value,
                                      totalManuallyEdited: false,
                                    }))
                                  }
                                  style={{ ...INLINE_INPUT_STYLE, width: 56, textAlign: "right" }}
                                />
                              </td>
                              <td style={{ padding: "6px 10px" }}>
                                <input
                                  type="text"
                                  placeholder="szt."
                                  value={draftItem.unit}
                                  onChange={(e) =>
                                    setDraftItem((p) => ({ ...p, unit: e.target.value }))
                                  }
                                  style={{ ...INLINE_INPUT_STYLE, width: 52 }}
                                />
                              </td>
                              <td style={{ padding: "6px 10px", textAlign: "right" }}>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="0,00"
                                  value={draftItem.pricePerUnit}
                                  onChange={(e) =>
                                    setDraftItem((p) => ({
                                      ...p,
                                      pricePerUnit: e.target.value,
                                      totalManuallyEdited: false,
                                    }))
                                  }
                                  style={{ ...INLINE_INPUT_STYLE, width: 80, textAlign: "right" }}
                                />
                              </td>
                              <td style={{ padding: "6px 10px", textAlign: "right" }}>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder={formatNum(computedDraft.priceTotal)}
                                  value={
                                    draftItem.totalManuallyEdited
                                      ? draftItem.priceTotal
                                      : computedDraft.priceTotal > 0
                                        ? String(computedDraft.priceTotal)
                                        : ""
                                  }
                                  onChange={(e) =>
                                    setDraftItem((p) => ({
                                      ...p,
                                      priceTotal: e.target.value,
                                      totalManuallyEdited: true,
                                    }))
                                  }
                                  style={{
                                    ...INLINE_INPUT_STYLE,
                                    width: 90,
                                    textAlign: "right",
                                    color: "var(--text-primary)",
                                    fontWeight: 600,
                                  }}
                                />
                              </td>
                              <td style={{ padding: "6px 10px" }} />
                              <td style={{ padding: "6px 14px 6px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                                <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                  <button
                                    type="button"
                                    disabled={savingItem}
                                    onClick={() => void handleSaveNewItem(matOrder._id, true)}
                                    style={{
                                      padding: "3px 9px",
                                      borderRadius: 5,
                                      border: "none",
                                      background: "var(--text-primary)",
                                      color: "var(--bg-base)",
                                      fontSize: 11,
                                      fontWeight: 600,
                                      cursor: savingItem ? "not-allowed" : "pointer",
                                    }}
                                  >
                                    {savingItem ? "…" : "Dodaj"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setAddingForOrderId(null)}
                                    title="Anuluj (Esc)"
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      width: 22,
                                      height: 22,
                                      borderRadius: 4,
                                      border: "none",
                                      background: "transparent",
                                      color: "var(--text-muted)",
                                      cursor: "pointer",
                                    }}
                                  >
                                    <X size={12} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )}
                        </tbody>
                        <tfoot>
                          <tr
                            style={{
                              borderTop: "1px solid var(--overlay-border)",
                              fontFamily: "var(--mono)",
                              fontSize: 11.5,
                              color: "var(--text-muted)",
                            }}
                          >
                            <td
                              colSpan={2}
                              style={{
                                padding: "8px 10px 8px 14px",
                                fontFamily: "inherit",
                                color: "var(--text-dim)",
                              }}
                            >
                              <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                                <span>Razem · {matOrder.totals.positionsCount} poz.</span>
                                {!isAddingHere && (
                                  <button
                                    type="button"
                                    onClick={() => openAddItemRow(matOrder._id)}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 3,
                                      padding: "2px 7px",
                                      borderRadius: 5,
                                      border: "none",
                                      background: "var(--overlay-subtle)",
                                      color: "var(--text-muted)",
                                      fontSize: 11,
                                      fontWeight: 500,
                                      cursor: "pointer",
                                    }}
                                  >
                                    <Plus size={11} />
                                    Dodaj pozycję
                                  </button>
                                )}
                              </div>
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                textAlign: "right",
                                color: "var(--text-primary)",
                                fontWeight: 600,
                              }}
                            >
                              {matOrder.totals.quantity}
                            </td>
                            <td style={{ padding: "8px 10px" }} />
                            <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--text-faint)" }}>
                              —
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                textAlign: "right",
                                color: "var(--text-primary)",
                                fontWeight: 600,
                              }}
                            >
                              {formatPLN(matOrder.totals.priceTotal)}
                            </td>
                            <td style={{ padding: "8px 10px" }} />
                            <td
                              style={{
                                padding: "8px 14px 8px 10px",
                                textAlign: "right",
                                color: matOrder.pickedUp ? "var(--tone-success)" : "var(--text-dim)",
                                fontWeight: matOrder.pickedUp ? 600 : 500,
                              }}
                            >
                              {pickedItemsCount}/{totalItemsCount}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    ) : (
                      /* Technical ZM_GLASS Table for OCR Orders */
                      <table
                        style={{
                          width: "100%",
                          borderCollapse: "collapse",
                          fontSize: 12,
                        }}
                      >
                        <thead>
                          <tr
                            style={{
                              borderBottom: "1px solid var(--overlay-border)",
                              color: "var(--text-dim)",
                              fontSize: 10.5,
                              fontWeight: 600,
                              textTransform: "uppercase",
                              letterSpacing: "0.04em",
                            }}
                          >
                            <th style={{ padding: "8px 10px 8px 14px", textAlign: "center", width: 42 }}>
                              Lp
                            </th>
                            <th style={{ padding: "8px 10px", textAlign: "left" }}>Wymiary</th>
                            <th style={{ padding: "8px 10px", textAlign: "right" }}>Ilość</th>
                            <th style={{ padding: "8px 10px", textAlign: "right" }}>Poj. m²</th>
                            <th style={{ padding: "8px 10px", textAlign: "right" }}>Razem m²</th>
                            <th style={{ padding: "8px 10px", textAlign: "right" }}>Masa kg</th>
                            <th style={{ padding: "8px 10px", textAlign: "right" }}>Cena/m²</th>
                            <th style={{ padding: "8px 10px", textAlign: "right" }}>Za szt.</th>
                            <th style={{ padding: "8px 10px", textAlign: "right" }}>Razem</th>
                            <th style={{ padding: "8px 10px", textAlign: "left" }}>
                              Położenie szkła
                            </th>
                            <th style={{ padding: "8px 10px", textAlign: "left", width: 140 }}>
                              Dokument PZ
                            </th>
                            <th style={{ padding: "8px 14px 8px 10px", textAlign: "right", width: 150 }}>
                              Status
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {matOrder.items.map((item) => (
                            <tr
                              key={`${matOrder._id}-${item.lp}`}
                              style={{
                                borderBottom: "1px solid rgba(255, 255, 255, 0.035)",
                                color: item.pickedUp ? "var(--text-muted)" : "var(--text-secondary)",
                              }}
                            >
                              <td
                                style={{
                                  padding: "8px 10px 8px 14px",
                                  textAlign: "center",
                                  fontFamily: "var(--mono)",
                                  color: "var(--text-faint)",
                                }}
                              >
                                {item.lp}
                              </td>
                              <td
                                style={{
                                  padding: "8px 10px",
                                  fontFamily: "var(--mono)",
                                  color: item.pickedUp ? "var(--text-muted)" : "var(--text-primary)",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {item.widthMm !== undefined && item.heightMm !== undefined ? (
                                  <>
                                    {item.widthMm} × {item.heightMm}
                                    <span style={{ color: "var(--text-faint)", marginLeft: 4 }}>mm</span>
                                  </>
                                ) : (
                                  item.description || "—"
                                )}
                                {renderStageBadge(matOrder._id, item.lp)}
                              </td>
                              <td
                                style={{
                                  padding: "8px 10px",
                                  textAlign: "right",
                                  fontFamily: "var(--mono)",
                                  color: item.pickedUp ? "var(--text-muted)" : "var(--text-primary)",
                                }}
                              >
                                {item.quantity}
                              </td>
                              <td
                                style={{
                                  padding: "8px 10px",
                                  textAlign: "right",
                                  fontFamily: "var(--mono)",
                                  color: "var(--text-dim)",
                                }}
                              >
                                {formatNum(item.areaUnitM2)}
                              </td>
                              <td
                                style={{
                                  padding: "8px 10px",
                                  textAlign: "right",
                                  fontFamily: "var(--mono)",
                                  color: item.pickedUp ? "var(--text-muted)" : "var(--text-secondary)",
                                }}
                              >
                                {formatNum(item.areaTotalM2)}
                              </td>
                              <td
                                style={{
                                  padding: "8px 10px",
                                  textAlign: "right",
                                  fontFamily: "var(--mono)",
                                  color: "var(--text-muted)",
                                }}
                              >
                                {formatNum(item.weightTotalKg)}
                              </td>
                              <td
                                style={{
                                  padding: "8px 10px",
                                  textAlign: "right",
                                  fontFamily: "var(--mono)",
                                  color: "var(--text-dim)",
                                }}
                              >
                                {formatNum(item.pricePerM2)}
                              </td>
                              <td
                                style={{
                                  padding: "8px 10px",
                                  textAlign: "right",
                                  fontFamily: "var(--mono)",
                                  color: "var(--text-muted)",
                                }}
                              >
                                {formatNum(item.pricePerUnit)}
                              </td>
                              <td
                                style={{
                                  padding: "8px 10px",
                                  textAlign: "right",
                                  fontFamily: "var(--mono)",
                                  color: item.pickedUp ? "var(--text-muted)" : "var(--text-primary)",
                                  fontWeight: 500,
                                }}
                              >
                                {formatPLN(item.priceTotal)}
                              </td>
                              <td
                                style={{
                                  padding: "8px 10px",
                                  fontFamily: "var(--mono)",
                                  fontSize: 11.5,
                                  color: "var(--text-muted)",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {item.glassPosition || "—"}
                              </td>
                              <td style={{ padding: "6px 10px", whiteSpace: "nowrap" }}>
                                {item.pzReceipts && item.pzReceipts.length > 0 ? (
                                  <div style={{ display: "inline-flex", flexWrap: "wrap", gap: 4 }}>
                                    {item.pzReceipts.map((r) => (
                                      <Link
                                        key={`${r.documentId}-${r.receivedAt}`}
                                        href={`/admin/wms/pz/${r.documentId}`}
                                        title={`Otwórz dokument ${r.documentNumber} w WMS (+${r.quantity} szt.)`}
                                        style={{
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: 3,
                                          padding: "2px 7px",
                                          borderRadius: 4,
                                          background: "rgba(56, 189, 248, 0.1)",
                                          border: "1px solid rgba(56, 189, 248, 0.25)",
                                          color: "var(--tone-info)",
                                          fontFamily: "var(--mono)",
                                          fontSize: 10.5,
                                          fontWeight: 600,
                                          textDecoration: "none",
                                          whiteSpace: "nowrap",
                                        }}
                                      >
                                        {r.documentNumber} ↗
                                      </Link>
                                    ))}
                                  </div>
                                ) : (
                                  <span style={{ color: "var(--text-faint)", fontSize: 11 }}>—</span>
                                )}
                              </td>
                              <td
                                style={{
                                  padding: "6px 14px 6px 10px",
                                  textAlign: "right",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                <div
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 5,
                                  }}
                                >
                                  {!item.pickedUp &&
                                    (item.pickedUpQuantity ?? 0) > 0 && (
                                      <span
                                        title={`Częściowo odebrano: ${item.pickedUpQuantity}/${item.quantity} szt.`}
                                        style={{
                                          padding: "2px 6px",
                                          borderRadius: 5,
                                          background: "rgba(245, 158, 11, 0.14)",
                                          color: "#f59e0b",
                                          fontFamily: "var(--mono)",
                                          fontSize: 10.5,
                                          fontWeight: 600,
                                        }}
                                      >
                                        {item.pickedUpQuantity}/{item.quantity}
                                      </span>
                                    )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleToggleItemPickedUp(matOrder._id, item.lp)
                                    }
                                    title={
                                      item.pickedUp
                                        ? "Cofnij odbiór pozycji"
                                        : "Oznacz pozycję jako odebraną"
                                    }
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 5,
                                      padding: "4px 10px",
                                      borderRadius: 6,
                                      border: item.pickedUp
                                        ? "1px solid var(--tone-success-border)"
                                        : "1px solid var(--border-hover)",
                                      background: item.pickedUp
                                        ? "var(--tone-success-bg)"
                                        : "var(--bg-elevated)",
                                      color: item.pickedUp
                                        ? "var(--tone-success)"
                                        : "var(--text-primary)",
                                      fontSize: 11.5,
                                      fontWeight: 600,
                                      cursor: "pointer",
                                    }}
                                  >
                                    <Check size={12} strokeWidth={2.4} style={{ opacity: item.pickedUp ? 1 : 0.7 }} />
                                    {item.pickedUp ? "Odebrano" : "Odbierz"}
                                  </button>
                                  <button
                                    type="button"
                                    title="Usuń pozycję"
                                    onClick={() => void handleRemoveItem(matOrder._id, item.lp)}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      width: 20,
                                      height: 20,
                                      borderRadius: 4,
                                      border: "none",
                                      background: "transparent",
                                      color: "var(--text-faint)",
                                      cursor: "pointer",
                                    }}
                                  >
                                    <X size={11} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}

                          {/* Inline Technical Item Row */}
                          {isAddingHere && (
                            <tr
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void handleSaveNewItem(matOrder._id, false);
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  setAddingForOrderId(null);
                                }
                              }}
                              style={{
                                borderBottom: "1px solid var(--overlay-border)",
                                background: "rgba(56, 189, 248, 0.04)",
                              }}
                            >
                              <td
                                style={{
                                  padding: "6px 10px 6px 14px",
                                  textAlign: "center",
                                  fontFamily: "var(--mono)",
                                  color: "var(--tone-info)",
                                  fontSize: 11,
                                }}
                              >
                                +
                              </td>
                              <td style={{ padding: "6px 10px", whiteSpace: "nowrap" }}>
                                <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    placeholder="Szer."
                                    value={draftItem.widthMm}
                                    onChange={(e) =>
                                      setDraftItem((p) => ({
                                        ...p,
                                        widthMm: e.target.value,
                                        totalManuallyEdited: false,
                                      }))
                                    }
                                    style={{ ...INLINE_INPUT_STYLE, width: 54, textAlign: "right" }}
                                    autoFocus
                                  />
                                  <span style={{ color: "var(--text-faint)" }}>×</span>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    placeholder="Wys."
                                    value={draftItem.heightMm}
                                    onChange={(e) =>
                                      setDraftItem((p) => ({
                                        ...p,
                                        heightMm: e.target.value,
                                        totalManuallyEdited: false,
                                      }))
                                    }
                                    style={{ ...INLINE_INPUT_STYLE, width: 54, textAlign: "right" }}
                                  />
                                </div>
                              </td>
                              <td style={{ padding: "6px 10px", textAlign: "right" }}>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  placeholder="1"
                                  value={draftItem.quantity}
                                  onChange={(e) =>
                                    setDraftItem((p) => ({
                                      ...p,
                                      quantity: e.target.value,
                                      totalManuallyEdited: false,
                                    }))
                                  }
                                  style={{ ...INLINE_INPUT_STYLE, width: 42, textAlign: "right" }}
                                />
                              </td>
                              <td
                                style={{
                                  padding: "6px 10px",
                                  textAlign: "right",
                                  fontFamily: "var(--mono)",
                                  color: "var(--text-dim)",
                                }}
                              >
                                {formatNum(computedDraft.areaUnitM2)}
                              </td>
                              <td
                                style={{
                                  padding: "6px 10px",
                                  textAlign: "right",
                                  fontFamily: "var(--mono)",
                                  color: "var(--text-secondary)",
                                }}
                              >
                                {formatNum(computedDraft.areaTotalM2)}
                              </td>
                              <td style={{ padding: "6px 10px", textAlign: "right" }}>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="0,00"
                                  value={draftItem.weightTotalKg}
                                  onChange={(e) =>
                                    setDraftItem((p) => ({ ...p, weightTotalKg: e.target.value }))
                                  }
                                  style={{ ...INLINE_INPUT_STYLE, width: 58, textAlign: "right" }}
                                />
                              </td>
                              <td style={{ padding: "6px 10px", textAlign: "right" }}>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="0,00"
                                  value={draftItem.pricePerM2}
                                  onChange={(e) =>
                                    setDraftItem((p) => ({
                                      ...p,
                                      pricePerM2: e.target.value,
                                      pricePerUnit: "",
                                      totalManuallyEdited: false,
                                    }))
                                  }
                                  style={{ ...INLINE_INPUT_STYLE, width: 62, textAlign: "right" }}
                                />
                              </td>
                              <td style={{ padding: "6px 10px", textAlign: "right" }}>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder={
                                    computedDraft.pricePerUnit !== undefined
                                      ? formatNum(computedDraft.pricePerUnit)
                                      : "0,00"
                                  }
                                  value={draftItem.pricePerUnit}
                                  onChange={(e) =>
                                    setDraftItem((p) => ({
                                      ...p,
                                      pricePerUnit: e.target.value,
                                      totalManuallyEdited: false,
                                    }))
                                  }
                                  style={{ ...INLINE_INPUT_STYLE, width: 66, textAlign: "right" }}
                                />
                              </td>
                              <td style={{ padding: "6px 10px", textAlign: "right" }}>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder={formatNum(computedDraft.priceTotal)}
                                  value={
                                    draftItem.totalManuallyEdited
                                      ? draftItem.priceTotal
                                      : computedDraft.priceTotal > 0
                                        ? String(computedDraft.priceTotal)
                                        : ""
                                  }
                                  onChange={(e) =>
                                    setDraftItem((p) => ({
                                      ...p,
                                      priceTotal: e.target.value,
                                      totalManuallyEdited: true,
                                    }))
                                  }
                                  style={{
                                    ...INLINE_INPUT_STYLE,
                                    width: 74,
                                    textAlign: "right",
                                    color: "var(--text-primary)",
                                    fontWeight: 600,
                                  }}
                                />
                              </td>
                              <td style={{ padding: "6px 10px" }}>
                                <input
                                  type="text"
                                  placeholder="Opcjonalnie"
                                  value={draftItem.glassPosition}
                                  onChange={(e) =>
                                    setDraftItem((p) => ({ ...p, glassPosition: e.target.value }))
                                  }
                                  style={{ ...INLINE_INPUT_STYLE, width: 170 }}
                                />
                              </td>
                              <td style={{ padding: "6px 10px" }} />
                              <td style={{ padding: "6px 14px 6px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                                <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                  <button
                                    type="button"
                                    disabled={savingItem}
                                    onClick={() => void handleSaveNewItem(matOrder._id, false)}
                                    style={{
                                      padding: "3px 9px",
                                      borderRadius: 5,
                                      border: "none",
                                      background: "var(--text-primary)",
                                      color: "var(--bg-base)",
                                      fontSize: 11,
                                      fontWeight: 600,
                                      cursor: savingItem ? "not-allowed" : "pointer",
                                    }}
                                  >
                                    {savingItem ? "…" : "Dodaj"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setAddingForOrderId(null)}
                                    title="Anuluj (Esc)"
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      width: 22,
                                      height: 22,
                                      borderRadius: 4,
                                      border: "none",
                                      background: "transparent",
                                      color: "var(--text-muted)",
                                      cursor: "pointer",
                                    }}
                                  >
                                    <X size={12} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )}
                        </tbody>
                        <tfoot>
                          <tr
                            style={{
                              borderTop: "1px solid var(--overlay-border)",
                              fontFamily: "var(--mono)",
                              fontSize: 11.5,
                              color: "var(--text-muted)",
                            }}
                          >
                            <td
                              colSpan={2}
                              style={{
                                padding: "8px 10px 8px 14px",
                                fontFamily: "inherit",
                                color: "var(--text-dim)",
                              }}
                            >
                              <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                                <span>Razem · {matOrder.totals.positionsCount} poz.</span>
                                {!isAddingHere && (
                                  <button
                                    type="button"
                                    onClick={() => openAddItemRow(matOrder._id)}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 3,
                                      padding: "2px 7px",
                                      borderRadius: 5,
                                      border: "none",
                                      background: "var(--overlay-subtle)",
                                      color: "var(--text-muted)",
                                      fontSize: 11,
                                      fontWeight: 500,
                                      cursor: "pointer",
                                    }}
                                  >
                                    <Plus size={11} />
                                    Dodaj pozycję
                                  </button>
                                )}
                              </div>
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                textAlign: "right",
                                color: "var(--text-primary)",
                                fontWeight: 600,
                              }}
                            >
                              {matOrder.totals.quantity}
                            </td>
                            <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--text-faint)" }}>
                              —
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                textAlign: "right",
                                color: "var(--text-primary)",
                                fontWeight: 600,
                              }}
                            >
                              {formatNum(matOrder.totals.areaTotalM2)}
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                textAlign: "right",
                                color: "var(--text-secondary)",
                                fontWeight: 600,
                              }}
                            >
                              {formatNum(matOrder.totals.weightTotalKg)}
                            </td>
                            <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--text-faint)" }}>
                              —
                            </td>
                            <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--text-faint)" }}>
                              —
                            </td>
                            <td
                              style={{
                                padding: "8px 10px",
                                textAlign: "right",
                                color: "var(--text-primary)",
                                fontWeight: 600,
                              }}
                            >
                              {formatPLN(matOrder.totals.priceTotal)}
                            </td>
                            <td style={{ padding: "8px 10px" }} />
                            <td style={{ padding: "8px 10px" }} />
                            <td
                              style={{
                                padding: "8px 14px 8px 10px",
                                textAlign: "right",
                                color: matOrder.pickedUp ? "var(--tone-success)" : "var(--text-dim)",
                                fontWeight: matOrder.pickedUp ? 600 : 500,
                              }}
                            >
                              {pickedItemsCount}/{totalItemsCount}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {showOcrModal && (
        <OrderSharePointOcrModal
          order={order}
          quote={quote}
          importedFileIds={importedFileIds}
          onClose={() => setShowOcrModal(false)}
        />
      )}

      <WmsIndexQuickCreateModal
        open={quickCreateState !== null}
        initialQuery={quickCreateState?.initialQuery ?? ""}
        defaultSupplier={quickCreateState?.supplierName ?? ""}
        onClose={() => setQuickCreateState(null)}
        onCreated={applySelectedWmsIndex}
      />

      <OrderEmailComposeModal
        materialOrderId={emailComposeOrderId}
        onClose={() => setEmailComposeOrderId(null)}
      />

      <OrderEmailThreadModal
        materialOrderId={emailThreadOrder?.id ?? null}
        orderTitle={emailThreadOrder?.title}
        onClose={() => setEmailThreadOrder(null)}
        onOpenCompose={(id) => setEmailComposeOrderId(id)}
      />

      <ConfirmModal
        open={pendingDeleteOrder !== null}
        title="Usuń zamówienie"
        description={
          <>
            Czy na pewno chcesz usunąć zamówienie{" "}
            <strong>„{pendingDeleteOrder?.orderNumber}”</strong>?
          </>
        }
        confirmLabel="Tak, usuń"
        loading={deletingOrder}
        onCancel={() => {
          if (!deletingOrder) setPendingDeleteOrder(null);
        }}
        onConfirm={confirmRemoveOrder}
      />
    </div>
  );
}
