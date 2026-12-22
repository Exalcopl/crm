"use client";

import React, { useMemo, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import {
  BookmarkPlus,
  Building2,
  Check,
  ExternalLink,
  FilePlus2,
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

function computeLineBrutto(priceNetto: number, quantity: number, vatRate: string): number {
  const lineNetto = priceNetto * quantity;
  if (/^\d+$/.test(vatRate)) {
    const rate = Number(vatRate);
    return Math.round(lineNetto * (1 + rate / 100) * 100) / 100;
  }
  return Math.round(lineNetto * 100) / 100;
}

export function OrderFakturowniaCard({
  order,
}: {
  order: Doc<"orders">;
}) {
  const client = useQuery(
    api.clients.get,
    order.clientId ? { id: order.clientId } : "skip"
  );
  const documents = useQuery(api.fakturowniaDocuments.listByOrder, { orderId: order._id });
  const presets = useQuery(api.invoiceItemPresets.list, { onlyActive: true });
  const createInFakturownia = useAction(api.fakturownia.createOrderInFakturownia);
  const createPreset = useMutation(api.invoiceItemPresets.create);

  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savingPresetKey, setSavingPresetKey] = useState<string | null>(null);
  const [kind, setKind] = useState<"client_order" | "proforma">("client_order");
  const [notes, setNotes] = useState("");
  const [editingBuyer, setEditingBuyer] = useState(false);

  // Dane nabywcy
  const [buyerName, setBuyerName] = useState("");
  const [buyerNip, setBuyerNip] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [buyerStreet, setBuyerStreet] = useState("");
  const [buyerPostalCity, setBuyerPostalCity] = useState("");

  const [positions, setPositions] = useState<DraftPosition[]>([]);

  const presetsByVat = useMemo(() => {
    const map = new Map<string, NonNullable<typeof presets>>();
    for (const p of presets ?? []) {
      const list = map.get(p.vatRate);
      if (list) list.push(p);
      else map.set(p.vatRate, [p]);
    }
    return map;
  }, [presets]);

  function openCreateModal() {
    const defaultVat = String(order.vatRate ?? 23);
    const matchingPresets = presetsByVat.get(defaultVat) ?? [];
    const firstPreset = matchingPresets[0];

    const resolvedName = client?.name || order.clientName || "";
    setKind("client_order");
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
        name: firstPreset?.name ?? "",
        unit: firstPreset?.unit || "szt.",
        quantity: "1",
        priceNetto: String(order.valueNetto ?? 0),
      },
    ]);
    setModalOpen(true);
  }

  function addPositionRow() {
    const lastVat = positions[positions.length - 1]?.vatRate ?? String(order.vatRate ?? 23);
    const matching = presetsByVat.get(lastVat) ?? [];
    const firstPreset = matching[0];
    setPositions((prev) => [
      ...prev,
      {
        key: `pos-${Date.now()}-${prev.length}`,
        vatRate: lastVat,
        name: firstPreset?.name ?? "",
        unit: firstPreset?.unit || "szt.",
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
        const nextPreset = stillMatches ? undefined : matching[0];

        return {
          ...row,
          vatRate: newVatRate,
          // Jeśli nazwa pochodziła ze słownika innej stawki VAT, podmień na pierwszą z nowej stawki (lub wyczyść)
          name: wasPreset && !stillMatches ? (nextPreset?.name ?? "") : row.name,
          unit: wasPreset && !stillMatches ? (nextPreset?.unit || "szt.") : row.unit,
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

  const totals = useMemo(() => {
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;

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

    setSubmitting(true);
    try {
      const res = await createInFakturownia({
        orderId: order._id,
        kind,
        buyerName: cleanBuyer,
        buyerNip: buyerNip.trim() || undefined,
        buyerEmail: buyerEmail.trim() || undefined,
        buyerStreet: buyerStreet.trim() || undefined,
        buyerPostalCity: buyerPostalCity.trim() || undefined,
        notes: notes.trim() || undefined,
        positions: resolvedPositions,
      });
      toast.success(`Utworzono w Fakturowni: ${res.number}`);
      setModalOpen(false);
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
      setSubmitting(false);
    }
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
      <div
        style={{
          padding: "13px 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          borderBottom: "1px solid var(--overlay-border)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Receipt size={13} style={{ color: "var(--tone-info)" }} />
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.05em",
              color: "var(--text-muted)",
            }}
          >
            Fakturownia
          </span>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            padding: "4px 9px",
            borderRadius: 6,
            border: "1px solid rgba(56, 189, 248, 0.35)",
            background: "rgba(56, 189, 248, 0.12)",
            color: "var(--tone-info)",
            fontSize: 11.5,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <FilePlus2 size={12} />
          Utwórz zamówienie
        </button>
      </div>

      <div style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
        {documents === undefined ? (
          <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
            Ładowanie dokumentów…
          </div>
        ) : documents.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
            Brak utworzonych zamówień w Fakturowni.
          </div>
        ) : (
          documents.map((doc) => (
            <div
              key={doc._id}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                padding: "8px 10px",
                borderRadius: 7,
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {doc.viewUrl ? (
                    <a
                      href={doc.viewUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        fontSize: 12.5,
                        fontWeight: 700,
                        color: "var(--tone-info)",
                        textDecoration: "none",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      {doc.number}
                      <ExternalLink size={11} />
                    </a>
                  ) : (
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: "var(--text-primary)" }}>
                      {doc.number}
                    </span>
                  )}
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      padding: "1px 6px",
                      borderRadius: 999,
                      background: "rgba(59, 130, 246, 0.14)",
                      color: "#60a5fa",
                    }}
                  >
                    VAT {formatVatBadge(doc.vatRate)}
                  </span>
                </div>
                <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
                  {doc.kind === "proforma" ? "Proforma" : "Zamówienie"} ·{" "}
                  {new Date(doc.createdAt).toLocaleDateString("pl-PL")}
                </span>
              </div>

              <div style={{ textAlign: "right", flexShrink: 0 }}>
                <div
                  style={{
                    fontFamily: "var(--mono)",
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: "var(--text-primary)",
                  }}
                >
                  {formatPLN(doc.totalNetto)}
                </div>
                <div
                  style={{
                    fontFamily: "var(--mono)",
                    fontSize: 10.5,
                    color: "var(--text-dim)",
                  }}
                >
                  Brutto: {formatPLN(doc.totalBrutto)}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Modal tworzenia zamówienia w Fakturowni */}
      {modalOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.72)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9998,
            padding: 16,
          }}
          onClick={() => {
            if (!submitting) setModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 660,
              maxHeight: "90vh",
              overflowY: "auto",
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 12,
              padding: 20,
              display: "flex",
              flexDirection: "column",
              gap: 14,
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.7)",
            }}
          >
            {/* Nagłówek */}
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: "var(--text-primary)" }}>
                  Utwórz zamówienie w Fakturowni
                </h2>
                <div style={{ fontSize: 11.5, color: "var(--text-dim)", marginTop: 2 }}>
                  Zlecenie {order.orderNumber}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {/* Segmented control: typ dokumentu */}
                <div
                  style={{
                    display: "inline-flex",
                    padding: 3,
                    borderRadius: 7,
                    background: "var(--bg-elevated)",
                    border: "1px solid var(--border-subtle)",
                    gap: 2,
                  }}
                >
                  {(
                    [
                      { value: "client_order", label: "Zamówienie" },
                      { value: "proforma", label: "Proforma" },
                    ] as const
                  ).map((opt) => {
                    const active = kind === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setKind(opt.value)}
                        style={{
                          padding: "4px 10px",
                          borderRadius: 5,
                          border: "none",
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: "pointer",
                          background: active ? "var(--bg-surface)" : "transparent",
                          color: active ? "var(--text-primary)" : "var(--text-dim)",
                          boxShadow: active ? "0 1px 2px rgba(0,0,0,0.18)" : "none",
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => !submitting && setModalOpen(false)}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "var(--text-muted)",
                    cursor: "pointer",
                    padding: 4,
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Kompaktowa karta Nabywcy */}
            <div
              style={{
                padding: "10px 12px",
                borderRadius: 8,
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-subtle)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <Building2 size={14} style={{ color: "var(--tone-info)", flexShrink: 0 }} />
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
                      {buyerNip ? (
                        <span style={{ fontWeight: 500, color: "var(--text-dim)", marginLeft: 8, fontSize: 11.5 }}>
                          NIP: {buyerNip}
                        </span>
                      ) : null}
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
                    border: "1px solid var(--border-subtle)",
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
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>Nazwa nabywcy *</label>
                    <input
                      type="text"
                      value={buyerName}
                      onChange={(e) => setBuyerName(e.target.value)}
                      className="fluent-input"
                      style={{ padding: "6px 8px", fontSize: 12 }}
                    />
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>NIP</label>
                    <input
                      type="text"
                      value={buyerNip}
                      onChange={(e) => setBuyerNip(e.target.value)}
                      className="fluent-input"
                      style={{ padding: "6px 8px", fontSize: 12 }}
                    />
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>Ulica i nr</label>
                    <input
                      type="text"
                      value={buyerStreet}
                      onChange={(e) => setBuyerStreet(e.target.value)}
                      className="fluent-input"
                      style={{ padding: "6px 8px", fontSize: 12 }}
                    />
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>Kod i miasto</label>
                    <input
                      type="text"
                      value={buyerPostalCity}
                      onChange={(e) => setBuyerPostalCity(e.target.value)}
                      className="fluent-input"
                      style={{ padding: "6px 8px", fontSize: 12 }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Pozycje na dokumencie */}
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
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
                    border: "1px solid var(--border-subtle)",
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
                const exactInDict = allVatPresets.some(
                  (p) => p.name.toLowerCase() === query
                );

                const qty = Number(row.quantity.replace(",", ".")) || 0;
                const price = Number(row.priceNetto.replace(/\s/g, "").replace(",", ".")) || 0;
                const lineBrutto = computeLineBrutto(price, qty, row.vatRate);

                return (
                  <div
                    key={row.key}
                    style={{
                      padding: 12,
                      borderRadius: 9,
                      background: "var(--bg-elevated)",
                      border: "1px solid var(--border-subtle)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 10,
                    }}
                  >
                    {/* Nagłówek wiersza + pille stawki VAT */}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-dim)" }}>
                          #{idx + 1} · VAT:
                        </span>
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                          {VAT_RATE_OPTIONS.map((opt) => {
                            const active = row.vatRate === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => updateRowVatRate(row.key, opt.value)}
                                style={{
                                  padding: "3px 9px",
                                  borderRadius: 999,
                                  fontSize: 11.5,
                                  fontWeight: 700,
                                  cursor: "pointer",
                                  border: active
                                    ? "1px solid rgba(56, 189, 248, 0.7)"
                                    : "1px solid var(--border-subtle)",
                                  background: active
                                    ? "rgba(56, 189, 248, 0.16)"
                                    : "var(--bg-surface)",
                                  color: active ? "var(--tone-info)" : "var(--text-secondary)",
                                }}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {positions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removePositionRow(row.key)}
                          style={{
                            background: "transparent",
                            border: "none",
                            color: "var(--tone-danger)",
                            cursor: "pointer",
                            padding: 2,
                          }}
                          title="Usuń pozycję"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>

                    {/* Nazwa pozycji na fakturze + przefiltrowane podpowiedzi ze słownika */}
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-secondary)" }}>
                          Nazwa pozycji na fakturze *
                        </label>
                        <a
                          href="/admin/konfiguracje?tab=pozycje-faktur"
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontSize: 10.5, color: "var(--tone-info)", textDecoration: "none" }}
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
                          style={{ padding: "7px 10px", fontSize: 12.5, flex: 1 }}
                          placeholder={`Wpisz lub wybierz pozycję dla VAT ${formatVatBadge(row.vatRate)}...`}
                        />
                        {row.name.trim() && !exactInDict && (
                          <button
                            type="button"
                            disabled={savingPresetKey === row.key}
                            onClick={() => void handleSaveToDictionary(row)}
                            title={`Zapisz w słowniku dla VAT ${formatVatBadge(row.vatRate)}`}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              padding: "7px 10px",
                              borderRadius: 6,
                              border: "1px solid rgba(56, 189, 248, 0.35)",
                              background: "rgba(56, 189, 248, 0.1)",
                              color: "var(--tone-info)",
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

                      {/* Przefiltrowane pille propozycji dla wybranej stawki VAT */}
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
                                    ? "1px solid rgba(52, 211, 153, 0.6)"
                                    : "1px solid var(--border-subtle)",
                                  background: selected
                                    ? "rgba(52, 211, 153, 0.14)"
                                    : "var(--bg-surface)",
                                  color: selected ? "#34d399" : "var(--text-secondary)",
                                }}
                              >
                                {selected && <Check size={11} />}
                                <span>{preset.name}</span>
                                {preset.unit && (
                                  <span style={{ opacity: 0.65, fontSize: 10.5 }}>
                                    ({preset.unit})
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div style={{ fontSize: 11, color: "var(--text-dim)" }}>
                          Brak zapisanych pozycji w słowniku dla VAT {formatVatBadge(row.vatRate)} — wpisz nazwę powyżej i opcjonalnie kliknij „Zapisz w słowniku”.
                        </div>
                      )}
                    </div>

                    {/* Ilość, Jednostka, Cena netto, Brutto */}
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "84px 84px 1fr 124px",
                        gap: 10,
                        alignItems: "end",
                      }}
                    >
                      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>
                          Ilość
                        </label>
                        <input
                          type="text"
                          value={row.quantity}
                          onChange={(e) => updateRowField(row.key, "quantity", e.target.value)}
                          className="fluent-input"
                          style={{ padding: "6px 8px", fontSize: 12.5, fontFamily: "var(--mono)" }}
                        />
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>
                          Jedn.
                        </label>
                        <input
                          type="text"
                          value={row.unit}
                          onChange={(e) => updateRowField(row.key, "unit", e.target.value)}
                          className="fluent-input"
                          style={{ padding: "6px 8px", fontSize: 12.5 }}
                        />
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                        <label style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text-dim)" }}>
                          Cena jedn. netto (zł)
                        </label>
                        <input
                          type="text"
                          value={row.priceNetto}
                          onChange={(e) => updateRowField(row.key, "priceNetto", e.target.value)}
                          className="fluent-input"
                          style={{
                            padding: "6px 8px",
                            fontSize: 12.5,
                            fontFamily: "var(--mono)",
                            textAlign: "right",
                          }}
                        />
                      </div>

                      <div style={{ textAlign: "right", paddingBottom: 4 }}>
                        <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>Brutto</div>
                        <div
                          style={{
                            fontFamily: "var(--mono)",
                            fontSize: 13,
                            fontWeight: 700,
                            color: "var(--text-primary)",
                          }}
                        >
                          {formatPLN(lineBrutto)}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Uwagi */}
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="fluent-input"
              style={{ padding: "7px 10px", fontSize: 12 }}
              placeholder={`Uwagi na dokumencie (opcjonalnie, np. Dotyczy zlecenia ${order.orderNumber})`}
            />

            {/* Stopka: podsumowanie po lewej, przyciski zawsze po prawej */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                paddingTop: 12,
                borderTop: "1px solid var(--border-subtle)",
              }}
            >
              <div style={{ fontFamily: "var(--mono)", fontSize: 11.5, color: "var(--text-secondary)", whiteSpace: "nowrap" }}>
                Netto: <strong style={{ color: "var(--text-primary)" }}>{formatPLN(totals.netto)}</strong>
                {" · "}VAT: <strong>{formatPLN(totals.vat)}</strong>
                {" · "}Brutto: <strong style={{ color: "var(--tone-info)" }}>{formatPLN(totals.brutto)}</strong>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setModalOpen(false)}
                  style={{
                    background: "transparent",
                    border: "1px solid var(--border-subtle)",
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
                  disabled={submitting}
                  style={{
                    background: "#d41d3c",
                    border: "none",
                    borderRadius: 6,
                    color: "#ffffff",
                    fontSize: 12,
                    fontWeight: 700,
                    padding: "7px 16px",
                    cursor: submitting ? "not-allowed" : "pointer",
                    opacity: submitting ? 0.7 : 1,
                    whiteSpace: "nowrap",
                  }}
                >
                  {submitting ? "Wysyłanie..." : "Utwórz w Fakturowni"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
