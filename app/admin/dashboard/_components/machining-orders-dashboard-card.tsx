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
import { CadMiniPreview } from "@/app/admin/produkty/_components/CadMiniPreview";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCheck,
  ChevronRight,
  Circle,
  Download,
  Image as ImageIcon,
  Layers,
  Lock,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";

type VisibleMachiningStatus = Exclude<MachiningOrderStatus, "utworzono">;
type StatusFilter = "active" | "odebrane";

function normalizeStatus(status: MachiningOrderStatus): VisibleMachiningStatus {
  return status === "utworzono" ? "do_zamowienia" : status;
}

const STATUS_META: Record<
  VisibleMachiningStatus,
  { label: string; color: string; bg: string; border: string }
> = {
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

const STATUS_LIST: VisibleMachiningStatus[] = [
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
          value={
            open
              ? queryText
              : selected
                ? `${selected.orderNumber} — ${selected.clientName}`
                : queryText
          }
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

function ItemNameField({
  initialValue,
  disabled,
  onSave,
}: {
  initialValue: string;
  disabled: boolean;
  onSave: (value: string) => Promise<void>;
}) {
  const [value, setValue] = useState(initialValue);

  if (disabled) {
    return (
      <div
        style={{
          fontSize: 13,
          fontWeight: 700,
          color: "var(--text-primary)",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {initialValue}
      </div>
    );
  }

  return (
    <input
      type="text"
      value={value}
      placeholder="Nazwa pozycji…"
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          setValue(initialValue);
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        const trimmed = value.trim();
        if (!trimmed) {
          setValue(initialValue);
          return;
        }
        if (trimmed !== initialValue.trim()) {
          void onSave(trimmed);
        }
      }}
      style={{
        width: "100%",
        background: "transparent",
        border: "1px solid transparent",
        borderRadius: 5,
        padding: "2px 5px",
        marginLeft: -5,
        fontSize: 13,
        fontWeight: 700,
        color: "var(--text-primary)",
        outline: "none",
        fontFamily: "inherit",
      }}
      onFocus={(e) => {
        e.currentTarget.style.background = "var(--bg-surface)";
        e.currentTarget.style.borderColor = "var(--border-default)";
      }}
      onBlurCapture={(e) => {
        e.currentTarget.style.background = "transparent";
        e.currentTarget.style.borderColor = "transparent";
      }}
    />
  );
}

function summarizeCadDimensions(cadDataJson?: string): string | null {
  const cad = parseCadData(cadDataJson);
  if (!cad || cad.nodes.length < 2) return null;
  const labels = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M"];
  const parts: string[] = [];
  for (let i = 0; i < cad.nodes.length - 1; i++) {
    const p1 = cad.nodes[i]!;
    const p2 = cad.nodes[i + 1]!;
    const custom = cad.segmentCustoms?.[i];
    const lenMm =
      custom?.lengthMm !== undefined
        ? custom.lengthMm
        : Math.round(Math.hypot(p2.x - p1.x, p2.y - p1.y) * (cad.scaleFactor || 1));
    const lbl = custom?.label || labels[i] || `L${i + 1}`;
    parts.push(`${lbl}: ${lenMm} mm`);
  }
  return parts.join(" · ");
}

function ItemQuantityLengthFields({
  initialQuantity,
  initialLengthMm,
  disabled,
  onSaveQuantity,
  onSaveLengthMm,
}: {
  initialQuantity: number;
  initialLengthMm?: number;
  disabled: boolean;
  onSaveQuantity: (quantity: number) => Promise<void>;
  onSaveLengthMm: (lengthMm: number | null) => Promise<void>;
}) {
  const [qtyStr, setQtyStr] = useState(String(initialQuantity));
  const [lenStr, setLenStr] = useState(initialLengthMm !== undefined ? String(initialLengthMm) : "");

  if (disabled) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 11.5, fontFamily: "var(--mono)", color: "var(--text-secondary)" }}>
        <span>{initialQuantity} szt.</span>
        {initialLengthMm !== undefined && <span>· L = {initialLengthMm} mm</span>}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <label
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          fontSize: 11,
          color: "var(--text-muted)",
          background: "var(--bg-surface)",
          border: "1px solid var(--border-default)",
          borderRadius: 5,
          padding: "2px 6px",
        }}
      >
        <span>Ilość:</span>
        <input
          type="number"
          min={0.01}
          step="any"
          value={qtyStr}
          onChange={(e) => setQtyStr(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setQtyStr(String(initialQuantity));
              e.currentTarget.blur();
            }
          }}
          onBlur={() => {
            const parsed = Number(qtyStr.replace(",", "."));
            if (!Number.isFinite(parsed) || parsed <= 0) {
              setQtyStr(String(initialQuantity));
              return;
            }
            const rounded = Math.round(parsed * 100) / 100;
            if (rounded !== initialQuantity) {
              void onSaveQuantity(rounded);
            }
          }}
          style={{
            width: 52,
            background: "transparent",
            border: "none",
            outline: "none",
            color: "var(--text-primary)",
            fontSize: 11.5,
            fontFamily: "var(--mono)",
            fontWeight: 600,
            textAlign: "right",
          }}
        />
        <span>szt.</span>
      </label>

      <label
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          fontSize: 11,
          color: "var(--text-muted)",
          background: "var(--bg-surface)",
          border: "1px solid var(--border-default)",
          borderRadius: 5,
          padding: "2px 6px",
        }}
      >
        <span>Długość:</span>
        <input
          type="number"
          min={0}
          step="any"
          placeholder="—"
          value={lenStr}
          onChange={(e) => setLenStr(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              setLenStr(initialLengthMm !== undefined ? String(initialLengthMm) : "");
              e.currentTarget.blur();
            }
          }}
          onBlur={() => {
            const trimmed = lenStr.trim();
            if (!trimmed) {
              if (initialLengthMm !== undefined) {
                void onSaveLengthMm(null);
              }
              return;
            }
            const parsed = Number(trimmed.replace(",", "."));
            if (!Number.isFinite(parsed) || parsed <= 0) {
              setLenStr(initialLengthMm !== undefined ? String(initialLengthMm) : "");
              return;
            }
            const rounded = Math.round(parsed * 10) / 10;
            if (rounded !== initialLengthMm) {
              void onSaveLengthMm(rounded);
            }
          }}
          style={{
            width: 64,
            background: "transparent",
            border: "none",
            outline: "none",
            color: "var(--text-primary)",
            fontSize: 11.5,
            fontFamily: "var(--mono)",
            fontWeight: 600,
            textAlign: "right",
          }}
        />
        <span>mm</span>
      </label>
    </div>
  );
}

function ItemDescriptionField({
  initialValue,
  disabled,
  onSave,
}: {
  initialValue: string;
  disabled: boolean;
  onSave: (value: string) => Promise<void>;
}) {
  const [value, setValue] = useState(initialValue);

  if (disabled) {
    if (!initialValue.trim()) return null;
    return (
      <div
        style={{
          width: "100%",
          fontSize: 11.5,
          color: "var(--text-secondary)",
          whiteSpace: "pre-wrap",
          padding: "4px 2px 0",
        }}
      >
        {initialValue}
      </div>
    );
  }

  return (
    <textarea
      value={value}
      rows={2}
      placeholder="Opis pozycji (np. wymiary, wykończenie, uwagi dla podwykonawcy)…"
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => {
        if (value.trim() !== initialValue.trim()) {
          void onSave(value);
        }
      }}
      style={{
        ...fieldInputStyle,
        width: "100%",
        resize: "vertical",
        minHeight: 38,
        lineHeight: 1.35,
      }}
    />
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
  const receiveAllItems = useMutation(api.machiningOrders.receiveAllItems);
  const removeItem = useMutation(api.machiningOrders.removeItem);
  const libraryTemplates = useQuery(api.machiningTemplates.list);
  const createTemplateMut = useMutation(api.machiningTemplates.create);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [activeOrderId, setActiveOrderId] = useState<Id<"machiningOrders"> | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);

  // Formularz nowego zamówienia
  const [showNewOrderForm, setShowNewOrderForm] = useState(false);
  const [newCrmOrderId, setNewCrmOrderId] = useState("");
  const [newOrderDate, setNewOrderDate] = useState(() => todayIso());
  const [newPickupDate, setNewPickupDate] = useState("");
  const [newStatus, setNewStatus] = useState<VisibleMachiningStatus>("do_zamowienia");
  const [creatingOrder, setCreatingOrder] = useState(false);

  // Aktywna pozycja wybrana do edycji w CAD po prawej
  const [selectedItemId, setSelectedItemId] = useState<Id<"machiningOrderItems"> | null>(null);
  const [addingItem, setAddingItem] = useState(false);
  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [addingFromLibraryId, setAddingFromLibraryId] = useState<string | null>(null);
  const [cadSaving, setCadSaving] = useState(false);
  const [saveAlsoToLibrary, setSaveAlsoToLibrary] = useState(false);

  const libraryItems = useMemo(() => {
    return (libraryTemplates ?? []).map((tpl) => ({
      template: tpl,
      dimsSummary: summarizeCadDimensions(tpl.cadDataJson),
    }));
  }, [libraryTemplates]);

  // Liczniki do pigułek statusu
  const counts = useMemo(() => {
    const list = orders ?? [];
    const byStatus: Record<VisibleMachiningStatus, number> = {
      do_zamowienia: 0,
      zamowiono: 0,
      do_odbioru: 0,
      odebrane: 0,
    };
    for (const o of list) {
      byStatus[normalizeStatus(o.status)] += 1;
    }
    return {
      ...byStatus,
      active: list.length - byStatus.odebrane,
      total: list.length,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const list = orders ?? [];
    if (statusFilter === "active") return list.filter((o) => normalizeStatus(o.status) !== "odebrane");
    return list.filter((o) => normalizeStatus(o.status) === "odebrane");
  }, [orders, statusFilter]);

  const activeOrder =
    activeOrderId && orders ? (orders.find((o) => o._id === activeOrderId) ?? null) : null;

  const isOrderLocked = activeOrder
    ? ["zamowiono", "do_odbioru", "odebrane"].includes(activeOrder.status)
    : false;

  const selectedItemIndex =
    activeOrder && selectedItemId
      ? activeOrder.items.findIndex((x) => x._id === selectedItemId)
      : -1;
  const selectedItem =
    activeOrder && selectedItemIndex >= 0 ? activeOrder.items[selectedItemIndex]! : null;

  const activeCadInitialData = selectedItem ? parseCadData(selectedItem.cadDataJson) : null;
  const cadResetKey = selectedItem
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

  function openOrderWorkspace(mo: NonNullable<typeof orders>[number]) {
    setShowNewOrderForm(false);
    setActiveOrderId(mo._id);
    setSelectedItemId(mo.items[0]?._id ?? null);
  }

  function closeOrderWorkspace() {
    setSelectedItemId(null);
    setActiveOrderId(null);
  }

  async function handleAddNumberedPosition() {
    if (!activeOrder || addingItem) return;
    setAddingItem(true);
    try {
      const nextNum = activeOrder.items.length + 1;
      const newItemId = await addItem({
        machiningOrderId: activeOrder._id,
        name: `Pozycja ${nextNum}`,
        quantity: 1,
      });
      setSelectedItemId(newItemId);
      toast.success(`Dodano: Pozycja ${nextNum}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd dodawania pozycji");
    } finally {
      setAddingItem(false);
    }
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!newCrmOrderId) {
      toast.error("Wybierz zlecenie CRM.");
      return;
    }
    setCreatingOrder(true);
    try {
      const res = await createOrder({
        orderId: newCrmOrderId as Id<"orders">,
        orderDate: newOrderDate || undefined,
        pickupDate: newPickupDate || undefined,
        status: newStatus,
      });
      // Od razu dodaj Pozycję 1 i otwórz edytor CAD
      const firstItemId = await addItem({
        machiningOrderId: res.id,
        name: "Pozycja 1",
        quantity: 1,
      });
      toast.success(`Utworzono zamówienie ${res.orderNumber}`);
      setShowNewOrderForm(false);
      setNewCrmOrderId("");
      setNewOrderDate(todayIso());
      setNewPickupDate("");
      setNewStatus("do_zamowienia");
      setActiveOrderId(res.id);
      setSelectedItemId(firstItemId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd tworzenia zamówienia");
    } finally {
      setCreatingOrder(false);
    }
  }

  async function handleAddFromLibrary(
    template: NonNullable<typeof libraryTemplates>[number]
  ) {
    if (!activeOrder || addingFromLibraryId) return;
    setAddingFromLibraryId(String(template._id));
    try {
      const newItemId = await addItem({
        machiningOrderId: activeOrder._id,
        name: template.name,
        quantity: 1,
        ...(template.materialThickness ? { materialThickness: template.materialThickness } : {}),
        ...(template.colorCode ? { colorCode: template.colorCode } : {}),
        ...(template.notes ? { notes: template.notes } : {}),
        ...(template.drawingStorageId ? { drawingStorageId: template.drawingStorageId } : {}),
        ...(template.cadDataJson ? { cadDataJson: template.cadDataJson } : {}),
      });
      setSelectedItemId(newItemId);
      setShowLibraryModal(false);
      toast.success(`Dodano „${template.name}” z Konfiguracji — możesz teraz dopasować wymiary`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd dodawania pozycji z bazy");
    } finally {
      setAddingFromLibraryId(null);
    }
  }

  async function handleCadApply(file: File, cadData?: PaintEditorCadData) {
    if (!activeOrder) return;

    setCadSaving(true);
    try {
      const storageId = await uploadDrawingFile(file);
      const cadJson = cadData ? JSON.stringify(cadData) : undefined;
      let savedLabel: string;
      if (selectedItem) {
        await updateItem({
          itemId: selectedItem._id,
          drawingStorageId: storageId,
          cadDataJson: cadJson,
        });
        savedLabel = selectedItem.name?.trim() || `Pozycja ${selectedItemIndex + 1}`;
      } else {
        // Jeśli nie była zaznaczona żadna pozycja, utwórz automatycznie kolejną i zapisz szkic
        const nextNum = activeOrder.items.length + 1;
        savedLabel = `Pozycja ${nextNum}`;
        const newItemId = await addItem({
          machiningOrderId: activeOrder._id,
          name: savedLabel,
          quantity: 1,
          drawingStorageId: storageId,
          cadDataJson: cadJson,
        });
        setSelectedItemId(newItemId);
      }

      if (saveAlsoToLibrary) {
        await createTemplateMut({
          name: savedLabel,
          materialThickness: selectedItem?.materialThickness,
          colorCode: selectedItem?.colorCode,
          notes: selectedItem?.notes,
          drawingStorageId: storageId,
          cadDataJson: cadJson,
        });
        setSaveAlsoToLibrary(false);
        toast.success(`Zapisano „${savedLabel}” oraz dodano do bazy (Konfiguracje)`);
      } else {
        toast.success(`Zapisano rysunek dla: ${savedLabel}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu rysunku CAD");
    } finally {
      setCadSaving(false);
    }
  }

  return (
    <section
      style={{
        width: "100%",
        background: "var(--bg-surface)",
        border: "1px solid var(--overlay-border)",
        borderRadius: 10,
        overflow: "visible",
      }}
    >
      {/* ─── NAGŁÓWEK KONTENERA ─────────────────────────────────────────── */}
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

          <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: "#d41d3c",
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
              {activeOrder ? `Obróbka: ${activeOrder.orderNumber}` : "Zamówienia na obróbkę"}
            </span>
            {!activeOrder && (
              <span style={{ fontSize: 12, color: "var(--text-dim)" }}>
                {filteredOrders.length}
              </span>
            )}
          </div>

          {/* W widoku listy: pigułki statusów */}
          {!activeOrder && (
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
                    id: "active",
                    label: "Zamówione",
                    count: counts.active,
                    dotColor: STATUS_META.zamowiono.color,
                  },
                  {
                    id: "odebrane",
                    label: STATUS_META.odebrane.label,
                    count: counts.odebrane,
                    dotColor: STATUS_META.odebrane.color,
                  },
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
            {(activeOrder.status === "utworzono" || activeOrder.status === "do_zamowienia") && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await updateOrder({
                      id: activeOrder._id,
                      status: "zamowiono",
                      orderDate: activeOrder.orderDate || todayIso(),
                    });
                    toast.success(`Zamówienie ${activeOrder.orderNumber} oznaczone jako zamówione`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Błąd zmiany statusu");
                  }
                }}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "4px 11px",
                  borderRadius: 6,
                  border: "1px solid rgba(59, 130, 246, 0.45)",
                  background: "rgba(59, 130, 246, 0.16)",
                  color: "var(--tone-info, #3b82f6)",
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                <Check size={13} /> Oznacz jako zamówione
              </button>
            )}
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
              value={normalizeStatus(activeOrder.status)}
              onChange={async (e) => {
                try {
                  await updateOrder({
                    id: activeOrder._id,
                    status: e.target.value as VisibleMachiningStatus,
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
                border: `1px solid ${STATUS_META[normalizeStatus(activeOrder.status)].border}`,
                background: STATUS_META[normalizeStatus(activeOrder.status)].bg,
                color: STATUS_META[normalizeStatus(activeOrder.status)].color,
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
                  <span>
                    Zlecenie CRM <span style={{ color: "#d41d3c" }}>*</span>
                  </span>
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
                    onChange={(e) => setNewStatus(e.target.value as VisibleMachiningStatus)}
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
                  disabled={creatingOrder || !newCrmOrderId}
                  style={{
                    padding: "6px 14px",
                    borderRadius: 6,
                    border: "none",
                    background: "#238636",
                    color: "#ffffff",
                    fontSize: 12,
                    fontWeight: 600,
                    opacity: !newCrmOrderId ? 0.55 : 1,
                    cursor: creatingOrder ? "wait" : !newCrmOrderId ? "not-allowed" : "pointer",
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
                padding: "28px 16px",
                textAlign: "center",
                color: "var(--text-dim)",
                fontSize: 12.5,
              }}
            >
              {orders.length === 0
                ? "Brak zamówień na obróbkę. Kliknij „+ Nowe zamówienie”, aby utworzyć pierwsze zamówienie i narysować pozycje."
                : "Brak zamówień spełniających wybrany filtr."}
            </div>
          ) : (
            <div>
              {filteredOrders.map((mo) => {
                const normalizedStatus = normalizeStatus(mo.status);
                const statusInfo = STATUS_META[normalizedStatus];
                return (
                  <div
                    key={mo._id}
                    onClick={() => openOrderWorkspace(mo)}
                    style={{
                      padding: "10px 16px",
                      borderBottom: "1px solid var(--overlay-border)",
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
                      {mo.crmOrder ? (
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <Link
                            href={`/admin/zlecenia/${mo.crmOrder._id}`}
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              fontSize: 13,
                              fontWeight: 700,
                              color: "var(--text-primary)",
                              textDecoration: "none",
                            }}
                          >
                            <span style={{ fontFamily: "var(--mono)" }}>{mo.crmOrder.orderNumber}</span>
                            <span>{mo.crmOrder.clientName}</span>
                            <ArrowUpRight size={12} color="var(--tone-info, #3b82f6)" />
                          </Link>
                          {mo.crmOrder.customLabel && (
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 500,
                                padding: "1px 6px",
                                borderRadius: 4,
                                background: "var(--bg-elevated)",
                                border: "1px solid var(--border-default)",
                                color: "var(--text-secondary)",
                              }}
                            >
                              {mo.crmOrder.customLabel}
                            </span>
                          )}
                          <span
                            style={{
                              fontFamily: "var(--mono)",
                              fontWeight: 600,
                              fontSize: 11.5,
                              color: "var(--text-muted)",
                            }}
                          >
                            {mo.orderNumber}
                          </span>
                        </div>
                      ) : (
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
                      )}

                      <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                        Pozycji: <b>{mo.items.length}</b>
                      </span>

                      {mo.items.length > 0 && (
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            fontSize: 11,
                            fontWeight: 600,
                            padding: "1px 7px",
                            borderRadius: 999,
                            background:
                              mo.receivedPieces >= mo.totalPieces
                                ? "rgba(34, 197, 94, 0.14)"
                                : mo.receivedPieces > 0
                                  ? "rgba(245, 158, 11, 0.14)"
                                  : "var(--overlay-subtle)",
                            border:
                              mo.receivedPieces >= mo.totalPieces
                                ? "1px solid rgba(34, 197, 94, 0.35)"
                                : mo.receivedPieces > 0
                                  ? "1px solid rgba(245, 158, 11, 0.35)"
                                  : "1px solid var(--overlay-border)",
                            color:
                              mo.receivedPieces >= mo.totalPieces
                                ? "var(--tone-success, #22c55e)"
                                : mo.receivedPieces > 0
                                  ? "var(--tone-orange, #f59e0b)"
                                  : "var(--text-muted)",
                            fontFamily: "var(--mono)",
                          }}
                        >
                          <Check size={11} />
                          Odebrano {mo.receivedPieces}/{mo.totalPieces}
                        </span>
                      )}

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
                      {(mo.status === "utworzono" || mo.status === "do_zamowienia") && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await updateOrder({
                                id: mo._id,
                                status: "zamowiono",
                                orderDate: mo.orderDate || todayIso(),
                              });
                              toast.success(`Zamówienie ${mo.orderNumber} oznaczone jako zamówione`);
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "Błąd zmiany statusu"
                              );
                            }
                          }}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            padding: "3px 9px",
                            borderRadius: 6,
                            border: "1px solid rgba(59, 130, 246, 0.45)",
                            background: "rgba(59, 130, 246, 0.16)",
                            color: "var(--tone-info, #3b82f6)",
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: "pointer",
                            whiteSpace: "nowrap",
                          }}
                          title="Jednym kliknięciem oznacz zamówienie jako zamówione"
                        >
                          <Check size={12} /> Oznacz jako zamówione
                        </button>
                      )}
                      <select
                        value={normalizedStatus}
                        onChange={async (e) => {
                          try {
                            await updateOrder({
                              id: mo._id,
                              status: e.target.value as VisibleMachiningStatus,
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
            gridTemplateColumns: "minmax(260px, 32%) minmax(0, 1fr)",
            alignItems: "stretch",
            minHeight: 620,
          }}
        >
          {/* ═══ LEWA KOLUMNA: AUTOMATYCZNIE NUMEROWANE POZYCJE ═══ */}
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
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: "var(--text-secondary)",
                    textTransform: "uppercase",
                    letterSpacing: "0.04em",
                  }}
                >
                  Pozycje ({activeOrder.items.length})
                </span>
                {activeOrder.items.length > 0 && (
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      fontFamily: "var(--mono)",
                      color:
                        activeOrder.receivedPieces >= activeOrder.totalPieces
                          ? "var(--tone-success, #22c55e)"
                          : "var(--text-muted)",
                    }}
                  >
                    · Odebrano {activeOrder.receivedPieces}/{activeOrder.totalPieces}
                  </span>
                )}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {activeOrder.items.length > 0 &&
                  activeOrder.receivedPieces < activeOrder.totalPieces && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await receiveAllItems({
                            machiningOrderId: activeOrder._id,
                            received: true,
                          });
                          toast.success("Potwierdzono odbiór wszystkich pozycji");
                        } catch (err) {
                          toast.error(
                            err instanceof Error ? err.message : "Błąd potwierdzania odbioru"
                          );
                        }
                      }}
                      title="Oznacz wszystkie pozycje jako odebrane"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "5px 9px",
                        borderRadius: 6,
                        border: "1px solid rgba(34, 197, 94, 0.35)",
                        background: "rgba(34, 197, 94, 0.12)",
                        color: "var(--tone-success, #22c55e)",
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      <CheckCheck size={13} /> Odbierz wszystkie
                    </button>
                  )}
                {!isOrderLocked && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowLibraryModal(true)}
                      title="Dodaj zapisaną wcześniej pozycję z bazy i dostosuj wymiary"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "5px 9px",
                        borderRadius: 6,
                        border: "1px solid var(--border-default)",
                        background: "var(--bg-surface)",
                        color: "var(--text-primary)",
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      <Layers size={12} /> Z bazy
                    </button>
                    <button
                      type="button"
                      disabled={addingItem}
                      onClick={() => void handleAddNumberedPosition()}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "5px 10px",
                        borderRadius: 6,
                        border: "none",
                        background: "#d41d3c",
                        color: "#ffffff",
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: addingItem ? "wait" : "pointer",
                      }}
                    >
                      <Plus size={13} /> {addingItem ? "Dodawanie…" : "Dodaj pozycję"}
                    </button>
                  </>
                )}
              </div>
            </div>

            {activeOrder.items.length === 0 ? (
              <div
                style={{
                  padding: "28px 12px",
                  textAlign: "center",
                  fontSize: 12,
                  color: "var(--text-muted)",
                }}
              >
                Brak pozycji. Kliknij „+ Dodaj pozycję” lub narysuj szkic po prawej i kliknij zapisz.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {activeOrder.items.map((item, idx) => {
                  const isSelected = selectedItemId === item._id;
                  const positionLabel = item.name?.trim() || `Pozycja ${idx + 1}`;
                  const isReceived = (item.receivedQuantity ?? 0) >= item.quantity;

                  return (
                    <div
                      key={item._id}
                      onClick={() => setSelectedItemId(item._id)}
                      style={{
                        padding: "8px 10px",
                        borderRadius: 8,
                        border: isSelected
                          ? "1px solid var(--accent-primary, #d41d3c)"
                          : isReceived
                            ? "1px solid rgba(34, 197, 94, 0.4)"
                            : "1px solid var(--border-default)",
                        background: isSelected
                          ? "rgba(212, 29, 60, 0.07)"
                          : isReceived
                            ? "rgba(34, 197, 94, 0.05)"
                            : "var(--bg-base)",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        flexWrap: "wrap",
                        transition: "border-color 0.12s, background 0.12s",
                      }}
                    >
                      {/* Miniaturka szkicu CAD */}
                      <div
                        style={{
                          width: 64,
                          height: 48,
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
                            alt={positionLabel}
                            style={{ width: "100%", height: "100%", objectFit: "contain" }}
                          />
                        ) : (
                          <ImageIcon size={16} color="#94a3b8" />
                        )}
                      </div>

                      <div
                        style={{ flex: 1, minWidth: 0 }}
                        onClick={(e) => {
                          if (!isOrderLocked) e.stopPropagation();
                        }}
                      >
                        <ItemNameField
                          key={`${item._id}-name-${positionLabel}`}
                          initialValue={positionLabel}
                          disabled={isOrderLocked}
                          onSave={async (nextName) => {
                            try {
                              await updateItem({ itemId: item._id, name: nextName });
                              toast.success(`Zmieniono nazwę na: ${nextName}`);
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "Błąd zapisu nazwy pozycji"
                              );
                            }
                          }}
                        />
                        <div
                          style={{
                            fontSize: 11,
                            color: item.drawingUrl
                              ? "var(--tone-success, #22c55e)"
                              : "var(--text-muted)",
                            marginTop: 2,
                          }}
                        >
                          {item.drawingUrl ? "Rysunek zapisany" : "Brak rysunku — narysuj po prawej"}
                        </div>
                      </div>

                      <div
                        onClick={(e) => e.stopPropagation()}
                        style={{ display: "inline-flex", alignItems: "center", gap: 4, flexShrink: 0 }}
                      >
                        <button
                          type="button"
                          title={isReceived ? "Cofnij potwierdzenie odbioru" : "Potwierdź odbiór pozycji"}
                          onClick={async () => {
                            try {
                              await updateItemReceipt({
                                itemId: item._id,
                                receivedQuantity: isReceived ? 0 : item.quantity,
                              });
                              toast.success(
                                isReceived
                                  ? `Cofnięto odbiór: ${positionLabel}`
                                  : `Potwierdzono odbiór: ${positionLabel}`
                              );
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "Błąd zapisu odbioru"
                              );
                            }
                          }}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            padding: "4px 8px",
                            borderRadius: 6,
                            border: isReceived
                              ? "1px solid rgba(34, 197, 94, 0.45)"
                              : "1px solid var(--border-default)",
                            background: isReceived
                              ? "rgba(34, 197, 94, 0.16)"
                              : "var(--bg-surface)",
                            color: isReceived
                              ? "var(--tone-success, #22c55e)"
                              : "var(--text-secondary)",
                            fontSize: 11,
                            fontWeight: 600,
                            cursor: "pointer",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {isReceived ? <Check size={12} /> : <Circle size={12} />}
                          <span>{isReceived ? "Odebrane" : "Odbierz"}</span>
                        </button>
                        {(item.cadDataJson || item.drawingStorageId) && (
                          <button
                            type="button"
                            title="Zapisz jako szablon w Konfiguracjach"
                            onClick={async () => {
                              try {
                                await createTemplateMut({
                                  name: positionLabel,
                                  materialThickness: item.materialThickness,
                                  colorCode: item.colorCode,
                                  notes: item.notes,
                                  drawingStorageId: item.drawingStorageId,
                                  cadDataJson: item.cadDataJson,
                                });
                                toast.success(`Zapisano „${positionLabel}” w Konfiguracjach → Szablony obróbek`);
                              } catch (err) {
                                toast.error(
                                  err instanceof Error ? err.message : "Błąd zapisu szablonu"
                                );
                              }
                            }}
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "var(--text-muted)",
                              padding: 4,
                              cursor: "pointer",
                              display: "inline-flex",
                            }}
                          >
                            <Layers size={14} />
                          </button>
                        )}
                        {item.drawingUrl && (
                          <a
                            href={item.drawingUrl}
                            download={`${activeOrder.orderNumber.replace(/\//g, "-")}_Pozycja_${idx + 1}.png`}
                            target="_blank"
                            rel="noreferrer"
                            title="Pobierz rysunek PNG"
                            style={{
                              color: "var(--tone-info, #3b82f6)",
                              padding: 4,
                              display: "inline-flex",
                            }}
                          >
                            <Download size={14} />
                          </a>
                        )}
                        {!isOrderLocked && (
                          <button
                            type="button"
                            title="Usuń pozycję"
                            onClick={async () => {
                              try {
                                await removeItem({ itemId: item._id });
                                if (selectedItemId === item._id) {
                                  const remaining = activeOrder.items.filter(
                                    (x) => x._id !== item._id
                                  );
                                  setSelectedItemId(remaining[0]?._id ?? null);
                                }
                                toast.success(`Usunięto: ${positionLabel}`);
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
                              padding: 4,
                              cursor: "pointer",
                              display: "inline-flex",
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>

                      {/* Ilość sztuk i długość (mm) */}
                      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%" }}>
                        <ItemQuantityLengthFields
                          key={`${item._id}-params-${item.quantity}-${item.lengthMm ?? "none"}`}
                          initialQuantity={item.quantity}
                          initialLengthMm={item.lengthMm}
                          disabled={isOrderLocked}
                          onSaveQuantity={async (nextQty) => {
                            try {
                              await updateItem({ itemId: item._id, quantity: nextQty });
                              toast.success(`Zapisano ilość (${positionLabel}): ${nextQty} szt.`);
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "Błąd zapisu ilości"
                              );
                            }
                          }}
                          onSaveLengthMm={async (nextLen) => {
                            try {
                              await updateItem({ itemId: item._id, lengthMm: nextLen });
                              toast.success(
                                nextLen !== null
                                  ? `Zapisano długość (${positionLabel}): ${nextLen} mm`
                                  : `Wyczyszczono długość (${positionLabel})`
                              );
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "Błąd zapisu długości"
                              );
                            }
                          }}
                        />
                      </div>

                      {/* Opis pozycji */}
                      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%" }}>
                        <ItemDescriptionField
                          key={`${item._id}-${item.notes ?? ""}`}
                          initialValue={item.notes ?? ""}
                          disabled={isOrderLocked}
                          onSave={async (val) => {
                            try {
                              await updateItem({ itemId: item._id, notes: val.trim() || null });
                              toast.success(`Zapisano opis: ${positionLabel}`);
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "Błąd zapisu opisu"
                              );
                            }
                          }}
                        />
                      </div>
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
                {isOrderLocked ? (
                  <Lock size={13} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                ) : (
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      background: selectedItem ? "#22c55e" : "var(--text-muted)",
                      flexShrink: 0,
                    }}
                  />
                )}
                {selectedItem ? (
                  <span style={{ color: "var(--text-primary)", fontWeight: 600 }}>
                    {isOrderLocked
                      ? `Podgląd (zamówione): ${selectedItem.name?.trim() || `Pozycja ${selectedItemIndex + 1}`}`
                      : `Rysujesz: ${selectedItem.name?.trim() || `Pozycja ${selectedItemIndex + 1}`}`}
                    <span style={{ color: "var(--text-muted)", fontWeight: 500, marginLeft: 8, fontFamily: "var(--mono)", fontSize: 11.5 }}>
                      · {selectedItem.quantity} szt.
                      {selectedItem.lengthMm !== undefined ? ` · L = ${selectedItem.lengthMm} mm` : ""}
                    </span>
                  </span>
                ) : (
                  <span style={{ color: "var(--text-muted)" }}>
                    {isOrderLocked
                      ? "Wybierz pozycję po lewej, aby podejrzeć rysunek"
                      : "Narysuj szkic — zapis automatycznie utworzy nową pozycję"}
                  </span>
                )}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                {!isOrderLocked && (
                  <label
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      fontSize: 11.5,
                      fontWeight: 600,
                      color: saveAlsoToLibrary ? "var(--text-primary)" : "var(--text-muted)",
                      cursor: "pointer",
                      userSelect: "none",
                    }}
                    title="Po kliknięciu „Zapisz rysunek” zapisze tę konstrukcję również jako niezależny szablon w Konfiguracjach"
                  >
                    <input
                      type="checkbox"
                      checked={saveAlsoToLibrary}
                      onChange={(e) => setSaveAlsoToLibrary(e.target.checked)}
                      style={{ accentColor: "#d41d3c", cursor: "pointer" }}
                    />
                    <span>Dodaj też do bazy (Konfiguracje)</span>
                  </label>
                )}

                {selectedItem?.drawingUrl && (
                  <a
                    href={selectedItem.drawingUrl}
                    download={`${activeOrder.orderNumber.replace(/\//g, "-")}_Pozycja_${selectedItemIndex + 1}.png`}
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
            </div>

            <PaintEditor
              onApply={handleCadApply}
              initialData={activeCadInitialData}
              resetKey={cadResetKey}
              exportFormat="png"
              readOnly={isOrderLocked}
              applyLabel={
                cadSaving
                  ? "Zapisywanie…"
                  : selectedItem
                    ? `Zapisz rysunek (${selectedItem.name?.trim() || `Pozycja ${selectedItemIndex + 1}`})`
                    : `Zapisz jako Pozycja ${activeOrder.items.length + 1}`
              }
            />
          </div>
        </div>
      )}

      {/* ─── MODAL WYBORU ZAPISANEJ POZYCJI Z BAZY ──────────────────────── */}
      {showLibraryModal && activeOrder && (
        <div
          onClick={() => setShowLibraryModal(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            background: "rgba(0, 0, 0, 0.72)",
            backdropFilter: "blur(3px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 680,
              maxHeight: "82vh",
              background: "var(--bg-surface)",
              border: "1px solid var(--border-default)",
              borderRadius: 12,
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              boxShadow: "0 24px 60px rgba(0, 0, 0, 0.55)",
            }}
          >
            <div
              style={{
                padding: "14px 18px",
                borderBottom: "1px solid var(--border-default)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>
                  Dodaj pozycję z bazy (Konfiguracje)
                </div>
                <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                  Wybierz szablon z Konfiguracji, aby skopiować go do tego zamówienia i dopasować wymiary.{" "}
                  <Link
                    href="/admin/konfiguracje?tab=szablony-obrobek"
                    style={{ color: "var(--tone-info, #3b82f6)", fontWeight: 600, textDecoration: "none" }}
                  >
                    Zarządzaj szablonami →
                  </Link>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowLibraryModal(false)}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 6,
                  border: "none",
                  background: "transparent",
                  color: "var(--text-muted)",
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
              {libraryTemplates === undefined ? (
                <div style={{ padding: "32px 16px", textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
                  Ładowanie szablonów z Konfiguracji…
                </div>
              ) : libraryItems.length === 0 ? (
                <div style={{ padding: "32px 16px", textAlign: "center", color: "var(--text-muted)", fontSize: 13, display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                  <span>Brak zapisanych szablonów obróbek w Konfiguracjach.</span>
                  <Link
                    href="/admin/konfiguracje?tab=szablony-obrobek"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "6px 12px",
                      borderRadius: 6,
                      background: "rgba(59, 130, 246, 0.12)",
                      color: "var(--tone-info, #3b82f6)",
                      fontSize: 12,
                      fontWeight: 600,
                      textDecoration: "none",
                    }}
                  >
                    Przejdź do Konfiguracje → Szablony obróbek
                  </Link>
                </div>
              ) : (
                libraryItems.map(({ template: tpl, dimsSummary }) => {
                  const busy = addingFromLibraryId === String(tpl._id);
                  return (
                    <button
                      key={tpl._id}
                      type="button"
                      disabled={Boolean(addingFromLibraryId)}
                      onClick={() => void handleAddFromLibrary(tpl)}
                      style={{
                        width: "100%",
                        textAlign: "left",
                        padding: "10px 12px",
                        borderRadius: 8,
                        border: "1px solid var(--border-default)",
                        background: "var(--bg-base)",
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        cursor: addingFromLibraryId ? "wait" : "pointer",
                        opacity: busy ? 0.65 : 1,
                      }}
                    >
                      <div
                        style={{
                          width: 72,
                          height: 52,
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
                        {tpl.drawingUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={tpl.drawingUrl}
                            alt={tpl.name}
                            style={{ width: "100%", height: "100%", objectFit: "contain" }}
                          />
                        ) : tpl.cadDataJson ? (
                          <CadMiniPreview cadDataJson={tpl.cadDataJson} />
                        ) : (
                          <ImageIcon size={18} color="#94a3b8" />
                        )}
                      </div>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 13.5, fontWeight: 700, color: "var(--text-primary)" }}>
                            {tpl.name}
                          </span>
                        </div>
                        {dimsSummary && (
                          <div style={{ fontSize: 11.5, fontFamily: "var(--mono)", color: "var(--tone-info, #3b82f6)", marginTop: 3 }}>
                            {dimsSummary}
                          </div>
                        )}
                        {tpl.notes && (
                          <div
                            style={{
                              fontSize: 11.5,
                              color: "var(--text-muted)",
                              marginTop: 2,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {tpl.notes}
                          </div>
                        )}
                      </div>

                      <span
                        style={{
                          flexShrink: 0,
                          padding: "5px 10px",
                          borderRadius: 6,
                          background: "rgba(212, 29, 60, 0.12)",
                          color: "#d41d3c",
                          fontSize: 11.5,
                          fontWeight: 700,
                        }}
                      >
                        {busy ? "Dodawanie…" : "Użyj"}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
