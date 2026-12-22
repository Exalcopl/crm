"use client";

import React, { useMemo, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { ExternalLink, FilePlus2, Plus, Receipt, Trash2, X } from "lucide-react";
import { toast } from "sonner";

const VAT_RATE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "23", label: "23%" },
  { value: "8", label: "8%" },
  { value: "5", label: "5%" },
  { value: "0", label: "0%" },
  { value: "zw", label: "zw (zwolniony)" },
  { value: "np", label: "np (nie podlega)" },
  { value: "oo", label: "oo (odwrotne obciążenie)" },
];

interface DraftPosition {
  key: string;
  vatRate: string;
  presetId: string; // "" = brak / własna, "__custom__" = własna nazwa, lub _id presetu
  customName: string;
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

  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [kind, setKind] = useState<"client_order" | "proforma">("client_order");
  const [notes, setNotes] = useState("");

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

    setKind("client_order");
    setNotes("");
    setBuyerName(client?.name || order.clientName || "");
    setBuyerNip(client?.nip || "");
    setBuyerEmail(client?.email || order.clientEmail || "");
    setBuyerStreet(client?.street || "");
    setBuyerPostalCity(client?.postalCity || "");

    setPositions([
      {
        key: `pos-${Date.now()}`,
        vatRate: defaultVat,
        presetId: firstPreset ? firstPreset._id : "",
        customName: "",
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
        presetId: firstPreset ? firstPreset._id : "",
        customName: "",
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
    const firstPreset = matching[0];
    setPositions((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        // Przefiltrowanie nazwy pozycji na fakturze pod nowo wybraną stawkę VAT
        const keepCustom = row.presetId === "__custom__";
        return {
          ...row,
          vatRate: newVatRate,
          presetId: keepCustom ? "__custom__" : firstPreset ? firstPreset._id : "",
          unit: keepCustom ? row.unit : firstPreset?.unit || row.unit || "szt.",
        };
      })
    );
  }

  function updateRowPreset(key: string, presetId: string) {
    const found = (presets ?? []).find((p) => p._id === presetId);
    setPositions((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        return {
          ...row,
          presetId,
          unit: found?.unit || row.unit || "szt.",
        };
      })
    );
  }

  function updateRowField(
    key: string,
    field: "customName" | "unit" | "quantity" | "priceNetto",
    value: string
  ) {
    setPositions((prev) =>
      prev.map((row) => (row.key === key ? { ...row, [field]: value } : row))
    );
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
      let resolvedName = "";
      if (row.presetId === "__custom__" || !row.presetId) {
        resolvedName = row.customName.trim();
      } else {
        const found = (presets ?? []).find((p) => p._id === row.presetId);
        resolvedName = found?.name ?? "";
      }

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
      toast.error(
        err instanceof Error
          ? err.message
          : "Nie udało się utworzyć zamówienia w Fakturowni."
      );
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
              maxWidth: 680,
              maxHeight: "90vh",
              overflowY: "auto",
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 10,
              padding: 20,
              display: "flex",
              flexDirection: "column",
              gap: 14,
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.7)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>
                  Utwórz zamówienie w Fakturowni
                </h2>
                <div style={{ fontSize: 11.5, color: "var(--text-dim)", marginTop: 2 }}>
                  Zlecenie {order.orderNumber}
                </div>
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

            {/* Typ dokumentu */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-secondary)" }}>
                  Typ dokumentu w Fakturowni
                </label>
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as "client_order" | "proforma")}
                  className="fluent-input"
                  style={{ padding: "7px 10px", fontSize: 12.5 }}
                >
                  <option value="client_order">Zamówienie od klienta</option>
                  <option value="proforma">Faktura proforma</option>
                </select>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <label style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-secondary)" }}>
                  Nabywca (z karty klienta) *
                </label>
                <input
                  type="text"
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  className="fluent-input"
                  style={{ padding: "7px 10px", fontSize: 12.5 }}
                  placeholder="Nazwa firmy lub imię i nazwisko"
                />
              </div>
            </div>

            {/* Dodatkowe dane nabywcy */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
                  NIP
                </label>
                <input
                  type="text"
                  value={buyerNip}
                  onChange={(e) => setBuyerNip(e.target.value)}
                  className="fluent-input"
                  style={{ padding: "6px 9px", fontSize: 12 }}
                  placeholder="opcjonalnie"
                />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
                  Ulica i nr
                </label>
                <input
                  type="text"
                  value={buyerStreet}
                  onChange={(e) => setBuyerStreet(e.target.value)}
                  className="fluent-input"
                  style={{ padding: "6px 9px", fontSize: 12 }}
                  placeholder="opcjonalnie"
                />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
                  Kod i miasto
                </label>
                <input
                  type="text"
                  value={buyerPostalCity}
                  onChange={(e) => setBuyerPostalCity(e.target.value)}
                  className="fluent-input"
                  style={{ padding: "6px 9px", fontSize: 12 }}
                  placeholder="np. 00-001 Warszawa"
                />
              </div>
            </div>

            {/* Pozycje zamówienia */}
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
                const filteredPresets = presetsByVat.get(row.vatRate) ?? [];
                const qty = Number(row.quantity.replace(",", ".")) || 0;
                const price = Number(row.priceNetto.replace(/\s/g, "").replace(",", ".")) || 0;
                const lineBrutto = computeLineBrutto(price, qty, row.vatRate);

                return (
                  <div
                    key={row.key}
                    style={{
                      padding: 12,
                      borderRadius: 8,
                      background: "var(--bg-elevated)",
                      border: "1px solid var(--border-subtle)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 10,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: "var(--text-dim)" }}>
                        Pozycja #{idx + 1}
                      </span>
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

                    <div style={{ display: "grid", gridTemplateColumns: "150px 1fr", gap: 10 }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-secondary)" }}>
                          Stawka VAT *
                        </label>
                        <select
                          value={row.vatRate}
                          onChange={(e) => updateRowVatRate(row.key, e.target.value)}
                          className="fluent-input"
                          style={{ padding: "7px 8px", fontSize: 12.5 }}
                        >
                          {VAT_RATE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-secondary)" }}>
                            Nazwa pozycji na fakturze * (filtr VAT {formatVatBadge(row.vatRate)})
                          </label>
                          <a
                            href="/admin/konfiguracje?tab=pozycje-faktur"
                            target="_blank"
                            rel="noreferrer"
                            style={{ fontSize: 10.5, color: "var(--tone-info)", textDecoration: "none" }}
                          >
                            Słownik pozycji ↗
                          </a>
                        </div>

                        <select
                          value={row.presetId}
                          onChange={(e) => updateRowPreset(row.key, e.target.value)}
                          className="fluent-input"
                          style={{ padding: "7px 8px", fontSize: 12.5 }}
                        >
                          {filteredPresets.length === 0 ? (
                            <option value="">
                              Brak pozycji w słowniku dla VAT {formatVatBadge(row.vatRate)}
                            </option>
                          ) : (
                            <>
                              <option value="">— Wybierz z listy —</option>
                              {filteredPresets.map((p) => (
                                <option key={p._id} value={p._id}>
                                  {p.name} {p.unit ? `(${p.unit})` : ""}
                                </option>
                              ))}
                            </>
                          )}
                          <option value="__custom__">Inna (wpisz własną nazwę)…</option>
                        </select>

                        {(row.presetId === "__custom__" || (!row.presetId && filteredPresets.length === 0)) && (
                          <input
                            type="text"
                            value={row.customName}
                            onChange={(e) => updateRowField(row.key, "customName", e.target.value)}
                            className="fluent-input"
                            style={{ padding: "6px 9px", fontSize: 12.5, marginTop: 4 }}
                            placeholder="Wpisz nazwę pozycji na fakturze..."
                          />
                        )}
                      </div>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "90px 90px 1fr 130px", gap: 10, alignItems: "end" }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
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

                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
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

                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-dim)" }}>
                          Cena jedn. netto (zł)
                        </label>
                        <input
                          type="text"
                          value={row.priceNetto}
                          onChange={(e) => updateRowField(row.key, "priceNetto", e.target.value)}
                          className="fluent-input"
                          style={{ padding: "6px 8px", fontSize: 12.5, fontFamily: "var(--mono)", textAlign: "right" }}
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

            {/* Uwagi */}
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-secondary)" }}>
                Uwagi na dokumencie (opcjonalnie)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="fluent-input"
                style={{ padding: "7px 10px", fontSize: 12.5 }}
                placeholder={`np. Dotyczy zlecenia ${order.orderNumber}`}
              />
            </div>

            {/* Podsumowanie + przyciski */}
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
              <div style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--text-secondary)" }}>
                Netto: <strong style={{ color: "var(--text-primary)" }}>{formatPLN(totals.netto)}</strong> ·
                VAT: <strong>{formatPLN(totals.vat)}</strong> ·
                Brutto: <strong style={{ color: "var(--tone-info)" }}>{formatPLN(totals.brutto)}</strong>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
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
                  }}
                >
                  {submitting ? "Wysyłanie do Fakturowni..." : "Utwórz w Fakturowni"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
