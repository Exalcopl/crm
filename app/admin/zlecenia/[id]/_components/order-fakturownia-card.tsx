"use client";

import React, { useMemo, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import {
  ArrowLeft,
  ArrowRight,
  BookmarkPlus,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

const VAT_RATE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "23", label: "23%" },
  { value: "8", label: "8%" },
  { value: "5", label: "5%" },
  { value: "0", label: "0%" },
  { value: "zw", label: "zw" },
  { value: "np", label: "np" },
  { value: "oo", label: "oo" },
];

const PAYMENT_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "transfer", label: "Przelew" },
  { value: "cash", label: "Gotówka" },
  { value: "card", label: "Karta" },
  { value: "cash_on_delivery", label: "Pobranie" },
];

interface DraftPosition {
  key: string;
  vatRate: string;
  name: string;
  unit: string;
  quantity: string;
  priceNetto: string;
}

function formatPLN(value: number): string {
  return `${value.toLocaleString("pl-PL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} zł`;
}

function formatVatBadge(vatRate: string): string {
  if (/^\d+$/.test(vatRate)) return `${vatRate}%`;
  return vatRate;
}

function getDocumentKindLabel(kind: string): string {
  switch (kind) {
    case "vat":
      return "Faktura VAT";
    case "advance":
      return "Zaliczka";
    case "final":
      return "Faktura końcowa";
    case "proforma":
      return "Proforma";
    default:
      return "Zamówienie";
  }
}

function getPaymentTypeLabel(paymentType?: string): string | null {
  if (!paymentType) return null;
  const found = PAYMENT_TYPE_OPTIONS.find((p) => p.value === paymentType);
  return found ? found.label : paymentType;
}

function defaultDatePlusDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function computeLineBrutto(priceNetto: number, quantity: number, vatRate: string): number {
  const lineNetto = priceNetto * quantity;
  if (/^\d+$/.test(vatRate)) {
    const rate = Number(vatRate);
    return Math.round(lineNetto * (1 + rate / 100) * 100) / 100;
  }
  return Math.round(lineNetto * 100) / 100;
}

const pillBaseStyle = (active: boolean): React.CSSProperties => ({
  padding: "4px 10px",
  borderRadius: 6,
  fontSize: 11.5,
  fontWeight: active ? 700 : 600,
  cursor: "pointer",
  border: active ? "1px solid var(--accent-primary)" : "1px solid var(--border-default)",
  background: active ? "var(--accent-primary)" : "var(--bg-input)",
  color: active ? "var(--text-on-primary)" : "var(--text-secondary)",
  transition: "all 120ms ease",
});

export function OrderFakturowniaCard({
  order,
}: {
  order: Doc<"orders">;
}) {
  const me = useQuery(api.permissions.me);
  const isSuperAdmin = me?.role?.name === "super_admin";
  const client = useQuery(
    api.clients.get,
    order.clientId ? { id: order.clientId } : "skip"
  );
  const documents = useQuery(api.fakturowniaDocuments.listByOrder, { orderId: order._id });
  const presets = useQuery(api.invoiceItemPresets.list, { onlyActive: true });
  const createInFakturownia = useAction(api.fakturownia.createOrderInFakturownia);
  const createInvoiceInFakturownia = useAction(api.fakturownia.createInvoiceFromOrderInFakturownia);
  const deleteInFakturownia = useAction(api.fakturownia.deleteDocumentInFakturownia);
  const createPreset = useMutation(api.invoiceItemPresets.create);

  const [pendingDeleteDoc, setPendingDeleteDoc] = useState<{
    id: Id<"fakturowniaDocuments">;
    number: string;
    kind: string;
    hasSharepointPdf: boolean;
    linkedChildCount: number;
    linkedChildSharepointCount: number;
  } | null>(null);
  const [deletingDoc, setDeletingDoc] = useState(false);

  // Kreator zamówienia (Etap 1)
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [createdOrderResult, setCreatedOrderResult] = useState<{
    number: string;
    viewUrl: string;
  } | null>(null);
  const [savingPresetKey, setSavingPresetKey] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [editingBuyer, setEditingBuyer] = useState(false);
  const [buyerName, setBuyerName] = useState("");
  const [buyerNip, setBuyerNip] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [buyerStreet, setBuyerStreet] = useState("");
  const [buyerPostalCity, setBuyerPostalCity] = useState("");
  const [positions, setPositions] = useState<DraftPosition[]>([]);

  // Kreator procesu fakturowania (Etap 2 & 3)
  const [invoiceSourceDoc, setInvoiceSourceDoc] = useState<Doc<"fakturowniaDocuments"> | null>(null);
  const [invoiceStep, setInvoiceStep] = useState<1 | 2>(1);
  const [invoiceKind, setInvoiceKind] = useState<"vat" | "advance" | "final">("advance");
  const [advanceMode, setAdvanceMode] = useState<"percent" | "amount">("percent");
  const [advanceValue, setAdvanceValue] = useState("30");
  const [selectedAdvanceIds, setSelectedAdvanceIds] = useState<number[]>([]);
  const [paymentType, setPaymentType] = useState("transfer");
  const [paymentDuePreset, setPaymentDuePreset] = useState<"7" | "14" | "21" | "30" | "custom_days" | "date" | "off">("14");
  const [customDueDays, setCustomDueDays] = useState("10");
  const [customDueDate, setCustomDueDate] = useState(() => defaultDatePlusDays(14));
  const [invoicePositionName, setInvoicePositionName] = useState("");
  const [savingInvoicePreset, setSavingInvoicePreset] = useState(false);
  const [invoiceNotes, setInvoiceNotes] = useState("");
  const [submittingInvoice, setSubmittingInvoice] = useState(false);
  const [createdInvoiceResult, setCreatedInvoiceResult] = useState<{
    number: string;
    viewUrl: string;
  } | null>(null);

  const presetsByVat = useMemo(() => {
    const map = new Map<string, NonNullable<typeof presets>>();
    for (const p of presets ?? []) {
      const list = map.get(p.vatRate);
      if (list) list.push(p);
      else map.set(p.vatRate, [p]);
    }
    return map;
  }, [presets]);

  // Grupowanie dokumentów w procesie
  const { orderDocs, advanceOrVatDocs, finalDocs, primaryOrderDoc, invoicedBrutto, orderBruttoTotal } = useMemo(() => {
    const all = documents ?? [];
    const ordersList = all.filter((d) => d.kind === "estimate" || d.kind === "client_order");
    const advVatList = all.filter((d) => d.kind === "advance" || d.kind === "vat");
    const finalsList = all.filter((d) => d.kind === "final");
    const primary = ordersList[0] ?? null;
    const invoicedSum = Math.round(
      [...advVatList, ...finalsList].reduce((acc, d) => acc + d.totalBrutto, 0) * 100
    ) / 100;
    const baseTotal = primary?.totalBrutto ?? 0;
    return {
      orderDocs: ordersList,
      advanceOrVatDocs: advVatList,
      finalDocs: finalsList,
      primaryOrderDoc: primary,
      invoicedBrutto: invoicedSum,
      orderBruttoTotal: baseTotal,
    };
  }, [documents]);

  function openCreateOrderModal() {
    const defaultVat = String(order.vatRate ?? 23);

    const resolvedName = client?.name || order.clientName || "";
    setCreatedOrderResult(null);
    setNotes("");
    setBuyerName(resolvedName);
    setBuyerNip(client?.nip || "");
    setBuyerEmail(client?.email || order.clientEmail || "");
    setBuyerStreet(client?.street || "");
    setBuyerPostalCity(client?.postalCity || "");
    setEditingBuyer(!resolvedName);

    setPositions([
      {
        key: `pos-${Date.now()}`,
        vatRate: defaultVat,
        name: "",
        unit: "szt.",
        quantity: "1",
        priceNetto: String(order.valueNetto ?? 0),
      },
    ]);
    setOrderModalOpen(true);
  }

  function openInvoiceWizard(
    sourceDoc: Doc<"fakturowniaDocuments">,
    initialKind: "vat" | "advance" | "final"
  ) {
    const existingAdvances = (documents ?? []).filter(
      (d) =>
        d.kind === "advance" &&
        (d.parentFakturowniaId === sourceDoc.fakturowniaId || !d.parentFakturowniaId)
    );
    const remainingPctForInit =
      sourceDoc.totalBrutto > 0
        ? Math.max(
            0,
            Math.round(
              ((sourceDoc.totalBrutto -
                existingAdvances.reduce((acc, a) => acc + a.totalBrutto, 0)) /
                sourceDoc.totalBrutto) *
                1000
            ) / 10
          )
        : 0;
    setInvoiceSourceDoc(sourceDoc);
    setCreatedInvoiceResult(null);
    setInvoiceKind(initialKind);
    setInvoiceStep(1);
    setAdvanceMode("percent");
    setAdvanceValue(
      remainingPctForInit > 0
        ? String(Math.min(30, remainingPctForInit))
        : "0"
    );
    setSelectedAdvanceIds(existingAdvances.map((a) => a.fakturowniaId));
    setPaymentType("transfer");
    setPaymentDuePreset("14");
    setCustomDueDays("10");
    setCustomDueDate(defaultDatePlusDays(14));
    setInvoicePositionName("");
    setInvoiceNotes("");
  }

  function addPositionRow() {
    const lastVat = positions[positions.length - 1]?.vatRate ?? String(order.vatRate ?? 23);
    setPositions((prev) => [
      ...prev,
      {
        key: `pos-${Date.now()}-${prev.length}`,
        vatRate: lastVat,
        name: "",
        unit: "szt.",
        quantity: "1",
        priceNetto: "0",
      },
    ]);
  }

  function removePositionRow(key: string) {
    setPositions((prev) => (prev.length <= 1 ? prev : prev.filter((p) => p.key !== key)));
  }

  function updateRowVatRate(key: string, newVatRate: string) {
    const matching = presetsByVat.get(newVatRate) ?? [];
    const oldPresets = presets ?? [];

    setPositions((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        const wasPreset = oldPresets.some(
          (p) => p.vatRate === row.vatRate && p.name === row.name
        );
        const stillMatches = matching.some((p) => p.name === row.name);

        return {
          ...row,
          vatRate: newVatRate,
          name: wasPreset && !stillMatches ? "" : row.name,
        };
      })
    );
  }

  function selectPresetForRow(key: string, preset: NonNullable<typeof presets>[number]) {
    setPositions((prev) =>
      prev.map((row) =>
        row.key === key
          ? {
              ...row,
              name: preset.name,
              unit: preset.unit || row.unit || "szt.",
            }
          : row
      )
    );
  }

  function updateRowField(
    key: string,
    field: "name" | "unit" | "quantity" | "priceNetto",
    value: string
  ) {
    setPositions((prev) =>
      prev.map((row) => (row.key === key ? { ...row, [field]: value } : row))
    );
  }

  async function handleSaveToDictionary(row: DraftPosition) {
    const cleanName = row.name.trim();
    if (!cleanName || savingPresetKey) return;
    setSavingPresetKey(row.key);
    try {
      await createPreset({
        name: cleanName,
        vatRate: row.vatRate,
        unit: row.unit.trim() || undefined,
        isActive: true,
      });
      toast.success(`Zapisano „${cleanName}” (VAT ${formatVatBadge(row.vatRate)}) w słowniku`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się zapisać pozycji w słowniku");
    } finally {
      setSavingPresetKey(null);
    }
  }

  function toggleAdvanceId(fakturowniaId: number) {
    setSelectedAdvanceIds((prev) =>
      prev.includes(fakturowniaId)
        ? prev.filter((id) => id !== fakturowniaId)
        : [...prev, fakturowniaId]
    );
  }

  async function handleOrderSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingOrder) return;

    const cleanBuyer = buyerName.trim();
    if (!cleanBuyer) {
      setEditingBuyer(true);
      toast.error("Podaj nazwę nabywcy.");
      return;
    }

    const resolvedPositions: Array<{
      name: string;
      vatRate: string;
      unit?: string;
      quantity: number;
      priceNetto: number;
    }> = [];

    for (const row of positions) {
      const resolvedName = row.name.trim();
      if (!resolvedName) {
        toast.error("Wybierz lub wpisz nazwę pozycji na fakturze dla każdego wiersza.");
        return;
      }
      const qty = Number(row.quantity.replace(",", "."));
      const price = Number(row.priceNetto.replace(/\s/g, "").replace(",", "."));
      if (!Number.isFinite(qty) || qty <= 0) {
        toast.error(`Podaj poprawną ilość dla pozycji „${resolvedName}”.`);
        return;
      }
      if (!Number.isFinite(price) || price < 0) {
        toast.error(`Podaj poprawną cenę netto dla pozycji „${resolvedName}”.`);
        return;
      }
      resolvedPositions.push({
        name: resolvedName,
        vatRate: row.vatRate,
        unit: row.unit.trim() || "szt.",
        quantity: qty,
        priceNetto: price,
      });
    }

    setSubmittingOrder(true);
    try {
      const res = await createInFakturownia({
        orderId: order._id,
        kind: "estimate",
        buyerName: cleanBuyer,
        buyerNip: buyerNip.trim() || undefined,
        buyerEmail: buyerEmail.trim() || undefined,
        buyerStreet: buyerStreet.trim() || undefined,
        buyerPostalCity: buyerPostalCity.trim() || undefined,
        notes: notes.trim() || undefined,
        positions: resolvedPositions,
      });
      toast.success(`Utworzono zamówienie w Fakturowni: ${res.number}`);
      setCreatedOrderResult({ number: res.number, viewUrl: res.viewUrl });
    } catch (err) {
      const convexData = (err as { data?: unknown })?.data;
      const message =
        typeof convexData === "string" && convexData.trim()
          ? convexData
          : err instanceof Error
            ? err.message
            : "Nie udało się utworzyć zamówienia w Fakturowni.";
      toast.error(message);
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function handleInvoiceSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!invoiceSourceDoc || submittingInvoice) return;

    let parsedAdvanceVal: number | undefined;
    if (invoiceKind === "advance") {
      parsedAdvanceVal = Number(advanceValue.replace(/\s/g, "").replace(",", "."));
      if (!Number.isFinite(parsedAdvanceVal) || parsedAdvanceVal <= 0) {
        toast.error("Podaj poprawną wartość zaliczki.");
        return;
      }
      if (advanceMode === "percent" && parsedAdvanceVal > 100) {
        toast.error("Procent zaliczki nie może przekraczać 100%.");
        return;
      }
    }

    const dueMode: "days" | "date" | "off" =
      paymentDuePreset === "off"
        ? "off"
        : paymentDuePreset === "date"
          ? "date"
          : "days";

    const dueDays =
      paymentDuePreset === "custom_days"
        ? Number(customDueDays)
        : dueMode === "days"
          ? Number(paymentDuePreset)
          : undefined;

    if (dueMode === "days" && (!Number.isFinite(dueDays) || (dueDays ?? 0) < 0)) {
      toast.error("Podaj poprawną liczbę dni terminu płatności.");
      return;
    }

    setSubmittingInvoice(true);
    try {
      const res = await createInvoiceInFakturownia({
        orderId: order._id,
        sourceOrderFakturowniaId: invoiceSourceDoc.fakturowniaId,
        sourceVatRate: invoiceSourceDoc.vatRate,
        sourceTotalNetto: invoiceSourceDoc.totalNetto,
        sourceTotalBrutto: invoiceSourceDoc.totalBrutto,
        kind: invoiceKind,
        advanceCreationMode: invoiceKind === "advance" ? advanceMode : undefined,
        advanceValue: parsedAdvanceVal,
        relatedAdvanceIds: invoiceKind === "final" ? selectedAdvanceIds : undefined,
        paymentType,
        paymentDueMode: dueMode,
        paymentDueDays: dueDays,
        paymentDueDate: dueMode === "date" ? customDueDate : undefined,
        customPositionName: invoicePositionName.trim() || undefined,
        notes: invoiceNotes.trim() || undefined,
      });
      toast.success(`Wystawiono w Fakturowni: ${res.number}`);
      setCreatedInvoiceResult({ number: res.number, viewUrl: res.viewUrl });
    } catch (err) {
      const convexData = (err as { data?: unknown })?.data;
      const message =
        typeof convexData === "string" && convexData.trim()
          ? convexData
          : err instanceof Error
            ? err.message
            : "Nie udało się wystawić faktury w Fakturowni.";
      toast.error(message);
    } finally {
      setSubmittingInvoice(false);
    }
  }

  async function confirmDeleteDocument() {
    if (!pendingDeleteDoc || deletingDoc) return;
    setDeletingDoc(true);
    try {
      const res = await deleteInFakturownia({ documentId: pendingDeleteDoc.id });
      const details: string[] = [];
      if (res.removedChildDocuments > 0) {
        details.push(`odpięto powiązanych faktur: ${res.removedChildDocuments}`);
      }
      if (res.deletedSharepointFiles > 0) {
        details.push(`usunięto plików PDF z SharePoint: ${res.deletedSharepointFiles}`);
      }
      toast.success(
        details.length > 0
          ? `Usunięto dokument ${pendingDeleteDoc.number} (${details.join(", ")})`
          : `Usunięto dokument ${pendingDeleteDoc.number}`
      );
      setPendingDeleteDoc(null);
    } catch (err) {
      const convexData = (err as { data?: unknown })?.data;
      const message =
        typeof convexData === "string" && convexData.trim()
          ? convexData
          : err instanceof Error
            ? err.message
            : "Nie udało się usunąć dokumentu z Fakturowni.";
      toast.error(message);
    } finally {
      setDeletingDoc(false);
    }
  }

  const orderTotals = useMemo(() => {
    let netto = 0;
    let brutto = 0;
    for (const row of positions) {
      const qty = Number(row.quantity.replace(",", ".")) || 0;
      const price = Number(row.priceNetto.replace(/\s/g, "").replace(",", ".")) || 0;
      netto += price * qty;
      brutto += computeLineBrutto(price, qty, row.vatRate);
    }
    netto = Math.round(netto * 100) / 100;
    brutto = Math.round(brutto * 100) / 100;
    return {
      netto,
      brutto,
      vat: Math.round((brutto - netto) * 100) / 100,
    };
  }, [positions]);

  const rawProgressPct =
    orderBruttoTotal > 0
      ? Math.round((invoicedBrutto / orderBruttoTotal) * 100)
      : 0;
  const progressPct = Math.min(100, rawProgressPct);
  const isOverInvoiced = orderBruttoTotal > 0 && invoicedBrutto > orderBruttoTotal + 0.01;
  const remainingBrutto = Math.max(0, Math.round((orderBruttoTotal - invoicedBrutto) * 100) / 100);

  const segmentColors = [
    "var(--accent-primary)",
    "var(--tone-success)",
    "var(--tone-info-strong)",
    "#a6142e",
  ];

  function getSharePct(doc: Doc<"fakturowniaDocuments">): number | null {
    if (orderBruttoTotal <= 0) return null;
    return Math.round((doc.totalBrutto / orderBruttoTotal) * 1000) / 10;
  }

  function renderDocRow(doc: Doc<"fakturowniaDocuments">) {
    return (
      <div
        key={doc._id}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          padding: "7px 9px",
          borderRadius: 6,
          background: "var(--bg-nested)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
            {doc.viewUrl ? (
              <a
                href={doc.viewUrl}
                target="_blank"
                rel="noreferrer"
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  color: "var(--text-primary)",
                  textDecoration: "none",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                {doc.number}
                <ExternalLink size={10.5} style={{ color: "var(--text-muted)" }} />
              </a>
            ) : (
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-primary)" }}>
                {doc.number}
              </span>
            )}
            <span
              style={{
                fontSize: 9.5,
                fontWeight: 700,
                padding: "1px 5px",
                borderRadius: 4,
                background: "var(--bg-elevated)",
                color: "var(--text-secondary)",
                border: "1px solid var(--border-default)",
              }}
            >
              VAT {formatVatBadge(doc.vatRate)}
            </span>
          </div>
          <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
            {getDocumentKindLabel(doc.kind)} · {new Date(doc.createdAt).toLocaleDateString("pl-PL")}
            {doc.paymentType ? ` · ${getPaymentTypeLabel(doc.paymentType)}` : ""}
            {doc.paymentToLabel ? ` (${doc.paymentToLabel})` : ""}
          </span>
          {doc.sharepointWebUrl && (
            <a
              href={doc.sharepointWebUrl}
              target="_blank"
              rel="noreferrer"
              style={{
                fontSize: 10.5,
                fontWeight: 600,
                color: "var(--tone-info-strong)",
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                marginTop: 1,
                width: "fit-content",
              }}
              title={doc.sharepointFileName || "Otwórz PDF faktury na OneDrive"}
            >
              <FolderOpen size={10.5} />
              <span>PDF na dysku (Faktury)</span>
              <ExternalLink size={9.5} />
            </a>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          {(doc.kind === "advance" || doc.kind === "vat" || doc.kind === "final") &&
            getSharePct(doc) !== null && (
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "2px 6px",
                  borderRadius: 5,
                  background: "var(--tone-success-bg)",
                  color: "var(--tone-success)",
                  border: "1px solid var(--tone-success-border)",
                  fontFamily: "var(--mono)",
                }}
              >
                {getSharePct(doc)}%
              </span>
            )}
          <div style={{ textAlign: "right" }}>
            <div
              style={{
                fontFamily: "var(--mono)",
                fontSize: 12,
                fontWeight: 700,
                color: "var(--text-primary)",
              }}
            >
              {formatPLN(doc.totalNetto)}
            </div>
            <div style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--text-dim)" }}>
              Brutto: {formatPLN(doc.totalBrutto)}
            </div>
          </div>

          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => {
                const isBaseOrder = doc.kind === "estimate" || doc.kind === "client_order";
                const allDocs = documents ?? [];
                const otherBaseOrders = allDocs.filter(
                  (d) =>
                    d._id !== doc._id &&
                    (d.kind === "estimate" || d.kind === "client_order")
                );
                const linkedChildren = isBaseOrder
                  ? allDocs.filter(
                      (d) =>
                        d._id !== doc._id &&
                        d.kind !== "estimate" &&
                        d.kind !== "client_order" &&
                        (d.parentFakturowniaId === doc.fakturowniaId ||
                          (otherBaseOrders.length === 0 && !d.parentFakturowniaId))
                    )
                  : [];
                setPendingDeleteDoc({
                  id: doc._id,
                  number: doc.number,
                  kind: doc.kind,
                  hasSharepointPdf: Boolean(doc.sharepointItemId),
                  linkedChildCount: linkedChildren.length,
                  linkedChildSharepointCount: linkedChildren.filter((c) =>
                    Boolean(c.sharepointItemId)
                  ).length,
                });
              }}
              title="Usuń dokument z Fakturowni i CRM"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 4,
                borderRadius: 5,
                border: "1px solid var(--border-default)",
                background: "var(--bg-surface)",
                color: "var(--text-accent)",
                cursor: "pointer",
              }}
            >
              <Trash2 size={11.5} />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <section
      style={{
        background: "var(--bg-surface)",
        border: "1px solid var(--overlay-border)",
        borderRadius: 10,
        overflow: "hidden",
      }}
    >
      {/* Nagłówek karty */}
      <div
        style={{
          padding: "12px 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          borderBottom: "1px solid var(--overlay-border)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Receipt size={13} style={{ color: "var(--text-accent)" }} />
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.05em",
              color: "var(--text-muted)",
            }}
          >
            Fakturowanie
          </span>
        </div>

        <button
          type="button"
          onClick={openCreateOrderModal}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            padding: "4px 9px",
            borderRadius: 6,
            border: "1px solid var(--border-default)",
            background: "var(--bg-elevated)",
            color: "var(--text-primary)",
            fontSize: 11,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <FilePlus2 size={11.5} />
          Nowe zamówienie
        </button>
      </div>

      {/* Oś procesu: 3 etapy */}
      <div style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: 12 }}>
        {documents === undefined ? (
          <div style={{ fontSize: 12, color: "var(--text-dim)" }}>Ładowanie procesu…</div>
        ) : (
          <>
            {/* ETAP 1: Zamówienie */}
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {orderDocs.length > 0 ? (
                    <CheckCircle2 size={14} style={{ color: "var(--tone-success)" }} />
                  ) : (
                    <Circle size={14} style={{ color: "var(--text-dim)" }} />
                  )}
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-primary)" }}>
                    1. Zamówienie bazowe
                  </span>
                </div>
                {orderDocs.length === 0 && (
                  <button
                    type="button"
                    onClick={openCreateOrderModal}
                    style={{
                      padding: "3px 9px",
                      borderRadius: 5,
                      border: "none",
                      background: "var(--accent-primary)",
                      color: "var(--text-on-primary)",
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Utwórz zamówienie
                  </button>
                )}
              </div>

              {orderDocs.length === 0 ? (
                <div style={{ fontSize: 11.5, color: "var(--text-dim)", paddingLeft: 20 }}>
                  Utwórz zamówienie w Fakturowni, aby odblokować wystawianie zaliczek i faktur.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 5, paddingLeft: 20 }}>
                  {orderDocs.map(renderDocRow)}
                </div>
              )}
            </div>

            {/* ETAP 2: Zaliczki / Faktura VAT */}
            {primaryOrderDoc && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  paddingTop: 10,
                  borderTop: "1px dashed var(--border-subtle)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {advanceOrVatDocs.length > 0 ? (
                      <CheckCircle2 size={14} style={{ color: "var(--tone-success)" }} />
                    ) : (
                      <Circle size={14} style={{ color: "var(--text-dim)" }} />
                    )}
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-primary)" }}>
                      2. Zaliczki / Faktura VAT
                    </span>
                  </div>

                  <div style={{ display: "inline-flex", gap: 4 }}>
                    <button
                      type="button"
                      disabled={remainingBrutto <= 0}
                      onClick={() => openInvoiceWizard(primaryOrderDoc, "advance")}
                      title={
                        remainingBrutto <= 0
                          ? "Wykorzystano już 100% wartości zamówienia"
                          : "Wystaw fakturę zaliczkową"
                      }
                      style={{
                        padding: "3px 8px",
                        borderRadius: 5,
                        border: "1px solid var(--border-default)",
                        background: "var(--bg-elevated)",
                        color: "var(--text-primary)",
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: remainingBrutto <= 0 ? "not-allowed" : "pointer",
                        opacity: remainingBrutto <= 0 ? 0.5 : 1,
                      }}
                    >
                      + Zaliczka
                    </button>
                    <button
                      type="button"
                      onClick={() => openInvoiceWizard(primaryOrderDoc, "vat")}
                      style={{
                        padding: "3px 8px",
                        borderRadius: 5,
                        border: "1px solid var(--border-default)",
                        background: "var(--bg-elevated)",
                        color: "var(--text-primary)",
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      + FV
                    </button>
                  </div>
                </div>

                {/* Segmentowany pasek postępu rozliczenia z podziałem na % zaliczek */}
                <div style={{ paddingLeft: 20, display: "flex", flexDirection: "column", gap: 5 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: isOverInvoiced ? "var(--text-accent)" : "var(--text-dim)", fontWeight: isOverInvoiced ? 700 : 400 }}>
                    <span>Zafakturowano: {rawProgressPct}%</span>
                    <span style={{ fontFamily: "var(--mono)" }}>
                      {formatPLN(invoicedBrutto)} / {formatPLN(orderBruttoTotal)}
                    </span>
                  </div>
                  <div
                    style={{
                      height: 8,
                      borderRadius: 999,
                      background: "var(--bg-progress-track)",
                      overflow: "hidden",
                      display: "flex",
                      gap: 1,
                    }}
                  >
                    {[...advanceOrVatDocs, ...finalDocs]
                      .slice()
                      .reverse()
                      .map((doc, idx) => {
                        const share = getSharePct(doc) ?? 0;
                        const totalForScale = Math.max(orderBruttoTotal, invoicedBrutto, 1);
                        const widthPct = Math.max(2, Math.round((doc.totalBrutto / totalForScale) * 1000) / 10);
                        const bg = segmentColors[idx % segmentColors.length];
                        return (
                          <div
                            key={doc._id}
                            title={`${doc.number}: ${share}% (${formatPLN(doc.totalBrutto)})`}
                            style={{
                              height: "100%",
                              width: `${widthPct}%`,
                              background: bg,
                              transition: "width 200ms ease",
                            }}
                          />
                        );
                      })}
                  </div>
                </div>

                {advanceOrVatDocs.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 5, paddingLeft: 20, marginTop: 2 }}>
                    {advanceOrVatDocs.map(renderDocRow)}
                  </div>
                )}
              </div>
            )}

            {/* ETAP 3: Faktura końcowa */}
            {primaryOrderDoc && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  paddingTop: 10,
                  borderTop: "1px dashed var(--border-subtle)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {finalDocs.length > 0 ? (
                      <CheckCircle2 size={14} style={{ color: "var(--tone-success)" }} />
                    ) : (
                      <Circle size={14} style={{ color: "var(--text-dim)" }} />
                    )}
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-primary)" }}>
                      3. Faktura końcowa
                    </span>
                  </div>

                  {finalDocs.length === 0 && (
                    <button
                      type="button"
                      onClick={() => openInvoiceWizard(primaryOrderDoc, "final")}
                      style={{
                        padding: "3px 9px",
                        borderRadius: 5,
                        border: "none",
                        background: "#a6142e",
                        color: "#ffffff",
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Wystaw końcową
                    </button>
                  )}
                </div>

                {finalDocs.length === 0 ? (
                  <div style={{ fontSize: 11, color: "var(--text-dim)", paddingLeft: 20 }}>
                    Pozostało do rozliczenia:{" "}
                    <strong style={{ fontFamily: "var(--mono)", color: "var(--text-secondary)" }}>
                      {formatPLN(remainingBrutto)}
                    </strong>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 5, paddingLeft: 20 }}>
                    {finalDocs.map(renderDocRow)}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Modal tworzenia zamówienia (Etap 1) w kolorach CRM */}
      {orderModalOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9998,
            padding: 16,
          }}
          onClick={() => !submittingOrder && setOrderModalOpen(false)}
        >
          <form
            onSubmit={handleOrderSubmit}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 640,
              maxHeight: "90vh",
              overflowY: "auto",
              background: "var(--bg-surface)",
              border: "1px solid var(--border-default)",
              borderRadius: 10,
              padding: 16,
              display: "flex",
              flexDirection: "column",
              gap: 10,
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.5)",
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>
                  Etap 1 · Utwórz zamówienie w Fakturowni
                </h2>
                <div style={{ fontSize: 11.5, color: "var(--text-dim)", marginTop: 1 }}>
                  Zlecenie {order.orderNumber}
                </div>
              </div>
              <button
                type="button"
                onClick={() => !submittingOrder && setOrderModalOpen(false)}
                style={{ background: "transparent", border: "none", color: "var(--text-muted)", cursor: "pointer", padding: 4 }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Kompaktowa karta Nabywcy */}
            <div
              style={{
                padding: "9px 11px",
                borderRadius: 8,
                background: "var(--bg-nested)",
                border: "1px solid var(--border-subtle)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <Building2 size={14} style={{ color: "var(--text-accent)", flexShrink: 0 }} />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 700,
                        color: "var(--text-primary)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {buyerName || "Brak nazwy nabywcy"}
                      {buyerNip && (
                        <span style={{ fontWeight: 500, color: "var(--text-dim)", marginLeft: 8, fontSize: 11.5 }}>
                          NIP: {buyerNip}
                        </span>
                      )}
                    </div>
                    {(buyerStreet || buyerPostalCity) && (
                      <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
                        {[buyerStreet, buyerPostalCity].filter(Boolean).join(", ")}
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setEditingBuyer((v) => !v)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "4px 8px",
                    borderRadius: 5,
                    border: "1px solid var(--border-default)",
                    background: "var(--bg-surface)",
                    color: "var(--text-secondary)",
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer",
                    flexShrink: 0,
                  }}
                >
                  <Pencil size={11} />
                  {editingBuyer ? "Gotowe" : "Edytuj"}
                </button>
              </div>

              {editingBuyer && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, paddingTop: 6, borderTop: "1px solid var(--border-subtle)" }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>Nazwa nabywcy *</label>
                    <input type="text" value={buyerName} onChange={(e) => setBuyerName(e.target.value)} className="fluent-input" style={{ padding: "5px 8px", fontSize: 12 }} />
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>NIP</label>
                    <input type="text" value={buyerNip} onChange={(e) => setBuyerNip(e.target.value)} className="fluent-input" style={{ padding: "5px 8px", fontSize: 12 }} />
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>Ulica i nr</label>
                    <input type="text" value={buyerStreet} onChange={(e) => setBuyerStreet(e.target.value)} className="fluent-input" style={{ padding: "5px 8px", fontSize: 12 }} />
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>Kod i miasto</label>
                    <input type="text" value={buyerPostalCity} onChange={(e) => setBuyerPostalCity(e.target.value)} className="fluent-input" style={{ padding: "5px 8px", fontSize: 12 }} />
                  </div>
                </div>
              )}
            </div>

            {/* Pozycje */}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-primary)" }}>
                  Pozycje na dokumencie
                </span>
                <button
                  type="button"
                  onClick={addPositionRow}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "4px 9px",
                    borderRadius: 5,
                    border: "1px solid var(--border-default)",
                    background: "var(--bg-elevated)",
                    color: "var(--text-primary)",
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <Plus size={12} /> Dodaj pozycję
                </button>
              </div>

              {positions.map((row, idx) => {
                const allVatPresets = presetsByVat.get(row.vatRate) ?? [];
                const query = row.name.trim().toLowerCase();
                const filteredPresets = query
                  ? allVatPresets.filter(
                      (p) =>
                        p.name.toLowerCase().includes(query) ||
                        allVatPresets.some((exact) => exact.name === row.name.trim())
                    )
                  : allVatPresets;
                const exactInDict = allVatPresets.some((p) => p.name.toLowerCase() === query);
                const qty = Number(row.quantity.replace(",", ".")) || 0;
                const price = Number(row.priceNetto.replace(/\s/g, "").replace(",", ".")) || 0;
                const lineBrutto = computeLineBrutto(price, qty, row.vatRate);

                return (
                  <div
                    key={row.key}
                    style={{
                      padding: "9px 11px",
                      borderRadius: 8,
                      background: "var(--bg-nested)",
                      border: "1px solid var(--border-subtle)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 7,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-dim)" }}>
                          #{idx + 1} · VAT:
                        </span>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                          {VAT_RATE_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => updateRowVatRate(row.key, opt.value)}
                              style={pillBaseStyle(row.vatRate === opt.value)}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {positions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removePositionRow(row.key)}
                          style={{ background: "transparent", border: "none", color: "var(--text-accent)", cursor: "pointer", padding: 2 }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-secondary)" }}>
                          Nazwa pozycji na fakturze *
                        </label>
                        <a
                          href="/admin/konfiguracje?tab=pozycje-faktur"
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontSize: 10.5, color: "var(--text-accent)", textDecoration: "none", fontWeight: 600 }}
                        >
                          Zarządzaj słownikiem ↗
                        </a>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <input
                          type="text"
                          value={row.name}
                          onChange={(e) => updateRowField(row.key, "name", e.target.value)}
                          className="fluent-input"
                          style={{ padding: "5px 9px", fontSize: 12, flex: 1 }}
                          placeholder={`Wpisz lub wybierz pozycję dla VAT ${formatVatBadge(row.vatRate)}...`}
                        />
                        {row.name.trim() && !exactInDict && (
                          <button
                            type="button"
                            disabled={savingPresetKey === row.key}
                            onClick={() => void handleSaveToDictionary(row)}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              padding: "5px 9px",
                              borderRadius: 6,
                              border: "1px solid var(--border-default)",
                              background: "var(--bg-surface)",
                              color: "var(--text-primary)",
                              fontSize: 11,
                              fontWeight: 600,
                              cursor: "pointer",
                              whiteSpace: "nowrap",
                            }}
                          >
                            <BookmarkPlus size={12} />
                            {savingPresetKey === row.key ? "Zapis..." : "Zapisz w słowniku"}
                          </button>
                        )}
                      </div>

                      {filteredPresets.length > 0 ? (
                        <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                          {filteredPresets.map((preset) => {
                            const selected = row.name.trim() === preset.name;
                            return (
                              <button
                                key={preset._id}
                                type="button"
                                onClick={() => selectPresetForRow(row.key, preset)}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 4,
                                  padding: "3px 8px",
                                  borderRadius: 6,
                                  fontSize: 11.5,
                                  fontWeight: selected ? 700 : 500,
                                  cursor: "pointer",
                                  border: selected
                                    ? "1px solid var(--tone-success-border)"
                                    : "1px solid var(--border-default)",
                                  background: selected
                                    ? "var(--tone-success)"
                                    : "var(--bg-input)",
                                  color: selected ? "#ffffff" : "var(--text-secondary)",
                                }}
                              >
                                {selected && <Check size={11} />}
                                <span>{preset.name}</span>
                                {preset.unit && (
                                  <span style={{ opacity: 0.75, fontSize: 10.5 }}>({preset.unit})</span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                          Brak pozycji w słowniku dla VAT {formatVatBadge(row.vatRate)} — wpisz nazwę powyżej.
                        </div>
                      )}
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "68px 68px 1fr 110px", gap: 8, alignItems: "end" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>Ilość</label>
                        <input
                          type="text"
                          value={row.quantity}
                          onChange={(e) => updateRowField(row.key, "quantity", e.target.value)}
                          className="fluent-input"
                          style={{ padding: "5px 7px", fontSize: 12, fontFamily: "var(--mono)" }}
                        />
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>Jedn.</label>
                        <input
                          type="text"
                          value={row.unit}
                          onChange={(e) => updateRowField(row.key, "unit", e.target.value)}
                          className="fluent-input"
                          style={{ padding: "5px 7px", fontSize: 12 }}
                        />
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>Cena jedn. netto (zł)</label>
                        <input
                          type="text"
                          value={row.priceNetto}
                          onChange={(e) => updateRowField(row.key, "priceNetto", e.target.value)}
                          className="fluent-input"
                          style={{ padding: "5px 8px", fontSize: 12, fontFamily: "var(--mono)", textAlign: "right" }}
                        />
                      </div>
                      <div style={{ textAlign: "right", paddingBottom: 4 }}>
                        <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>Brutto</div>
                        <div style={{ fontFamily: "var(--mono)", fontSize: 13, fontWeight: 700, color: "var(--text-primary)" }}>
                          {formatPLN(lineBrutto)}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="fluent-input"
              style={{ padding: "6px 9px", fontSize: 12 }}
              placeholder={`Uwagi na dokumencie (opcjonalnie, np. Dotyczy zlecenia ${order.orderNumber})`}
            />

            {createdOrderResult ? (
              <div
                style={{
                  padding: "16px 14px",
                  borderRadius: 8,
                  background: "var(--tone-success-bg)",
                  border: "1px solid var(--tone-success-border)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <CheckCircle2 size={20} style={{ color: "var(--tone-success)", flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--tone-success)" }}>
                      Utworzono w Fakturowni: {createdOrderResult.number}
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 2 }}>
                      Dokument został zapisany w procesie Fakturowania.
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <a
                    href={createdOrderResult.viewUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "6px 11px",
                      borderRadius: 6,
                      background: "var(--bg-surface)",
                      border: "1px solid var(--border-default)",
                      color: "var(--text-primary)",
                      fontSize: 11.5,
                      fontWeight: 600,
                      textDecoration: "none",
                    }}
                  >
                    Otwórz ↗
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setOrderModalOpen(false);
                      setCreatedOrderResult(null);
                    }}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 6,
                      border: "none",
                      background: "var(--accent-primary)",
                      color: "var(--text-on-primary)",
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Zamknij
                  </button>
                </div>
              </div>
            ) : (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  paddingTop: 10,
                  borderTop: "1px solid var(--border-subtle)",
                  flexWrap: "wrap",
                }}
              >
                <div
                  style={{
                    fontFamily: "var(--mono)",
                    fontSize: 11.5,
                    color: "var(--text-secondary)",
                    display: "flex",
                    flexWrap: "wrap",
                    gap: "2px 10px",
                  }}
                >
                  <span style={{ whiteSpace: "nowrap" }}>
                    Netto: <strong style={{ color: "var(--text-primary)" }}>{formatPLN(orderTotals.netto)}</strong>
                  </span>
                  <span style={{ whiteSpace: "nowrap" }}>
                    VAT: <strong>{formatPLN(orderTotals.vat)}</strong>
                  </span>
                  <span style={{ whiteSpace: "nowrap" }}>
                    Brutto: <strong style={{ color: "var(--text-accent)" }}>{formatPLN(orderTotals.brutto)}</strong>
                  </span>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0, marginLeft: "auto" }}>
                  <button
                    type="button"
                    disabled={submittingOrder}
                    onClick={() => setOrderModalOpen(false)}
                    style={{
                      background: "transparent",
                      border: "1px solid var(--border-default)",
                      borderRadius: 6,
                      color: "var(--text-muted)",
                      fontSize: 12,
                      fontWeight: 600,
                      padding: "7px 14px",
                      cursor: "pointer",
                    }}
                  >
                    Anuluj
                  </button>
                  <button
                    type="submit"
                    disabled={submittingOrder}
                    style={{
                      background: "#a6142e",
                      border: "none",
                      borderRadius: 6,
                      color: "#ffffff",
                      fontSize: 12,
                      fontWeight: 700,
                      padding: "7px 16px",
                      cursor: submittingOrder ? "not-allowed" : "pointer",
                      opacity: submittingOrder ? 0.7 : 1,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {submittingOrder ? "Wysyłanie..." : "Utwórz w Fakturowni"}
                  </button>
                </div>
              </div>
            )}
          </form>
        </div>
      )}

      {/* Kreator 2-krokowy wystawiania faktury (FV / zaliczkowa / końcowa) w kolorach CRM */}
      {invoiceSourceDoc && (() => {
        const availableAdvances = (documents ?? []).filter(
          (d) =>
            d.kind === "advance" &&
            (d.parentFakturowniaId === invoiceSourceDoc.fakturowniaId || !d.parentFakturowniaId)
        );
        const existingAdvBrutto =
          Math.round(availableAdvances.reduce((acc, a) => acc + a.totalBrutto, 0) * 100) / 100;
        const maxRemainingBrutto = Math.max(
          0,
          Math.round((invoiceSourceDoc.totalBrutto - existingAdvBrutto) * 100) / 100
        );
        const maxRemainingPct =
          invoiceSourceDoc.totalBrutto > 0
            ? Math.max(0, Math.round((maxRemainingBrutto / invoiceSourceDoc.totalBrutto) * 1000) / 10)
            : 0;

        const parsedAdv = Number(advanceValue.replace(/\s/g, "").replace(",", ".")) || 0;
        const estimatedAdvanceBrutto =
          advanceMode === "percent"
            ? Math.round(invoiceSourceDoc.totalBrutto * (parsedAdv / 100) * 100) / 100
            : Math.round(parsedAdv * 100) / 100;

        const advanceValidationError =
          invoiceKind === "advance"
            ? maxRemainingBrutto <= 0
              ? "Wykorzystano już 100% wartości zamówienia na zaliczki. Wystaw fakturę końcową."
              : !Number.isFinite(parsedAdv) || parsedAdv <= 0
                ? "Podaj wartość zaliczki większą od 0."
                : advanceMode === "percent" && parsedAdv > 100
                  ? "Procent zaliczki nie może przekraczać 100%."
                  : estimatedAdvanceBrutto > maxRemainingBrutto + 0.01
                    ? `Przekroczono 100% zamówienia — maksymalna pozostała zaliczka to ${maxRemainingPct}% (${formatPLN(maxRemainingBrutto)}).`
                    : null
            : null;

        return (
          <div
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(0, 0, 0, 0.65)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 9998,
              padding: 16,
            }}
            onClick={() => !submittingInvoice && setInvoiceSourceDoc(null)}
          >
            <form
              onSubmit={handleInvoiceSubmit}
              onClick={(e) => e.stopPropagation()}
              style={{
                width: "100%",
                maxWidth: 540,
                maxHeight: "90vh",
                overflowY: "auto",
                background: "var(--bg-surface)",
                border: "1px solid var(--border-default)",
                borderRadius: 10,
                padding: 16,
                display: "flex",
                flexDirection: "column",
                gap: 14,
                boxShadow: "0 20px 50px rgba(0, 0, 0, 0.5)",
              }}
            >
              {/* Nagłówek + Pasek kroków procesu */}
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>
                      {invoiceKind === "advance"
                        ? `Faktura zaliczkowa #${availableAdvances.length + 1}`
                        : invoiceKind === "final"
                          ? "Faktura końcowa"
                          : "Faktura VAT (FV)"}
                    </h2>
                    <div style={{ fontSize: 11.5, color: "var(--text-dim)", marginTop: 2 }}>
                      Zamówienie bazowe: <strong>{invoiceSourceDoc.number}</strong> · {formatPLN(invoiceSourceDoc.totalBrutto)} brutto
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => !submittingInvoice && setInvoiceSourceDoc(null)}
                    style={{ background: "transparent", border: "none", color: "var(--text-muted)", cursor: "pointer", padding: 4 }}
                  >
                    <X size={16} />
                  </button>
                </div>

                {/* Stepper procesu */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 6,
                    padding: 4,
                    borderRadius: 8,
                    background: "var(--bg-nested)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  {[
                    { step: 1 as const, label: "1. Typ i kwota dokumentu" },
                    { step: 2 as const, label: "2. Płatność i wystawienie" },
                  ].map((s) => {
                    const active = invoiceStep === s.step;
                    const completed = invoiceStep > s.step;
                    return (
                      <button
                        key={s.step}
                        type="button"
                        onClick={() => setInvoiceStep(s.step)}
                        style={{
                          padding: "6px 10px",
                          borderRadius: 6,
                          border: "none",
                          fontSize: 11.5,
                          fontWeight: 700,
                          cursor: "pointer",
                          background: active
                            ? "var(--accent-primary)"
                            : completed
                              ? "var(--tone-success-bg)"
                              : "transparent",
                          color: active
                            ? "var(--text-on-primary)"
                            : completed
                              ? "var(--tone-success)"
                              : "var(--text-muted)",
                        }}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* KROK 1: Typ dokumentu i kwota */}
              {invoiceStep === 1 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
                    {(
                      [
                        { value: "advance", title: `Zaliczka #${availableAdvances.length + 1}`, sub: "Częściowa wpłata" },
                        { value: "final", title: "Końcowa", sub: "Rozlicza zaliczki" },
                        { value: "vat", title: "Faktura VAT", sub: "Pełna faktura" },
                      ] as const
                    ).map((opt) => {
                      const active = invoiceKind === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setInvoiceKind(opt.value)}
                          style={{
                            padding: "8px 10px",
                            borderRadius: 7,
                            textAlign: "left",
                            cursor: "pointer",
                            border: active ? "1.5px solid var(--accent-primary)" : "1px solid var(--border-default)",
                            background: active ? "var(--accent-primary)" : "var(--bg-nested)",
                            color: active ? "var(--text-on-primary)" : "var(--text-primary)",
                          }}
                        >
                          <div style={{ fontSize: 12, fontWeight: 700 }}>{opt.title}</div>
                          <div style={{ fontSize: 10.5, opacity: active ? 0.8 : 0.65 }}>{opt.sub}</div>
                        </button>
                      );
                    })}
                  </div>

                  {invoiceKind === "advance" && (
                    <div
                      style={{
                        padding: 12,
                        borderRadius: 8,
                        background: "var(--bg-nested)",
                        border: "1px solid var(--border-subtle)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                        <div style={{ display: "inline-flex", gap: 4 }}>
                          {(
                            [
                              { value: "percent", label: "Procent (%)" },
                              { value: "amount", label: "Kwota brutto (zł)" },
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.value}
                              type="button"
                              onClick={() => {
                                setAdvanceMode(m.value);
                                setAdvanceValue(
                                  m.value === "percent"
                                    ? "30"
                                    : String(Math.round(invoiceSourceDoc.totalBrutto * 0.3 * 100) / 100)
                                );
                              }}
                              style={pillBaseStyle(advanceMode === m.value)}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>

                        {advanceMode === "percent" && (
                          <div style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
                            {["20", "30", "40", "50"].map((pct) => {
                              const pctNum = Number(pct);
                              const disabled = pctNum > maxRemainingPct + 0.01;
                              return (
                                <button
                                  key={pct}
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => setAdvanceValue(pct)}
                                  style={{
                                    ...pillBaseStyle(advanceValue === pct),
                                    opacity: disabled ? 0.4 : 1,
                                    cursor: disabled ? "not-allowed" : "pointer",
                                  }}
                                >
                                  {pct}%
                                </button>
                              );
                            })}
                            {maxRemainingPct > 0 && (
                              <button
                                type="button"
                                onClick={() => setAdvanceValue(String(maxRemainingPct))}
                                style={pillBaseStyle(advanceValue === String(maxRemainingPct))}
                                title="Wypełnij pozostałą dostępną kwotę"
                              >
                                Max ({maxRemainingPct}%)
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                        <input
                          type="text"
                          value={advanceValue}
                          onChange={(e) => setAdvanceValue(e.target.value)}
                          className="fluent-input"
                          style={{
                            padding: "6px 9px",
                            fontSize: 13,
                            fontFamily: "var(--mono)",
                            width: 140,
                            borderColor: advanceValidationError ? "var(--text-accent)" : undefined,
                          }}
                        />
                        <div style={{ fontSize: 12, color: "var(--text-secondary)", fontFamily: "var(--mono)" }}>
                          Zaliczka: <strong style={{ color: "var(--text-accent)" }}>{formatPLN(estimatedAdvanceBrutto)}</strong> brutto
                        </div>
                      </div>

                      <div style={{ fontSize: 11, color: advanceValidationError ? "var(--text-accent)" : "var(--text-dim)", fontWeight: advanceValidationError ? 600 : 400 }}>
                        {advanceValidationError
                          ? advanceValidationError
                          : `Pozostało do rozliczenia na zaliczki: ${maxRemainingPct}% (${formatPLN(maxRemainingBrutto)} brutto)`}
                      </div>
                    </div>
                  )}

                  {invoiceKind === "final" && (
                    <div
                      style={{
                        padding: 12,
                        borderRadius: 8,
                        background: "var(--bg-nested)",
                        border: "1px solid var(--border-subtle)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-secondary)" }}>
                        Zaliczki do rozliczenia na fakturze końcowej
                      </div>
                      {availableAdvances.length === 0 ? (
                        <div style={{ fontSize: 11.5, color: "var(--text-dim)" }}>
                          Brak wcześniejszych zaliczek — faktura końcowa rozliczy pełną kwotę zamówienia.
                        </div>
                      ) : (
                        availableAdvances.map((adv) => (
                          <label
                            key={adv._id}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              padding: "6px 9px",
                              borderRadius: 6,
                              background: "var(--bg-surface)",
                              border: "1px solid var(--border-subtle)",
                              cursor: "pointer",
                              fontSize: 12,
                            }}
                          >
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                              <input
                                type="checkbox"
                                checked={selectedAdvanceIds.includes(adv.fakturowniaId)}
                                onChange={() => toggleAdvanceId(adv.fakturowniaId)}
                              />
                              <strong>{adv.number}</strong>
                            </span>
                            <span style={{ fontFamily: "var(--mono)", color: "var(--text-secondary)" }}>
                              {formatPLN(adv.totalBrutto)} brutto
                            </span>
                          </label>
                        ))
                      )}
                    </div>
                  )}

                  {invoiceKind === "vat" && (
                    <div
                      style={{
                        padding: 12,
                        borderRadius: 8,
                        background: "var(--bg-nested)",
                        border: "1px solid var(--border-subtle)",
                        fontSize: 12,
                        color: "var(--text-secondary)",
                      }}
                    >
                      Pozycje zostaną skopiowane z zamówienia <strong>{invoiceSourceDoc.number}</strong> (łącznie{" "}
                      <strong style={{ fontFamily: "var(--mono)" }}>{formatPLN(invoiceSourceDoc.totalBrutto)}</strong> brutto).
                    </div>
                  )}

                  {/* Wybór nazwy pozycji na fakturze (przefiltrowany po VAT zamówienia) */}
                  {(() => {
                    const vatPresets = presetsByVat.get(invoiceSourceDoc.vatRate) ?? [];
                    const q = invoicePositionName.trim().toLowerCase();
                    const exactMatch = vatPresets.some((p) => p.name.toLowerCase() === q);
                    return (
                      <div
                        style={{
                          padding: "10px 12px",
                          borderRadius: 8,
                          background: "var(--bg-nested)",
                          border: "1px solid var(--border-subtle)",
                          display: "flex",
                          flexDirection: "column",
                          gap: 6,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                          <label style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-secondary)" }}>
                            Nazwa pozycji na fakturze (VAT {formatVatBadge(invoiceSourceDoc.vatRate)})
                          </label>
                          <a
                            href="/admin/konfiguracje?tab=pozycje-faktur"
                            target="_blank"
                            rel="noreferrer"
                            style={{ fontSize: 10.5, color: "var(--text-accent)", textDecoration: "none", fontWeight: 600 }}
                          >
                            Słownik pozycji ↗
                          </a>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <input
                            type="text"
                            value={invoicePositionName}
                            onChange={(e) => setInvoicePositionName(e.target.value)}
                            className="fluent-input"
                            style={{ padding: "5px 9px", fontSize: 12, flex: 1 }}
                            placeholder="Domyślna z zamówienia lub wpisz własną..."
                          />
                          {invoicePositionName.trim() && !exactMatch && (
                            <button
                              type="button"
                              disabled={savingInvoicePreset}
                              onClick={async () => {
                                const clean = invoicePositionName.trim();
                                if (!clean) return;
                                setSavingInvoicePreset(true);
                                try {
                                  await createPreset({
                                    name: clean,
                                    vatRate: invoiceSourceDoc.vatRate,
                                    isActive: true,
                                  });
                                  toast.success(`Zapisano „${clean}” w słowniku`);
                                } catch (err) {
                                  toast.error(err instanceof Error ? err.message : "Błąd zapisu");
                                } finally {
                                  setSavingInvoicePreset(false);
                                }
                              }}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                padding: "5px 9px",
                                borderRadius: 6,
                                border: "1px solid var(--border-default)",
                                background: "var(--bg-surface)",
                                color: "var(--text-primary)",
                                fontSize: 11,
                                fontWeight: 600,
                                cursor: "pointer",
                                whiteSpace: "nowrap",
                              }}
                            >
                              <BookmarkPlus size={12} />
                              {savingInvoicePreset ? "Zapis..." : "Zapisz"}
                            </button>
                          )}
                        </div>

                        {vatPresets.length > 0 && (
                          <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                            {vatPresets.map((preset) => {
                              const selected = invoicePositionName.trim() === preset.name;
                              return (
                                <button
                                  key={preset._id}
                                  type="button"
                                  onClick={() => setInvoicePositionName(preset.name)}
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 4,
                                    padding: "3px 8px",
                                    borderRadius: 6,
                                    fontSize: 11,
                                    fontWeight: selected ? 700 : 500,
                                    cursor: "pointer",
                                    border: selected
                                      ? "1px solid var(--tone-success-border)"
                                      : "1px solid var(--border-default)",
                                    background: selected ? "var(--tone-success)" : "var(--bg-input)",
                                    color: selected ? "#ffffff" : "var(--text-secondary)",
                                  }}
                                >
                                  {selected && <Check size={10.5} />}
                                  <span>{preset.name}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* KROK 2: Płatność i wystawienie */}
              {invoiceStep === 2 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <label style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-secondary)" }}>
                      Typ płatności
                    </label>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {PAYMENT_TYPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setPaymentType(opt.value)}
                          style={pillBaseStyle(paymentType === opt.value)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <label style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-secondary)" }}>
                      Termin płatności
                    </label>
                    <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
                      {(
                        [
                          { value: "7", label: "7 dni" },
                          { value: "14", label: "14 dni" },
                          { value: "21", label: "21 dni" },
                          { value: "30", label: "30 dni" },
                          { value: "custom_days", label: "Własne dni" },
                          { value: "date", label: "Kalendarz" },
                          { value: "off", label: "Brak" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setPaymentDuePreset(opt.value)}
                          style={{
                            ...pillBaseStyle(paymentDuePreset === opt.value),
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                          }}
                        >
                          {opt.value === "date" && <Calendar size={11} />}
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {paymentDuePreset === "custom_days" && (
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 2 }}>
                        <input
                          type="number"
                          min={0}
                          max={365}
                          value={customDueDays}
                          onChange={(e) => setCustomDueDays(e.target.value)}
                          className="fluent-input"
                          style={{ padding: "5px 8px", fontSize: 12.5, width: 90, fontFamily: "var(--mono)" }}
                        />
                        <span style={{ fontSize: 12, color: "var(--text-dim)" }}>dni od daty wystawienia</span>
                      </div>
                    )}

                    {paymentDuePreset === "date" && (
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 2 }}>
                        <input
                          type="date"
                          value={customDueDate}
                          onChange={(e) => setCustomDueDate(e.target.value)}
                          className="fluent-input"
                          style={{ padding: "5px 9px", fontSize: 12.5, width: 165 }}
                        />
                        <span style={{ fontSize: 11.5, color: "var(--text-dim)" }}>Dokładna data płatności</span>
                      </div>
                    )}
                  </div>

                  <input
                    type="text"
                    value={invoiceNotes}
                    onChange={(e) => setInvoiceNotes(e.target.value)}
                    className="fluent-input"
                    style={{ padding: "6px 9px", fontSize: 12 }}
                    placeholder={`Uwagi na fakturze (opcjonalnie, np. Dotyczy ${invoiceSourceDoc.number})`}
                  />
                </div>
              )}

              {/* Stopka nawigacji kroków lub status sukcesu */}
              {createdInvoiceResult ? (
                <div
                  style={{
                    padding: "14px 12px",
                    borderRadius: 8,
                    background: "var(--tone-success-bg)",
                    border: "1px solid var(--tone-success-border)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <CheckCircle2 size={20} style={{ color: "var(--tone-success)", flexShrink: 0 }} />
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--tone-success)" }}>
                        Wystawiono w Fakturowni: {createdInvoiceResult.number}
                      </div>
                      <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 2 }}>
                        Faktura i plik PDF zostały zapisane.
                      </div>
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <a
                      href={createdInvoiceResult.viewUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "6px 10px",
                        borderRadius: 6,
                        background: "var(--bg-surface)",
                        border: "1px solid var(--border-default)",
                        color: "var(--text-primary)",
                        fontSize: 11.5,
                        fontWeight: 600,
                        textDecoration: "none",
                      }}
                    >
                      Otwórz ↗
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setInvoiceSourceDoc(null);
                        setCreatedInvoiceResult(null);
                      }}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "none",
                        background: "var(--accent-primary)",
                        color: "var(--text-on-primary)",
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Zamknij
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    paddingTop: 10,
                    borderTop: "1px solid var(--border-subtle)",
                  }}
                >
                  {invoiceStep === 2 ? (
                    <button
                      type="button"
                      disabled={submittingInvoice}
                      onClick={() => setInvoiceStep(1)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        background: "transparent",
                        border: "1px solid var(--border-default)",
                        borderRadius: 6,
                        color: "var(--text-secondary)",
                        fontSize: 12,
                        fontWeight: 600,
                        padding: "7px 12px",
                        cursor: "pointer",
                      }}
                    >
                      <ArrowLeft size={13} /> Wstecz
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setInvoiceSourceDoc(null)}
                      style={{
                        background: "transparent",
                        border: "1px solid var(--border-default)",
                        borderRadius: 6,
                        color: "var(--text-muted)",
                        fontSize: 12,
                        fontWeight: 600,
                        padding: "7px 14px",
                        cursor: "pointer",
                      }}
                    >
                      Anuluj
                    </button>
                  )}

                  {invoiceStep === 1 ? (
                    <button
                      type="button"
                      disabled={Boolean(advanceValidationError)}
                      onClick={() => setInvoiceStep(2)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        background: "var(--accent-primary)",
                        border: "none",
                        borderRadius: 6,
                        color: "var(--text-on-primary)",
                        fontSize: 12,
                        fontWeight: 700,
                        padding: "7px 16px",
                        cursor: advanceValidationError ? "not-allowed" : "pointer",
                        opacity: advanceValidationError ? 0.5 : 1,
                      }}
                    >
                      Dalej: Płatność <ArrowRight size={13} />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={submittingInvoice || Boolean(advanceValidationError)}
                      style={{
                        background: "#a6142e",
                        border: "none",
                        borderRadius: 6,
                        color: "#ffffff",
                        fontSize: 12,
                        fontWeight: 700,
                        padding: "7px 16px",
                        cursor: submittingInvoice || advanceValidationError ? "not-allowed" : "pointer",
                        opacity: submittingInvoice || advanceValidationError ? 0.7 : 1,
                      }}
                    >
                      {submittingInvoice ? "Wystawianie..." : "Wystaw w Fakturowni"}
                    </button>
                  )}
                </div>
              )}
            </form>
          </div>
        );
      })()}

      <ConfirmModal
        open={Boolean(pendingDeleteDoc)}
        title={
          pendingDeleteDoc &&
          (pendingDeleteDoc.kind === "estimate" || pendingDeleteDoc.kind === "client_order")
            ? "Usunąć zamówienie bazowe?"
            : "Usunąć dokument z Fakturowni?"
        }
        description={
          pendingDeleteDoc
            ? pendingDeleteDoc.kind === "estimate" || pendingDeleteDoc.kind === "client_order"
              ? pendingDeleteDoc.linkedChildCount > 0
                ? `Zamówienie bazowe ${pendingDeleteDoc.number} zostanie usunięte z Fakturowni i CRM. Powiązane faktury (${pendingDeleteDoc.linkedChildCount}) zostaną odpięte od tego zlecenia${
                    pendingDeleteDoc.linkedChildSharepointCount > 0
                      ? `, a ich pliki PDF (${pendingDeleteDoc.linkedChildSharepointCount}) w folderze SharePoint „Faktury” zostaną usunięte`
                      : ""
                  }.`
                : `Zamówienie bazowe ${pendingDeleteDoc.number} zostanie usunięte z Fakturowni oraz z listy w CRM.`
              : pendingDeleteDoc.hasSharepointPdf
                ? `Dokument ${pendingDeleteDoc.number} zostanie usunięty z Fakturowni, z listy w CRM oraz z folderu SharePoint „Faktury”.`
                : `Dokument ${pendingDeleteDoc.number} zostanie usunięty z Fakturowni oraz z listy w CRM.`
            : ""
        }
        confirmLabel="Tak, usuń"
        variant="danger"
        loading={deletingDoc}
        onConfirm={() => void confirmDeleteDocument()}
        onCancel={() => {
          if (!deletingDoc) setPendingDeleteDoc(null);
        }}
      />
    </section>
  );
}
