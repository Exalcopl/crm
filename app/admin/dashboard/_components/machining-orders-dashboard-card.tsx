"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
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
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  Check,
  ChevronRight,
  Download,
  Edit2,
  Image as ImageIcon,
  Layers,
  Minus,
  Plus,
  Search,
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

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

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

interface CrmOrderOption {
  _id: Id<"orders">;
  orderNumber: string;
  clientName: string;
}

function CrmOrderAutocomplete({
  orders,
  value,
  onChange,
}: {
  orders: CrmOrderOption[];
  value: string;
  onChange: (orderId: string) => void;
}) {
  const selected = orders.find((o) => o._id === value) ?? null;
  const [queryText, setQueryText] = useState("");
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const suggestions = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return orders.slice(0, 12);
    return orders
      .filter(
        (o) =>
          o.orderNumber.toLowerCase().includes(q) ||
          o.clientName.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [orders, queryText]);

  return (
    <div ref={wrapperRef} style={{ position: "relative" }}>
      <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
        <Search
          size={13}
          style={{
            position: "absolute",
            left: 9,
            color: "var(--text-muted)",
            pointerEvents: "none",
          }}
        />
        <input
          type="text"
          style={{
            ...fieldInputStyle,
            paddingLeft: 28,
            paddingRight: selected ? 26 : 9,
          }}
          placeholder="Wpisz numer zlecenia lub klienta…"
          value={open ? queryText : selected ? `${selected.orderNumber} — ${selected.clientName}` : queryText}
          onFocus={() => {
            setQueryText("");
            setOpen(true);
          }}
          onChange={(e) => {
            setQueryText(e.target.value);
            if (!open) setOpen(true);
            if (!e.target.value.trim() && value) {
              onChange("");
            }
          }}
        />
        {selected && (
          <button
            type="button"
            title="Wyczyść zlecenie CRM"
            onClick={() => {
              onChange("");
              setQueryText("");
              setOpen(false);
            }}
            style={{
              position: "absolute",
              right: 6,
              background: "transparent",
              border: "none",
              color: "var(--text-muted)",
              cursor: "pointer",
              padding: 2,
              display: "inline-flex",
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>

      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            left: 0,
            right: 0,
            zIndex: 50,
            maxHeight: 220,
            overflowY: "auto",
            background: "var(--bg-surface)",
            border: "1px solid var(--border-default)",
            borderRadius: 8,
            boxShadow: "0 10px 24px rgba(0,0,0,0.22)",
          }}
        >
          {suggestions.length === 0 ? (
            <div
              style={{
                padding: "10px 12px",
                fontSize: 11.5,
                color: "var(--text-muted)",
              }}
            >
              Brak pasujących zleceń CRM
            </div>
          ) : (
            suggestions.map((o) => {
              const isChosen = o._id === value;
              return (
                <button
                  key={o._id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onChange(o._id);
                    setQueryText("");
                    setOpen(false);
                  }}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "7px 10px",
                    border: "none",
                    borderBottom: "1px solid var(--border-default)",
                    background: isChosen ? "rgba(212, 29, 60, 0.08)" : "transparent",
                    color: "var(--text-primary)",
                    fontSize: 12,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <span style={{ fontFamily: "var(--mono)", fontWeight: 700, flexShrink: 0 }}>
                    {o.orderNumber}
                  </span>
                  <span
                    style={{
                      color: "var(--text-muted)",
                      fontSize: 11.5,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {o.clientName}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

export function MachiningOrdersDashboardCard() {
  const orders = useQuery(api.machiningOrders.listForDashboard);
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
  const [activeOrderId, setActiveOrderId] = useState<Id<"machiningOrders"> | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);

  // Formularz nowego zamówienia
  const [showNewOrderForm, setShowNewOrderForm] = useState(false);
  const [newCrmOrderId, setNewCrmOrderId] = useState("");
  const [newOrderDate, setNewOrderDate] = useState(() => todayIso());
  const [newPickupDate, setNewPickupDate] = useState("");
  const [newStatus, setNewStatus] = useState<MachiningOrderStatus>("utworzono");
  const [creatingOrder, setCreatingOrder] = useState(false);

  // Aktywna pozycja wybrana do edycji w CAD po prawej
  const [selectedItemId, setSelectedItemId] = useState<Id<"machiningOrderItems"> | null>(null);
  const [cadSaving, setCadSaving] = useState(false);

  // Formularz dodawania nowej pozycji (w otwartym zamówieniu)
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftQty, setDraftQty] = useState("1");
  const [draftLengthMm, setDraftLengthMm] = useState("");
  const [draftMaterial, setDraftMaterial] = useState("");
  const [draftColor, setDraftColor] = useState("");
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

  const activeOrder =
    activeOrderId && orders ? (orders.find((o) => o._id === activeOrderId) ?? null) : null;

  const selectedItem =
    activeOrder && selectedItemId
      ? (activeOrder.items.find((x) => x._id === selectedItemId) ?? null)
      : null;

  const activeCadInitialData = isAddingItem
    ? draftCadData
    : selectedItem
      ? parseCadData(selectedItem.cadDataJson)
      : null;

  const cadResetKey = isAddingItem
    ? `new-${activeOrder?._id ?? "none"}`
    : selectedItem
      ? `item-${selectedItem._id}`
      : `order-idle-${activeOrder?._id ?? "none"}`;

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
    setIsAddingItem(false);
    setDraftName("");
    setDraftQty("1");
    setDraftLengthMm("");
    setDraftMaterial("");
    setDraftColor("");
    setDraftCadFile(null);
    setDraftCadPreviewUrl(null);
    setDraftCadData(null);
  }

  function openOrderWorkspace(mo: NonNullable<typeof orders>[number]) {
    resetDraftItemForm();
    setEditingItemId(null);
    setShowNewOrderForm(false);
    setActiveOrderId(mo._id);
    if (mo.items.length > 0) {
      setSelectedItemId(mo.items[0]!._id);
      setIsAddingItem(false);
    } else {
      setSelectedItemId(null);
      setIsAddingItem(true);
    }
  }

  function closeOrderWorkspace() {
    resetDraftItemForm();
    setEditingItemId(null);
    setSelectedItemId(null);
    setActiveOrderId(null);
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    setCreatingOrder(true);
    try {
      const res = await createOrder({
        orderId: newCrmOrderId ? (newCrmOrderId as Id<"orders">) : undefined,
        orderDate: newOrderDate || undefined,
        pickupDate: newPickupDate || undefined,
        status: newStatus,
      });
      toast.success(`Utworzono zamówienie ${res.orderNumber} — możesz teraz dodać i narysować pozycje`);
      setShowNewOrderForm(false);
      setNewCrmOrderId("");
      setNewOrderDate(todayIso());
      setNewPickupDate("");
      setNewStatus("utworzono");
      resetDraftItemForm();
      setActiveOrderId(res.id);
      setSelectedItemId(null);
      setIsAddingItem(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd tworzenia zamówienia");
    } finally {
      setCreatingOrder(false);
    }
  }

  async function handleSaveNewItem(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrder) return;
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
        machiningOrderId: activeOrder._id,
        name: draftName.trim(),
        quantity: qty,
        lengthMm: parsedLen && Number.isFinite(parsedLen) && parsedLen > 0 ? parsedLen : undefined,
        materialThickness: draftMaterial.trim() || undefined,
        colorCode: draftColor.trim() || undefined,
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
    if (isAddingItem && activeOrder) {
      if (draftCadPreviewUrl) URL.revokeObjectURL(draftCadPreviewUrl);
      setDraftCadFile(file);
      setDraftCadPreviewUrl(URL.createObjectURL(file));
      setDraftCadData(cadData ?? null);
      toast.success("Szkic CAD przypięty do nowej pozycji — kliknij „Dodaj pozycję”, aby zapisać");
      return;
    }

    if (selectedItem) {
      setCadSaving(true);
      try {
        const storageId = await uploadDrawingFile(file);
        await updateItem({
          itemId: selectedItem._id,
          drawingStorageId: storageId,
          cadDataJson: cadData ? JSON.stringify(cadData) : undefined,
        });
        toast.success(`Zapisano rysunek CAD dla „${selectedItem.name}”`);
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
        overflow: "visible",
        boxShadow: "var(--shadow-card, 0 1px 3px rgba(0,0,0,0.08))",
      }}
    >
      {/* ─── NAGŁÓWEK KONTENERA ─────────────────────────────────────────── */}
      <div
        style={{
          padding: "14px 18px",
          borderBottom: "1px solid var(--border-default)",
          borderTopLeftRadius: 12,
          borderTopRightRadius: 12,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          background: "var(--bg-elevated)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          {activeOrder ? (
            <button
              type="button"
              onClick={closeOrderWorkspace}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "5px 10px",
                borderRadius: 7,
                border: "1px solid var(--border-default)",
                background: "var(--bg-surface)",
                color: "var(--text-primary)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <ArrowLeft size={14} />
              <span>Lista zamówień</span>
            </button>
          ) : null}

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
              {activeOrder ? `Obróbka: ${activeOrder.orderNumber}` : "Zamówienia na obróbkę"}
            </h2>
            {!activeOrder && (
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
            )}
          </div>

          {/* W widoku listy: pigułki statusów */}
          {!activeOrder && (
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
          )}

          {/* W widoku wybranego zamówienia: link do zlecenia CRM */}
          {activeOrder?.crmOrder && (
            <Link
              href={`/admin/zlecenia/${activeOrder.crmOrder._id}`}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                fontSize: 11.5,
                fontWeight: 600,
                color: "var(--tone-info, #3b82f6)",
                textDecoration: "none",
              }}
            >
              <span>
                {activeOrder.crmOrder.orderNumber} ({activeOrder.crmOrder.clientName})
              </span>
              <ArrowUpRight size={12} />
            </Link>
          )}
        </div>

        {/* Prawa strona nagłówka */}
        {!activeOrder ? (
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
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                fontSize: 11.5,
                color: "var(--text-muted)",
                background: "var(--bg-surface)",
                border: "1px solid var(--border-default)",
                borderRadius: 6,
                padding: "3px 8px",
              }}
              title="Termin zamówienia"
            >
              <Calendar size={12} />
              <span>Zam.:</span>
              <input
                type="date"
                value={activeOrder.orderDate ?? ""}
                onChange={async (e) => {
                  try {
                    await updateOrder({
                      id: activeOrder._id,
                      orderDate: e.target.value || null,
                    });
                    toast.success("Zaktualizowano termin zamówienia");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Błąd zapisu daty");
                  }
                }}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--text-primary)",
                  fontSize: 11.5,
                  padding: 0,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              />
            </label>

            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                fontSize: 11.5,
                color: "var(--text-muted)",
                background: "var(--bg-surface)",
                border: "1px solid var(--border-default)",
                borderRadius: 6,
                padding: "3px 8px",
              }}
              title="Termin odbioru"
            >
              <Calendar size={12} />
              <span>Odb.:</span>
              <input
                type="date"
                value={activeOrder.pickupDate ?? ""}
                onChange={async (e) => {
                  try {
                    await updateOrder({
                      id: activeOrder._id,
                      pickupDate: e.target.value || null,
                    });
                    toast.success("Zaktualizowano termin odbioru");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Błąd zapisu daty");
                  }
                }}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--text-primary)",
                  fontSize: 11.5,
                  padding: 0,
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              />
            </label>

            <select
              value={activeOrder.status}
              onChange={async (e) => {
                try {
                  await updateOrder({
                    id: activeOrder._id,
                    status: e.target.value as MachiningOrderStatus,
                  });
                  toast.success("Zmieniono status zamówienia");
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Błąd zmiany statusu");
                }
              }}
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                padding: "4px 9px",
                borderRadius: 6,
                border: `1px solid ${STATUS_META[activeOrder.status].border}`,
                background: STATUS_META[activeOrder.status].bg,
                color: STATUS_META[activeOrder.status].color,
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
          </div>
        )}
      </div>

      {/* ─── ETAP 1: LISTA ZAMÓWIEŃ (PEŁNA SZEROKOŚĆ, BEZ CAD) ──────────── */}
      {!activeOrder ? (
        <div>
          {/* Formularz utworzenia nowego zamówienia */}
          {showNewOrderForm && (
            <form
              onSubmit={handleCreateOrder}
              style={{
                padding: "16px 18px",
                borderBottom: "1px solid var(--border-default)",
                background: "var(--bg-elevated)",
                display: "flex",
                flexDirection: "column",
                gap: 12,
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)" }}>
                Nowe zamówienie na obróbkę
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(240px, 1.5fr) 1fr 1fr 1fr",
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                    fontSize: 11,
                    color: "var(--text-muted)",
                  }}
                >
                  <span>Zlecenie CRM</span>
                  <CrmOrderAutocomplete
                    orders={crmOrders}
                    value={newCrmOrderId}
                    onChange={setNewCrmOrderId}
                  />
                </div>

                <label
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                    fontSize: 11,
                    color: "var(--text-muted)",
                  }}
                >
                  <span>Termin zamówienia</span>
                  <input
                    type="date"
                    style={fieldInputStyle}
                    value={newOrderDate}
                    onChange={(e) => setNewOrderDate(e.target.value)}
                  />
                </label>

                <label
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                    fontSize: 11,
                    color: "var(--text-muted)",
                  }}
                >
                  <span>Termin odbioru</span>
                  <input
                    type="date"
                    style={fieldInputStyle}
                    value={newPickupDate}
                    onChange={(e) => setNewPickupDate(e.target.value)}
                  />
                </label>

                <label
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                    fontSize: 11,
                    color: "var(--text-muted)",
                  }}
                >
                  <span>Status</span>
                  <select
                    style={fieldInputStyle}
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as MachiningOrderStatus)}
                  >
                    {STATUS_LIST.map((st) => (
                      <option key={st} value={st}>
                        {STATUS_META[st].label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setShowNewOrderForm(false)}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 6,
                    border: "1px solid var(--border-default)",
                    background: "transparent",
                    color: "var(--text-secondary)",
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={creatingOrder}
                  style={{
                    padding: "6px 14px",
                    borderRadius: 6,
                    border: "none",
                    background: "#238636",
                    color: "#ffffff",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: creatingOrder ? "wait" : "pointer",
                  }}
                >
                  {creatingOrder ? "Tworzenie…" : "Utwórz i przejdź do rysowania pozycji →"}
                </button>
              </div>
            </form>
          )}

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
                padding: "32px 20px",
                textAlign: "center",
                color: "var(--text-muted)",
                fontSize: 12.5,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 8,
              }}
            >
              <Layers size={24} style={{ opacity: 0.4 }} />
              <div>
                {orders.length === 0
                  ? "Brak zamówień na obróbkę. Kliknij „+ Nowe zamówienie”, aby utworzyć pierwsze zamówienie i narysować pozycje."
                  : "Brak zamówień w wybranym filtrze statusu."}
              </div>
            </div>
          ) : (
            <div>
              {filteredOrders.map((mo) => {
                const statusInfo = STATUS_META[mo.status];
                return (
                  <div
                    key={mo._id}
                    onClick={() => openOrderWorkspace(mo)}
                    style={{
                      padding: "11px 18px",
                      borderBottom: "1px solid var(--border-default)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      cursor: "pointer",
                      transition: "background 0.12s",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        minWidth: 0,
                        flex: 1,
                        flexWrap: "wrap",
                      }}
                    >
                      <span
                        style={{
                          fontFamily: "var(--mono)",
                          fontWeight: 700,
                          fontSize: 13,
                          color: "var(--text-primary)",
                        }}
                      >
                        {mo.orderNumber}
                      </span>

                      {mo.crmOrder && (
                        <Link
                          href={`/admin/zlecenia/${mo.crmOrder._id}`}
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 3,
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: "var(--tone-info, #3b82f6)",
                            textDecoration: "none",
                          }}
                        >
                          <span>
                            {mo.crmOrder.orderNumber} · {mo.crmOrder.clientName}
                          </span>
                          <ArrowUpRight size={11} />
                        </Link>
                      )}

                      <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                        Pozycji: <b>{mo.items.length}</b> ({mo.receivedPieces}/{mo.totalPieces} szt.)
                      </span>

                      {mo.orderDate && (
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            fontSize: 11.5,
                            color: "var(--text-muted)",
                          }}
                        >
                          <Calendar size={11} />
                          Zam.: {formatShortDatePl(mo.orderDate)}
                        </span>
                      )}

                      {mo.pickupDate && (
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            fontSize: 11.5,
                            color: "var(--text-secondary)",
                          }}
                        >
                          <Calendar size={11} />
                          Odb.: {formatShortDatePl(mo.pickupDate)}
                        </span>
                      )}
                    </div>

                    <div
                      onClick={(e) => e.stopPropagation()}
                      style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}
                    >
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
                          padding: "3px 8px",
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

                      <button
                        type="button"
                        onClick={() => openOrderWorkspace(mo)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "4px 9px",
                          borderRadius: 6,
                          border: "1px solid var(--border-default)",
                          background: "var(--bg-elevated)",
                          color: "var(--text-primary)",
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        <span>Pozycje i CAD</span>
                        <ChevronRight size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* ─── ETAP 2: SPLIT-VIEW WYBRANEGO ZAMÓWIENIA (POZYCJE | AUTOCAD) ─── */
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(360px, 42%) minmax(0, 1fr)",
            alignItems: "stretch",
            minHeight: 620,
          }}
        >
          {/* ═══ LEWA KOLUMNA: POZYCJE WYBRANEGO ZAMÓWIENIA ═══ */}
          <div
            style={{
              borderRight: "1px solid var(--border-default)",
              display: "flex",
              flexDirection: "column",
              maxHeight: 780,
              overflowY: "auto",
              padding: 14,
              gap: 10,
              background: "var(--bg-surface)",
              borderBottomLeftRadius: 12,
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
                  fontSize: 12,
                  fontWeight: 700,
                  color: "var(--text-secondary)",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                }}
              >
                Pozycje ({activeOrder.items.length}) · {activeOrder.receivedPieces}/
                {activeOrder.totalPieces} szt.
              </span>
              {!isAddingItem && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedItemId(null);
                    setEditingItemId(null);
                    setIsAddingItem(true);
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "4px 10px",
                    borderRadius: 6,
                    border: "none",
                    background: "#d41d3c",
                    color: "#ffffff",
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <Plus size={13} /> Dodaj pozycję
                </button>
              )}
            </div>

            {/* Formularz dodawania nowej pozycji */}
            {isAddingItem && (
              <form
                onSubmit={handleSaveNewItem}
                style={{
                  padding: 12,
                  borderRadius: 8,
                  border: "1px dashed var(--accent-primary, #d41d3c)",
                  background: "var(--bg-elevated)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    fontSize: 12,
                    fontWeight: 700,
                    color: "var(--text-primary)",
                  }}
                >
                  <span>Nowa pozycja obróbki</span>
                  {draftCadPreviewUrl ? (
                    <span style={{ fontSize: 11, color: "var(--tone-success, #22c55e)" }}>
                      ✓ Szkic CAD przypięty
                    </span>
                  ) : (
                    <span style={{ fontSize: 10.5, color: "var(--text-muted)", fontWeight: 500 }}>
                      Narysuj profil po prawej →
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

                <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
                  <button
                    type="button"
                    onClick={resetDraftItemForm}
                    style={{
                      padding: "5px 10px",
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
                      padding: "5px 12px",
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
            )}

            {/* Lista pozycji */}
            {activeOrder.items.length === 0 ? (
              !isAddingItem && (
                <div
                  style={{
                    padding: "24px 12px",
                    textAlign: "center",
                    fontSize: 12,
                    color: "var(--text-muted)",
                  }}
                >
                  Brak pozycji w tym zamówieniu. Kliknij „+ Dodaj pozycję”, aby dodać pierwszą obróbkę.
                </div>
              )
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {activeOrder.items.map((item) => {
                  const isSelected = !isAddingItem && selectedItemId === item._id;
                  const isEditing = editingItemId === item._id;
                  const rec = item.receivedQuantity ?? 0;
                  const isDone = rec >= item.quantity;

                  return (
                    <div
                      key={item._id}
                      onClick={() => {
                        if (isEditing) return;
                        if (isAddingItem) resetDraftItemForm();
                        setSelectedItemId(item._id);
                      }}
                      style={{
                        padding: "9px 10px",
                        borderRadius: 8,
                        border: isSelected
                          ? "1px solid var(--accent-primary, #d41d3c)"
                          : "1px solid var(--border-default)",
                        background: isSelected ? "rgba(212, 29, 60, 0.07)" : "var(--bg-base)",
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
                              width: 58,
                              height: 46,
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
                                style={{ width: "100%", height: "100%", objectFit: "contain" }}
                              />
                            ) : (
                              <ImageIcon size={16} color="#94a3b8" />
                            )}
                          </div>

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
                              {item.materialThickness && <span>· {item.materialThickness}</span>}
                              {item.colorCode && <span>· {item.colorCode}</span>}
                            </div>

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
                                    cursor: rec >= item.quantity ? "not-allowed" : "pointer",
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
                                    download={`${activeOrder.orderNumber.replace(/\//g, "-")}_${item.name}.png`}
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
                                        err instanceof Error ? err.message : "Błąd usuwania pozycji"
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
              borderBottomRightRadius: 12,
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
                    background: isAddingItem
                      ? "#f59e0b"
                      : selectedItem
                        ? "#22c55e"
                        : "var(--text-muted)",
                    flexShrink: 0,
                  }}
                />
                {isAddingItem ? (
                  <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>
                    Nowy szkic CAD dla pozycji w{" "}
                    <span style={{ fontFamily: "var(--mono)" }}>{activeOrder.orderNumber}</span>
                  </span>
                ) : selectedItem ? (
                  <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>
                    Edycja szkicu: {selectedItem.name}
                  </span>
                ) : (
                  <span style={{ color: "var(--text-muted)" }}>
                    Wybierz pozycję po lewej lub kliknij „+ Dodaj pozycję”, aby rysować
                  </span>
                )}
              </div>

              {selectedItem?.drawingUrl && !isAddingItem && (
                <a
                  href={selectedItem.drawingUrl}
                  download={`${activeOrder.orderNumber.replace(/\//g, "-")}_${selectedItem.name}.png`}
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
                  : isAddingItem
                    ? "Przypnij szkic do nowej pozycji"
                    : selectedItem
                      ? "Zapisz szkic do pozycji"
                      : "Zatwierdź Szkic"
              }
            />
          </div>
        </div>
      )}
    </section>
  );
}
