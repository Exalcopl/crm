"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { MachiningOrderStatus } from "@/convex/machiningOrders";
import {
  PaintEditor,
  type PaintEditorCadData,
} from "@/app/admin/produkty/_components/PaintEditor";
import { toast } from "sonner";
import {
  ArrowUpRight,
  Building2,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  Edit2,
  Image as ImageIcon,
  Layers,
  Minus,
  Plus,
  Trash2,
  Wrench,
  X,
} from "lucide-react";

type StatusFilter = "active" | MachiningOrderStatus | "all";

const STATUS_META: Record<
  MachiningOrderStatus,
  { label: string; color: string; bg: string; border: string }
> = {
  utworzono: {
    label: "Utworzono",
    color: "var(--text-muted)",
    bg: "var(--overlay-subtle)",
    border: "var(--overlay-border)",
  },
  do_zamowienia: {
    label: "Do zamówienia",
    color: "var(--tone-orange, #f59e0b)",
    bg: "rgba(245, 158, 11, 0.14)",
    border: "rgba(245, 158, 11, 0.35)",
  },
  zamowiono: {
    label: "Zamówiono",
    color: "var(--tone-info, #3b82f6)",
    bg: "rgba(59, 130, 246, 0.14)",
    border: "rgba(59, 130, 246, 0.35)",
  },
  do_odbioru: {
    label: "Do odbioru",
    color: "var(--tone-violet, #8b5cf6)",
    bg: "rgba(139, 92, 246, 0.14)",
    border: "rgba(139, 92, 246, 0.35)",
  },
  odebrane: {
    label: "Odebrane",
    color: "var(--tone-success, #22c55e)",
    bg: "rgba(34, 197, 94, 0.14)",
    border: "rgba(34, 197, 94, 0.35)",
  },
};

const STATUS_LIST: MachiningOrderStatus[] = [
  "utworzono",
  "do_zamowienia",
  "zamowiono",
  "do_odbioru",
  "odebrane",
];

function formatShortDatePl(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function parseCadData(json?: string): PaintEditorCadData | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as Partial<PaintEditorCadData>;
    if (!Array.isArray(parsed.nodes)) return null;
    return {
      nodes: parsed.nodes,
      segmentCustoms: parsed.segmentCustoms ?? {},
      angleCustoms: parsed.angleCustoms ?? {},
      scaleFactor: typeof parsed.scaleFactor === "number" ? parsed.scaleFactor : 1.0,
      profileColor: typeof parsed.profileColor === "string" ? parsed.profileColor : "#dc2626",
      showLegend: typeof parsed.showLegend === "boolean" ? parsed.showLegend : true,
    };
  } catch {
    return null;
  }
}

const fieldInputStyle: React.CSSProperties = {
  width: "100%",
  background: "var(--bg-base)",
  border: "1px solid var(--border-default)",
  borderRadius: 6,
  padding: "6px 9px",
  fontSize: 12,
  color: "var(--text-primary)",
  outline: "none",
  fontFamily: "inherit",
};

export function MachiningOrdersDashboardCard() {
  const orders = useQuery(api.machiningOrders.listForDashboard);
  const suppliers = useQuery(api.suppliers.list, { onlyActive: true }) ?? [];
  const crmOrders = useQuery(api.orders.list, {}) ?? [];

  const generateUploadUrl = useMutation(api.machiningOrders.generateUploadUrl);
  const createOrder = useMutation(api.machiningOrders.createOrder);
  const updateOrder = useMutation(api.machiningOrders.updateOrder);
  const deleteOrder = useMutation(api.machiningOrders.deleteOrder);
  const addItem = useMutation(api.machiningOrders.addItem);
  const updateItem = useMutation(api.machiningOrders.updateItem);
  const updateItemReceipt = useMutation(api.machiningOrders.updateItemReceipt);
  const removeItem = useMutation(api.machiningOrders.removeItem);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);

  // Formularz nowego zamówienia
  const [showNewOrderForm, setShowNewOrderForm] = useState(false);
  const [newSupplierId, setNewSupplierId] = useState("");
  const [newCrmOrderId, setNewCrmOrderId] = useState("");
  const [newPickupDate, setNewPickupDate] = useState("");
  const [newOrderNotes, setNewOrderNotes] = useState("");
  const [creatingOrder, setCreatingOrder] = useState(false);

  // Aktywna pozycja wybrana do edycji w CAD po prawej
  const [selectedItemId, setSelectedItemId] = useState<Id<"machiningOrderItems"> | null>(null);
  const [cadSaving, setCadSaving] = useState(false);

  // Formularz dodawania nowej pozycji (w konkretnym zamówieniu)
  const [addingForOrderId, setAddingForOrderId] = useState<Id<"machiningOrders"> | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftQty, setDraftQty] = useState("1");
  const [draftLengthMm, setDraftLengthMm] = useState("");
  const [draftMaterial, setDraftMaterial] = useState("");
  const [draftColor, setDraftColor] = useState("");
  const [draftNotes, setDraftNotes] = useState("");
  const [draftCadFile, setDraftCadFile] = useState<File | null>(null);
  const [draftCadPreviewUrl, setDraftCadPreviewUrl] = useState<string | null>(null);
  const [draftCadData, setDraftCadData] = useState<PaintEditorCadData | null>(null);
  const [savingItem, setSavingItem] = useState(false);

  // Inline edycja parametrów istniejącej pozycji
  const [editingItemId, setEditingItemId] = useState<Id<"machiningOrderItems"> | null>(null);
  const [editName, setEditName] = useState("");
  const [editQty, setEditQty] = useState("1");
  const [editLengthMm, setEditLengthMm] = useState("");
  const [editMaterial, setEditMaterial] = useState("");
  const [editColor, setEditColor] = useState("");
  const [editNotes, setEditNotes] = useState("");

  // Liczniki do pigułek statusu
  const counts = useMemo(() => {
    const list = orders ?? [];
    const byStatus: Record<MachiningOrderStatus, number> = {
      utworzono: 0,
      do_zamowienia: 0,
      zamowiono: 0,
      do_odbioru: 0,
      odebrane: 0,
    };
    for (const o of list) {
      byStatus[o.status] += 1;
    }
    return {
      ...byStatus,
      active: list.length - byStatus.odebrane,
      total: list.length,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const list = orders ?? [];
    if (statusFilter === "all") return list;
    if (statusFilter === "active") return list.filter((o) => o.status !== "odebrane");
    return list.filter((o) => o.status === statusFilter);
  }, [orders, statusFilter]);

  // Znajdź aktywnie wybraną pozycję i jej zamówienie
  let selectedContext: {
    order: NonNullable<typeof orders>[number];
    item: NonNullable<typeof orders>[number]["items"][number];
  } | null = null;
  if (selectedItemId && orders) {
    for (const o of orders) {
      const it = o.items.find((x) => x._id === selectedItemId);
      if (it) {
        selectedContext = { order: o, item: it };
        break;
      }
    }
  }

  const addingForOrder =
    addingForOrderId && orders
      ? (orders.find((o) => o._id === addingForOrderId) ?? null)
      : null;

  const activeCadInitialData = addingForOrderId
    ? draftCadData
    : selectedContext
      ? parseCadData(selectedContext.item.cadDataJson)
      : null;

  const cadResetKey = addingForOrderId
    ? `new-${addingForOrderId}`
    : selectedContext
      ? `item-${selectedContext.item._id}`
      : "idle";

  async function uploadDrawingFile(file: File): Promise<Id<"_storage">> {
    const uploadUrl = await generateUploadUrl({});
    const res = await fetch(uploadUrl, {
      method: "POST",
      headers: { "Content-Type": file.type || "image/png" },
      body: file,
    });
    if (!res.ok) throw new Error("Nie udało się przesłać rysunku CAD.");
    const json = (await res.json()) as { storageId?: string };
    if (!json.storageId) throw new Error("Brak storageId w odpowiedzi serwera.");
    return json.storageId as Id<"_storage">;
  }

  function resetDraftItemForm() {
    if (draftCadPreviewUrl) URL.revokeObjectURL(draftCadPreviewUrl);
    setAddingForOrderId(null);
    setDraftName("");
    setDraftQty("1");
    setDraftLengthMm("");
    setDraftMaterial("");
    setDraftColor("");
    setDraftNotes("");
    setDraftCadFile(null);
    setDraftCadPreviewUrl(null);
    setDraftCadData(null);
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    setCreatingOrder(true);
    try {
      const res = await createOrder({
        supplierId: newSupplierId ? (newSupplierId as Id<"suppliers">) : undefined,
        orderId: newCrmOrderId ? (newCrmOrderId as Id<"orders">) : undefined,
        pickupDate: newPickupDate || undefined,
        notes: newOrderNotes.trim() || undefined,
      });
      toast.success(`Utworzono zamówienie ${res.orderNumber}`);
      setShowNewOrderForm(false);
      setNewSupplierId("");
      setNewCrmOrderId("");
      setNewPickupDate("");
      setNewOrderNotes("");
      setExpandedOrderIds((prev) => ({ ...prev, [res.id]: true }));
      // Od razu otwórz formularz pierwszej pozycji
      setSelectedItemId(null);
      setAddingForOrderId(res.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd tworzenia zamówienia");
    } finally {
      setCreatingOrder(false);
    }
  }

  async function handleSaveNewItem(e: React.FormEvent) {
    e.preventDefault();
    if (!addingForOrderId) return;
    const qty = parseFloat(draftQty.replace(",", "."));
    if (!draftName.trim()) {
      toast.error("Podaj nazwę pozycji obróbki");
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error("Podaj poprawną ilość (> 0)");
      return;
    }

    setSavingItem(true);
    try {
      let drawingStorageId: Id<"_storage"> | undefined;
      if (draftCadFile) {
        drawingStorageId = await uploadDrawingFile(draftCadFile);
      }
      const parsedLen = draftLengthMm.trim()
        ? parseFloat(draftLengthMm.replace(",", "."))
        : undefined;

      const newItemId = await addItem({
        machiningOrderId: addingForOrderId,
        name: draftName.trim(),
        quantity: qty,
        lengthMm: parsedLen && Number.isFinite(parsedLen) && parsedLen > 0 ? parsedLen : undefined,
        materialThickness: draftMaterial.trim() || undefined,
        colorCode: draftColor.trim() || undefined,
        notes: draftNotes.trim() || undefined,
        drawingStorageId,
        cadDataJson: draftCadData ? JSON.stringify(draftCadData) : undefined,
      });

      toast.success("Dodano pozycję obróbki");
      resetDraftItemForm();
      setSelectedItemId(newItemId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd dodawania pozycji");
    } finally {
      setSavingItem(false);
    }
  }

  async function handleCadApply(file: File, cadData?: PaintEditorCadData) {
    // Tryb 1: szkic przypinany do formularza nowej pozycji
    if (addingForOrderId) {
      if (draftCadPreviewUrl) URL.revokeObjectURL(draftCadPreviewUrl);
      setDraftCadFile(file);
      setDraftCadPreviewUrl(URL.createObjectURL(file));
      setDraftCadData(cadData ?? null);
      toast.success("Szkic CAD przypięty do nowej pozycji — kliknij „Dodaj pozycję”, aby zapisać");
      return;
    }

    // Tryb 2: zapis szkicu do wybranej istniejącej pozycji
    if (selectedContext) {
      setCadSaving(true);
      try {
        const storageId = await uploadDrawingFile(file);
        await updateItem({
          itemId: selectedContext.item._id,
          drawingStorageId: storageId,
          cadDataJson: cadData ? JSON.stringify(cadData) : undefined,
        });
        toast.success(`Zapisano rysunek CAD dla „${selectedContext.item.name}”`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Błąd zapisu rysunku CAD");
      } finally {
        setCadSaving(false);
      }
      return;
    }

    toast.info("Wybierz pozycję po lewej lub kliknij „+ Dodaj pozycję”, aby zapisać rysunek");
  }

  function startEditItem(item: NonNullable<typeof orders>[number]["items"][number]) {
    setEditingItemId(item._id);
    setEditName(item.name);
    setEditQty(String(item.quantity));
    setEditLengthMm(item.lengthMm ? String(item.lengthMm) : "");
    setEditMaterial(item.materialThickness ?? "");
    setEditColor(item.colorCode ?? "");
    setEditNotes(item.notes ?? "");
  }

  async function handleSaveItemEdit(itemId: Id<"machiningOrderItems">) {
    const qty = parseFloat(editQty.replace(",", "."));
    if (!editName.trim() || !Number.isFinite(qty) || qty <= 0) {
      toast.error("Podaj nazwę i poprawną ilość");
      return;
    }
    const parsedLen = editLengthMm.trim() ? parseFloat(editLengthMm.replace(",", ".")) : null;
    try {
      await updateItem({
        itemId,
        name: editName.trim(),
        quantity: qty,
        lengthMm: parsedLen && Number.isFinite(parsedLen) && parsedLen > 0 ? parsedLen : null,
        materialThickness: editMaterial.trim() || null,
        colorCode: editColor.trim() || null,
        notes: editNotes.trim() || null,
      });
      toast.success("Zaktualizowano pozycję");
      setEditingItemId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu pozycji");
    }
  }

  return (
    <section
      style={{
        width: "100%",
        background: "var(--bg-surface)",
        border: "1px solid var(--border-default)",
        borderRadius: 12,
        overflow: "hidden",
        boxShadow: "var(--shadow-card, 0 1px 3px rgba(0,0,0,0.08))",
      }}
    >
      {/* ─── NAGŁÓWEK KONTENERA (BEZ POLA SEARCH) ───────────────────────── */}
      <div
        style={{
          padding: "14px 18px",
          borderBottom: "1px solid var(--border-default)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          background: "var(--bg-elevated)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: 7,
                background: "rgba(212, 29, 60, 0.14)",
                border: "1px solid rgba(212, 29, 60, 0.3)",
                color: "var(--accent-primary, #d41d3c)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Wrench size={14} />
            </span>
            <h2
              style={{
                margin: 0,
                fontSize: 14.5,
                fontWeight: 700,
                color: "var(--text-primary)",
                letterSpacing: "-0.01em",
              }}
            >
              Zamówienia na obróbkę
            </h2>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                fontFamily: "var(--mono)",
                padding: "2px 7px",
                borderRadius: 999,
                background: "var(--overlay-subtle)",
                border: "1px solid var(--overlay-border)",
                color: "var(--text-secondary)",
              }}
            >
              {counts.active}
            </span>
          </div>

          {/* Pigułki statusów */}
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 3,
              padding: 3,
              borderRadius: 8,
              background: "var(--bg-base)",
              border: "1px solid var(--border-default)",
              flexWrap: "wrap",
            }}
          >
            {(
              [
                { id: "active", label: "Aktywne", count: counts.active },
                ...STATUS_LIST.map((s) => ({
                  id: s,
                  label: STATUS_META[s].label,
                  count: counts[s],
                  dotColor: STATUS_META[s].color,
                })),
                { id: "all", label: "Wszystkie", count: counts.total, dividerBefore: true },
              ] as Array<{
                id: StatusFilter;
                label: string;
                count: number;
                dotColor?: string;
                dividerBefore?: boolean;
              }>
            ).map((tab) => {
              const active = statusFilter === tab.id;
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
                    onClick={() => setStatusFilter(tab.id)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "3px 9px",
                      borderRadius: 6,
                      border: active
                        ? "1px solid var(--border-default)"
                        : "1px solid transparent",
                      fontSize: 11.5,
                      fontWeight: active ? 600 : 500,
                      cursor: "pointer",
                      background: active ? "var(--bg-surface)" : "transparent",
                      color: active ? "var(--text-primary)" : "var(--text-muted)",
                      opacity: tab.count === 0 && !active ? 0.55 : 1,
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
                        }}
                      />
                    )}
                    <span>{tab.label}</span>
                    <span style={{ fontSize: 10.5, opacity: 0.7, fontFamily: "var(--mono)" }}>
                      {tab.count}
                    </span>
                  </button>
                </React.Fragment>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowNewOrderForm((prev) => !prev)}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "6px 12px",
            borderRadius: 7,
            border: "1px solid rgba(212, 29, 60, 0.35)",
            background: showNewOrderForm ? "var(--bg-surface)" : "#d41d3c",
            color: showNewOrderForm ? "var(--text-primary)" : "#ffffff",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          {showNewOrderForm ? <X size={14} /> : <Plus size={14} />}
          <span>{showNewOrderForm ? "Zamknij formularz" : "Nowe zamówienie"}</span>
        </button>
      </div>

      {/* ─── SPLIT-VIEW: PO LEWEJ POZYCJE, PO PRAWEJ AUTOCAD ────────────── */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(380px, 44%) minmax(0, 1fr)",
          alignItems: "stretch",
          minHeight: 620,
        }}
      >
        {/* ═══ LEWA KOLUMNA: ZAMÓWIENIA I POZYCJE ═══ */}
        <div
          style={{
            borderRight: "1px solid var(--border-default)",
            display: "flex",
            flexDirection: "column",
            maxHeight: 780,
            overflowY: "auto",
            background: "var(--bg-surface)",
          }}
        >
          {/* Formularz utworzenia nowego zamówienia */}
          {showNewOrderForm && (
            <form
              onSubmit={handleCreateOrder}
              style={{
                padding: 14,
                borderBottom: "1px solid var(--border-default)",
                background: "var(--bg-elevated)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: "var(--text-primary)",
                }}
              >
                Nowe zamówienie na obróbkę
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: "var(--text-muted)" }}>
                  <span>Podwykonawca</span>
                  <select
                    style={fieldInputStyle}
                    value={newSupplierId}
                    onChange={(e) => setNewSupplierId(e.target.value)}
                  >
                    <option value="">— Wybierz z bazy dostawców —</option>
                    {suppliers.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: "var(--text-muted)" }}>
                  <span>Zlecenie CRM (opcjonalne)</span>
                  <select
                    style={fieldInputStyle}
                    value={newCrmOrderId}
                    onChange={(e) => setNewCrmOrderId(e.target.value)}
                  >
                    <option value="">— Bez powiązania —</option>
                    {crmOrders.map((o) => (
                      <option key={o._id} value={o._id}>
                        {o.orderNumber} — {o.clientName}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: "var(--text-muted)" }}>
                  <span>Termin odbioru</span>
                  <input
                    type="date"
                    style={fieldInputStyle}
                    value={newPickupDate}
                    onChange={(e) => setNewPickupDate(e.target.value)}
                  />
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11, color: "var(--text-muted)" }}>
                  <span>Uwagi</span>
                  <input
                    style={fieldInputStyle}
                    placeholder="np. pilne, folia ochronna…"
                    value={newOrderNotes}
                    onChange={(e) => setNewOrderNotes(e.target.value)}
                  />
                </label>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setShowNewOrderForm(false)}
                  style={{
                    padding: "5px 10px",
                    borderRadius: 6,
                    border: "1px solid var(--border-default)",
                    background: "transparent",
                    color: "var(--text-secondary)",
                    fontSize: 11.5,
                    cursor: "pointer",
                  }}
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={creatingOrder}
                  style={{
                    padding: "5px 12px",
                    borderRadius: 6,
                    border: "none",
                    background: "#238636",
                    color: "#ffffff",
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: creatingOrder ? "wait" : "pointer",
                  }}
                >
                  {creatingOrder ? "Tworzenie…" : "Utwórz zamówienie"}
                </button>
              </div>
            </form>
          )}

          {/* Lista zamówień */}
          {orders === undefined ? (
            <div
              style={{
                padding: 28,
                textAlign: "center",
                fontSize: 12.5,
                color: "var(--text-muted)",
              }}
            >
              Ładowanie zamówień na obróbkę…
            </div>
          ) : filteredOrders.length === 0 ? (
            <div
              style={{
                padding: "36px 20px",
                textAlign: "center",
                color: "var(--text-muted)",
                fontSize: 12.5,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 8,
              }}
            >
              <Layers size={26} style={{ opacity: 0.4 }} />
              <div>
                {orders.length === 0
                  ? "Brak zamówień na obróbkę. Kliknij „Nowe zamówienie”, aby rozpocząć."
                  : "Brak zamówień w wybranym filtrze statusu."}
              </div>
            </div>
          ) : (
            <div>
              {filteredOrders.map((mo) => {
                const isExpanded =
                  expandedOrderIds[mo._id] !== undefined ? expandedOrderIds[mo._id] : true;
                const statusInfo = STATUS_META[mo.status];

                return (
                  <div
                    key={mo._id}
                    style={{
                      borderBottom: "1px solid var(--border-default)",
                    }}
                  >
                    {/* Nagłówek zamówienia */}
                    <div
                      style={{
                        padding: "10px 14px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        background: "var(--bg-elevated)",
                      }}
                    >
                      <div
                        onClick={() =>
                          setExpandedOrderIds((prev) => ({
                            ...prev,
                            [mo._id]: !isExpanded,
                          }))
                        }
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          cursor: "pointer",
                          minWidth: 0,
                          flex: 1,
                        }}
                      >
                        <span style={{ color: "var(--text-muted)", display: "inline-flex" }}>
                          {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <span
                              style={{
                                fontFamily: "var(--mono)",
                                fontWeight: 700,
                                fontSize: 12.5,
                                color: "var(--text-primary)",
                              }}
                            >
                              {mo.orderNumber}
                            </span>
                            {mo.resolvedSupplierName && (
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  fontSize: 11,
                                  color: "var(--text-secondary)",
                                  background: "var(--overlay-subtle)",
                                  border: "1px solid var(--overlay-border)",
                                  padding: "1px 6px",
                                  borderRadius: 4,
                                }}
                              >
                                <Building2 size={11} />
                                {mo.resolvedSupplierName}
                              </span>
                            )}
                            {mo.crmOrder && (
                              <Link
                                href={`/admin/zlecenia/${mo.crmOrder._id}`}
                                onClick={(e) => e.stopPropagation()}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 3,
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color: "var(--tone-info, #3b82f6)",
                                  textDecoration: "none",
                                }}
                              >
                                <span>{mo.crmOrder.orderNumber}</span>
                                <ArrowUpRight size={11} />
                              </Link>
                            )}
                          </div>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 10,
                              marginTop: 3,
                              fontSize: 11,
                              color: "var(--text-muted)",
                              flexWrap: "wrap",
                            }}
                          >
                            <span>
                              Pozycji: <b>{mo.items.length}</b> ({mo.receivedPieces}/{mo.totalPieces} szt.)
                            </span>
                            <label
                              onClick={(e) => e.stopPropagation()}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                cursor: "pointer",
                              }}
                              title="Termin odbioru"
                            >
                              <Calendar size={11} />
                              <input
                                type="date"
                                value={mo.pickupDate ?? ""}
                                onChange={async (e) => {
                                  try {
                                    await updateOrder({
                                      id: mo._id,
                                      pickupDate: e.target.value || null,
                                    });
                                    toast.success("Zaktualizowano termin odbioru");
                                  } catch (err) {
                                    toast.error(
                                      err instanceof Error ? err.message : "Błąd zapisu daty"
                                    );
                                  }
                                }}
                                style={{
                                  background: "transparent",
                                  border: "none",
                                  color: mo.pickupDate
                                    ? "var(--text-secondary)"
                                    : "var(--text-muted)",
                                  fontSize: 11,
                                  padding: 0,
                                  cursor: "pointer",
                                  fontFamily: "inherit",
                                }}
                              />
                              {mo.pickupDate && (
                                <span style={{ display: "none" }}>
                                  {formatShortDatePl(mo.pickupDate)}
                                </span>
                              )}
                            </label>
                          </div>
                        </div>
                      </div>

                      {/* Status select + usuń */}
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                        <select
                          value={mo.status}
                          onChange={async (e) => {
                            try {
                              await updateOrder({
                                id: mo._id,
                                status: e.target.value as MachiningOrderStatus,
                              });
                              toast.success("Zmieniono status zamówienia");
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "Błąd zmiany statusu"
                              );
                            }
                          }}
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            padding: "3px 7px",
                            borderRadius: 6,
                            border: `1px solid ${statusInfo.border}`,
                            background: statusInfo.bg,
                            color: statusInfo.color,
                            cursor: "pointer",
                            fontFamily: "inherit",
                          }}
                        >
                          {STATUS_LIST.map((st) => (
                            <option key={st} value={st}>
                              {STATUS_META[st].label}
                            </option>
                          ))}
                        </select>

                        {confirmDeleteOrderId === mo._id ? (
                          <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await deleteOrder({ id: mo._id });
                                  if (addingForOrderId === mo._id) resetDraftItemForm();
                                  setConfirmDeleteOrderId(null);
                                  toast.success(`Usunięto zamówienie ${mo.orderNumber}`);
                                } catch (err) {
                                  toast.error(
                                    err instanceof Error ? err.message : "Błąd usuwania"
                                  );
                                }
                              }}
                              style={{
                                padding: "2px 6px",
                                borderRadius: 4,
                                border: "none",
                                background: "#dc2626",
                                color: "#fff",
                                fontSize: 10.5,
                                fontWeight: 600,
                                cursor: "pointer",
                              }}
                            >
                              Usuń
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteOrderId(null)}
                              style={{
                                padding: "2px 5px",
                                borderRadius: 4,
                                border: "1px solid var(--border-default)",
                                background: "transparent",
                                color: "var(--text-muted)",
                                fontSize: 10.5,
                                cursor: "pointer",
                              }}
                            >
                              Anuluj
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            title="Usuń zamówienie"
                            onClick={() => setConfirmDeleteOrderId(mo._id)}
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "var(--text-muted)",
                              cursor: "pointer",
                              padding: 4,
                              display: "inline-flex",
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Zawartość rozwiniętego zamówienia: lista pozycji + dodawanie */}
                    {isExpanded && (
                      <div style={{ padding: "8px 12px 12px" }}>
                        {mo.notes && (
                          <div
                            style={{
                              fontSize: 11,
                              color: "var(--text-muted)",
                              marginBottom: 8,
                              padding: "4px 8px",
                              borderRadius: 5,
                              background: "var(--overlay-subtle)",
                            }}
                          >
                            Uwagi: {mo.notes}
                          </div>
                        )}

                        {mo.items.length === 0 ? (
                          <div
                            style={{
                              fontSize: 11.5,
                              color: "var(--text-muted)",
                              padding: "8px 4px",
                            }}
                          >
                            Brak pozycji w tym zamówieniu.
                          </div>
                        ) : (
                          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                            {mo.items.map((item) => {
                              const isSelected = !addingForOrderId && selectedItemId === item._id;
                              const isEditing = editingItemId === item._id;
                              const rec = item.receivedQuantity ?? 0;
                              const isDone = rec >= item.quantity;

                              return (
                                <div
                                  key={item._id}
                                  onClick={() => {
                                    if (isEditing) return;
                                    if (addingForOrderId) resetDraftItemForm();
                                    setSelectedItemId(item._id);
                                  }}
                                  style={{
                                    padding: "8px 10px",
                                    borderRadius: 8,
                                    border: isSelected
                                      ? "1px solid var(--accent-primary, #d41d3c)"
                                      : "1px solid var(--border-default)",
                                    background: isSelected
                                      ? "rgba(212, 29, 60, 0.07)"
                                      : "var(--bg-base)",
                                    cursor: isEditing ? "default" : "pointer",
                                    transition: "border-color 0.12s, background 0.12s",
                                  }}
                                >
                                  {isEditing ? (
                                    <div
                                      onClick={(e) => e.stopPropagation()}
                                      style={{ display: "flex", flexDirection: "column", gap: 6 }}
                                    >
                                      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 6 }}>
                                        <input
                                          style={fieldInputStyle}
                                          placeholder="Nazwa pozycji *"
                                          value={editName}
                                          onChange={(e) => setEditName(e.target.value)}
                                        />
                                        <input
                                          style={fieldInputStyle}
                                          type="number"
                                          min="1"
                                          placeholder="Ilość *"
                                          value={editQty}
                                          onChange={(e) => setEditQty(e.target.value)}
                                        />
                                      </div>
                                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
                                        <input
                                          style={fieldInputStyle}
                                          type="number"
                                          min="1"
                                          placeholder="Długość (mm)"
                                          value={editLengthMm}
                                          onChange={(e) => setEditLengthMm(e.target.value)}
                                        />
                                        <input
                                          style={fieldInputStyle}
                                          placeholder="Materiał / grubość"
                                          value={editMaterial}
                                          onChange={(e) => setEditMaterial(e.target.value)}
                                        />
                                        <input
                                          style={fieldInputStyle}
                                          placeholder="Kolor RAL"
                                          value={editColor}
                                          onChange={(e) => setEditColor(e.target.value)}
                                        />
                                      </div>
                                      <input
                                        style={fieldInputStyle}
                                        placeholder="Uwagi do pozycji"
                                        value={editNotes}
                                        onChange={(e) => setEditNotes(e.target.value)}
                                      />
                                      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                                        <button
                                          type="button"
                                          onClick={() => setEditingItemId(null)}
                                          style={{
                                            padding: "4px 8px",
                                            borderRadius: 5,
                                            border: "1px solid var(--border-default)",
                                            background: "transparent",
                                            color: "var(--text-muted)",
                                            fontSize: 11,
                                            cursor: "pointer",
                                          }}
                                        >
                                          Anuluj
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void handleSaveItemEdit(item._id)}
                                          style={{
                                            padding: "4px 10px",
                                            borderRadius: 5,
                                            border: "none",
                                            background: "#238636",
                                            color: "#fff",
                                            fontSize: 11,
                                            fontWeight: 600,
                                            cursor: "pointer",
                                          }}
                                        >
                                          Zapisz
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                                      {/* Miniaturka szkicu CAD */}
                                      <div
                                        style={{
                                          width: 56,
                                          height: 44,
                                          borderRadius: 6,
                                          border: "1px solid var(--border-default)",
                                          background: "#ffffff",
                                          flexShrink: 0,
                                          display: "flex",
                                          alignItems: "center",
                                          justifyContent: "center",
                                          overflow: "hidden",
                                        }}
                                      >
                                        {item.drawingUrl ? (
                                          // eslint-disable-next-line @next/next/no-img-element
                                          <img
                                            src={item.drawingUrl}
                                            alt={item.name}
                                            style={{
                                              width: "100%",
                                              height: "100%",
                                              objectFit: "contain",
                                            }}
                                          />
                                        ) : (
                                          <ImageIcon size={16} color="#94a3b8" />
                                        )}
                                      </div>

                                      {/* Szczegóły pozycji */}
                                      <div style={{ flex: 1, minWidth: 0 }}>
                                        <div
                                          style={{
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "space-between",
                                            gap: 6,
                                          }}
                                        >
                                          <span
                                            style={{
                                              fontSize: 12.5,
                                              fontWeight: 600,
                                              color: "var(--text-primary)",
                                              overflow: "hidden",
                                              textOverflow: "ellipsis",
                                              whiteSpace: "nowrap",
                                            }}
                                          >
                                            {item.name}
                                          </span>
                                          <span
                                            style={{
                                              fontSize: 11.5,
                                              fontWeight: 700,
                                              fontFamily: "var(--mono)",
                                              color: "var(--text-primary)",
                                              flexShrink: 0,
                                            }}
                                          >
                                            {item.quantity} szt.
                                          </span>
                                        </div>

                                        {/* Tagi parametrów */}
                                        <div
                                          style={{
                                            display: "flex",
                                            flexWrap: "wrap",
                                            gap: 6,
                                            marginTop: 4,
                                            fontSize: 11,
                                            color: "var(--text-muted)",
                                          }}
                                        >
                                          {item.lengthMm && (
                                            <span style={{ fontFamily: "var(--mono)" }}>
                                              L={item.lengthMm} mm
                                            </span>
                                          )}
                                          {item.materialThickness && (
                                            <span>· {item.materialThickness}</span>
                                          )}
                                          {item.colorCode && <span>· {item.colorCode}</span>}
                                        </div>

                                        {item.notes && (
                                          <div
                                            style={{
                                              fontSize: 10.5,
                                              color: "var(--text-muted)",
                                              marginTop: 3,
                                            }}
                                          >
                                            {item.notes}
                                          </div>
                                        )}

                                        {/* Pasek akcji pozycji: odbiór, PNG, edycja, usuń */}
                                        <div
                                          onClick={(e) => e.stopPropagation()}
                                          style={{
                                            display: "flex",
                                            alignItems: "center",
                                            justifyContent: "space-between",
                                            gap: 8,
                                            marginTop: 6,
                                          }}
                                        >
                                          {/* Stepper odbioru */}
                                          <div
                                            style={{
                                              display: "inline-flex",
                                              alignItems: "center",
                                              gap: 4,
                                              fontSize: 11,
                                              color: isDone
                                                ? "var(--tone-success, #22c55e)"
                                                : "var(--text-muted)",
                                            }}
                                          >
                                            <button
                                              type="button"
                                              disabled={rec <= 0}
                                              onClick={() =>
                                                void updateItemReceipt({
                                                  itemId: item._id,
                                                  receivedQuantity: Math.max(0, rec - 1),
                                                })
                                              }
                                              style={{
                                                width: 18,
                                                height: 18,
                                                borderRadius: 4,
                                                border: "1px solid var(--border-default)",
                                                background: "var(--bg-surface)",
                                                color: "var(--text-secondary)",
                                                display: "inline-flex",
                                                alignItems: "center",
                                                justifyContent: "center",
                                                cursor: rec <= 0 ? "not-allowed" : "pointer",
                                                opacity: rec <= 0 ? 0.4 : 1,
                                              }}
                                            >
                                              <Minus size={10} />
                                            </button>
                                            <span style={{ fontFamily: "var(--mono)", fontWeight: 600 }}>
                                              {rec}/{item.quantity}
                                            </span>
                                            <button
                                              type="button"
                                              disabled={rec >= item.quantity}
                                              onClick={() =>
                                                void updateItemReceipt({
                                                  itemId: item._id,
                                                  receivedQuantity: Math.min(item.quantity, rec + 1),
                                                })
                                              }
                                              style={{
                                                width: 18,
                                                height: 18,
                                                borderRadius: 4,
                                                border: "1px solid var(--border-default)",
                                                background: "var(--bg-surface)",
                                                color: "var(--text-secondary)",
                                                display: "inline-flex",
                                                alignItems: "center",
                                                justifyContent: "center",
                                                cursor:
                                                  rec >= item.quantity ? "not-allowed" : "pointer",
                                                opacity: rec >= item.quantity ? 0.4 : 1,
                                              }}
                                            >
                                              <Plus size={10} />
                                            </button>
                                            {!isDone && (
                                              <button
                                                type="button"
                                                title="Oznacz jako odebrane w całości"
                                                onClick={() =>
                                                  void updateItemReceipt({
                                                    itemId: item._id,
                                                    receivedQuantity: item.quantity,
                                                  })
                                                }
                                                style={{
                                                  padding: "1px 5px",
                                                  borderRadius: 4,
                                                  border: "1px solid rgba(34, 197, 94, 0.35)",
                                                  background: "rgba(34, 197, 94, 0.12)",
                                                  color: "var(--tone-success, #22c55e)",
                                                  fontSize: 10,
                                                  fontWeight: 600,
                                                  cursor: "pointer",
                                                  display: "inline-flex",
                                                  alignItems: "center",
                                                  gap: 2,
                                                }}
                                              >
                                                <Check size={10} /> OK
                                              </button>
                                            )}
                                          </div>

                                          <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                                            {item.drawingUrl && (
                                              <a
                                                href={item.drawingUrl}
                                                download={`${mo.orderNumber.replace(/\//g, "-")}_${item.name}.png`}
                                                target="_blank"
                                                rel="noreferrer"
                                                title="Pobierz rysunek PNG"
                                                style={{
                                                  color: "var(--tone-info, #3b82f6)",
                                                  padding: 3,
                                                  display: "inline-flex",
                                                }}
                                              >
                                                <Download size={13} />
                                              </a>
                                            )}
                                            <button
                                              type="button"
                                              title="Edytuj parametry pozycji"
                                              onClick={() => startEditItem(item)}
                                              style={{
                                                background: "transparent",
                                                border: "none",
                                                color: "var(--text-muted)",
                                                padding: 3,
                                                cursor: "pointer",
                                                display: "inline-flex",
                                              }}
                                            >
                                              <Edit2 size={13} />
                                            </button>
                                            <button
                                              type="button"
                                              title="Usuń pozycję"
                                              onClick={async () => {
                                                try {
                                                  await removeItem({ itemId: item._id });
                                                  if (selectedItemId === item._id) {
                                                    setSelectedItemId(null);
                                                  }
                                                  toast.success("Usunięto pozycję");
                                                } catch (err) {
                                                  toast.error(
                                                    err instanceof Error
                                                      ? err.message
                                                      : "Błąd usuwania pozycji"
                                                  );
                                                }
                                              }}
                                              style={{
                                                background: "transparent",
                                                border: "none",
                                                color: "var(--text-muted)",
                                                padding: 3,
                                                cursor: "pointer",
                                                display: "inline-flex",
                                              }}
                                            >
                                              <Trash2 size={13} />
                                            </button>
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Inline formularz dodawania nowej pozycji */}
                        {addingForOrderId === mo._id ? (
                          <form
                            onSubmit={handleSaveNewItem}
                            style={{
                              marginTop: 8,
                              padding: 10,
                              borderRadius: 8,
                              border: "1px dashed var(--accent-primary, #d41d3c)",
                              background: "var(--bg-elevated)",
                              display: "flex",
                              flexDirection: "column",
                              gap: 7,
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                fontSize: 11.5,
                                fontWeight: 700,
                                color: "var(--text-primary)",
                              }}
                            >
                              <span>Nowa pozycja w {mo.orderNumber}</span>
                              {draftCadPreviewUrl ? (
                                <span
                                  style={{
                                    fontSize: 10.5,
                                    color: "var(--tone-success, #22c55e)",
                                    fontWeight: 600,
                                  }}
                                >
                                  ✓ Szkic CAD przypięty
                                </span>
                              ) : (
                                <span style={{ fontSize: 10.5, color: "var(--text-muted)", fontWeight: 500 }}>
                                  Narysuj profil po prawej i kliknij „Przypnij szkic”
                                </span>
                              )}
                            </div>

                            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 6 }}>
                              <input
                                style={fieldInputStyle}
                                placeholder="Nazwa obróbki (np. Ogniomur, Parapet) *"
                                value={draftName}
                                onChange={(e) => setDraftName(e.target.value)}
                                autoFocus
                              />
                              <input
                                style={fieldInputStyle}
                                type="number"
                                min="1"
                                placeholder="Ilość (szt.) *"
                                value={draftQty}
                                onChange={(e) => setDraftQty(e.target.value)}
                              />
                            </div>

                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
                              <input
                                style={fieldInputStyle}
                                type="number"
                                min="1"
                                placeholder="Długość (mm)"
                                value={draftLengthMm}
                                onChange={(e) => setDraftLengthMm(e.target.value)}
                              />
                              <input
                                style={fieldInputStyle}
                                placeholder="Blacha / grubość"
                                value={draftMaterial}
                                onChange={(e) => setDraftMaterial(e.target.value)}
                              />
                              <input
                                style={fieldInputStyle}
                                placeholder="Kolor RAL"
                                value={draftColor}
                                onChange={(e) => setDraftColor(e.target.value)}
                              />
                            </div>

                            <input
                              style={fieldInputStyle}
                              placeholder="Uwagi (opcjonalnie)"
                              value={draftNotes}
                              onChange={(e) => setDraftNotes(e.target.value)}
                            />

                            <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                              <button
                                type="button"
                                onClick={resetDraftItemForm}
                                style={{
                                  padding: "4px 10px",
                                  borderRadius: 5,
                                  border: "1px solid var(--border-default)",
                                  background: "transparent",
                                  color: "var(--text-secondary)",
                                  fontSize: 11.5,
                                  cursor: "pointer",
                                }}
                              >
                                Anuluj
                              </button>
                              <button
                                type="submit"
                                disabled={savingItem}
                                style={{
                                  padding: "4px 12px",
                                  borderRadius: 5,
                                  border: "none",
                                  background: "#238636",
                                  color: "#fff",
                                  fontSize: 11.5,
                                  fontWeight: 600,
                                  cursor: savingItem ? "wait" : "pointer",
                                }}
                              >
                                {savingItem ? "Zapisywanie…" : "Dodaj pozycję"}
                              </button>
                            </div>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedItemId(null);
                              setAddingForOrderId(mo._id);
                            }}
                            style={{
                              marginTop: 8,
                              width: "100%",
                              padding: "6px 10px",
                              borderRadius: 6,
                              border: "1px dashed var(--border-default)",
                              background: "transparent",
                              color: "var(--text-secondary)",
                              fontSize: 11.5,
                              fontWeight: 600,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: 5,
                            }}
                          >
                            <Plus size={13} /> Dodaj pozycję do {mo.orderNumber}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ═══ PRAWA KOLUMNA: EDYTOR CAD (PaintEditor) ═══ */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            background: "var(--bg-base)",
            padding: 12,
            gap: 10,
            minWidth: 0,
          }}
        >
          {/* Pasek kontekstu CAD */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              padding: "7px 12px",
              borderRadius: 8,
              background: "var(--bg-surface)",
              border: "1px solid var(--border-default)",
              fontSize: 12,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: addingForOrder
                    ? "#f59e0b"
                    : selectedContext
                      ? "#22c55e"
                      : "var(--text-muted)",
                  flexShrink: 0,
                }}
              />
              {addingForOrder ? (
                <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>
                  Nowy szkic CAD dla pozycji w{" "}
                  <span style={{ fontFamily: "var(--mono)" }}>{addingForOrder.orderNumber}</span>
                </span>
              ) : selectedContext ? (
                <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>
                  Edycja szkicu: {selectedContext.item.name}{" "}
                  <span style={{ color: "var(--text-muted)", fontWeight: 500, fontFamily: "var(--mono)" }}>
                    ({selectedContext.order.orderNumber})
                  </span>
                </span>
              ) : (
                <span style={{ color: "var(--text-muted)" }}>
                  Wybierz pozycję po lewej lub kliknij „+ Dodaj pozycję”, aby przypisać rysunek CAD
                </span>
              )}
            </div>

            {selectedContext?.item.drawingUrl && !addingForOrder && (
              <a
                href={selectedContext.item.drawingUrl}
                download={`${selectedContext.order.orderNumber.replace(/\//g, "-")}_${selectedContext.item.name}.png`}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: "var(--tone-info, #3b82f6)",
                  textDecoration: "none",
                }}
              >
                <Download size={13} /> Pobierz zapisany PNG
              </a>
            )}
          </div>

          <PaintEditor
            onApply={handleCadApply}
            initialData={activeCadInitialData}
            resetKey={cadResetKey}
            exportFormat="png"
            applyLabel={
              cadSaving
                ? "Zapisywanie…"
                : addingForOrder
                  ? "Przypnij szkic do nowej pozycji"
                  : selectedContext
                    ? "Zapisz szkic do pozycji"
                    : "Zatwierdź Szkic"
            }
          />
        </div>
      </div>
    </section>
  );
}
