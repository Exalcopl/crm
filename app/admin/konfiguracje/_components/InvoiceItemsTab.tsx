"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { Edit3, FileText, Plus, Search, Trash2, X } from "lucide-react";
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

const UNIT_PRESETS = ["szt.", "m²", "mb", "kpl.", "usł.", "godz."];

function formatVatLabel(vatRate: string): string {
  const found = VAT_RATE_OPTIONS.find((o) => o.value === vatRate);
  if (found) return found.label;
  return /^\d+$/.test(vatRate) ? `${vatRate}%` : vatRate;
}

export function InvoiceItemsTab({
  createTrigger,
  onCreateTriggerConsumed,
}: {
  createTrigger?: boolean;
  onCreateTriggerConsumed?: () => void;
}) {
  const items = useQuery(api.invoiceItemPresets.list, {});
  const createItem = useMutation(api.invoiceItemPresets.create);
  const updateItem = useMutation(api.invoiceItemPresets.update);
  const removeItem = useMutation(api.invoiceItemPresets.remove);

  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<Id<"invoiceItemPresets"> | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftVatRate, setDraftVatRate] = useState("23");
  const [draftUnit, setDraftUnit] = useState("szt.");
  const [draftIsActive, setDraftIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const [pendingDelete, setPendingDelete] = useState<{
    id: Id<"invoiceItemPresets">;
    name: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (createTrigger) {
      openNewModal();
      onCreateTriggerConsumed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createTrigger]);

  function openNewModal() {
    setEditingId(null);
    setDraftName("");
    setDraftVatRate("23");
    setDraftUnit("szt.");
    setDraftIsActive(true);
    setModalOpen(true);
  }

  function openEditModal(item: NonNullable<typeof items>[number]) {
    setEditingId(item._id);
    setDraftName(item.name);
    setDraftVatRate(item.vatRate);
    setDraftUnit(item.unit ?? "");
    setDraftIsActive(item.isActive);
    setModalOpen(true);
  }

  function closeModal() {
    if (saving) return;
    setModalOpen(false);
    setEditingId(null);
  }

  const filtered = useMemo(() => {
    const list = items ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.vatRate.toLowerCase().includes(q) ||
        (item.unit ?? "").toLowerCase().includes(q)
    );
  }, [items, search]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = draftName.trim();
    if (!cleanName) {
      toast.error("Podaj nazwę pozycji na fakturze.");
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        await updateItem({
          id: editingId,
          name: cleanName,
          vatRate: draftVatRate,
          unit: draftUnit.trim() || null,
          isActive: draftIsActive,
        });
        toast.success(`Zaktualizowano pozycję „${cleanName}”`);
      } else {
        await createItem({
          name: cleanName,
          vatRate: draftVatRate,
          unit: draftUnit.trim() || undefined,
          isActive: draftIsActive,
        });
        toast.success(`Dodano pozycję „${cleanName}”`);
      }
      setModalOpen(false);
      setEditingId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu pozycji");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(item: NonNullable<typeof items>[number]) {
    try {
      await updateItem({
        id: item._id,
        isActive: !item.isActive,
      });
      toast.success(
        !item.isActive
          ? `Aktywowano pozycję „${item.name}”`
          : `Dezaktywowano pozycję „${item.name}”`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się zmienić statusu");
    }
  }

  async function confirmDelete() {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await removeItem({ id: pendingDelete.id });
      toast.success(`Usunięto pozycję „${pendingDelete.name}”`);
      setPendingDelete(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się usunąć pozycji");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Pasek wyszukiwania i przycisk dodawania */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          background: "var(--bg-surface)",
          padding: "8px 12px",
          borderRadius: 8,
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flex: "1 1 260px",
            maxWidth: 380,
            background: "var(--bg-base)",
            border: "1px solid var(--border-subtle)",
            borderRadius: 6,
            padding: "5px 10px",
          }}
        >
          <Search size={14} style={{ color: "var(--text-muted)" }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Szukaj po nazwie pozycji lub stawce VAT..."
            style={{
              width: "100%",
              background: "transparent",
              border: "none",
              outline: "none",
              color: "var(--text-primary)",
              fontSize: 12.5,
            }}
          />
        </div>

        <button
          type="button"
          onClick={openNewModal}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "6px 12px",
            borderRadius: 6,
            border: "none",
            background: "#d41d3c",
            color: "#ffffff",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <Plus size={14} /> Nowa pozycja faktury
        </button>
      </div>

      {/* Lista pozycji */}
      {items === undefined ? (
        <div style={{ padding: 32, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
          Ładowanie pozycji faktur…
        </div>
      ) : filtered.length === 0 ? (
        <div
          style={{
            padding: "40px 20px",
            textAlign: "center",
            background: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
            borderRadius: 10,
            color: "var(--text-muted)",
            fontSize: 13,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 10,
          }}
        >
          <FileText size={24} style={{ opacity: 0.45 }} />
          <div>
            {items.length === 0
              ? "Brak zdefiniowanych pozycji na fakturze. Dodaj pierwszą nazwę pozycji i przypisz jej stawkę VAT."
              : "Brak pozycji pasujących do wyszukiwania."}
          </div>
        </div>
      ) : (
        <div
          style={{
            background: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
            borderRadius: 10,
            overflow: "hidden",
          }}
        >
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr
                style={{
                  background: "var(--bg-elevated)",
                  borderBottom: "1px solid var(--border-subtle)",
                  textAlign: "left",
                  fontSize: 11.5,
                  color: "var(--text-muted)",
                  textTransform: "uppercase",
                  letterSpacing: "0.03em",
                }}
              >
                <th style={{ padding: "10px 14px", fontWeight: 700 }}>Nazwa pozycji na fakturze</th>
                <th style={{ padding: "10px 14px", fontWeight: 700, width: 160 }}>Stawka VAT</th>
                <th style={{ padding: "10px 14px", fontWeight: 700, width: 110 }}>Jednostka</th>
                <th style={{ padding: "10px 14px", fontWeight: 700, width: 120 }}>Status</th>
                <th style={{ padding: "10px 14px", fontWeight: 700, width: 140, textAlign: "right" }}>Akcje</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr
                  key={item._id}
                  style={{
                    borderBottom: "1px solid var(--border-subtle)",
                    opacity: item.isActive ? 1 : 0.6,
                  }}
                >
                  <td style={{ padding: "10px 14px", fontWeight: 600, color: "var(--text-primary)" }}>
                    {item.name}
                  </td>
                  <td style={{ padding: "10px 14px" }}>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        padding: "2px 8px",
                        borderRadius: 999,
                        fontSize: 11.5,
                        fontWeight: 700,
                        background: "rgba(59, 130, 246, 0.14)",
                        color: "#60a5fa",
                        border: "1px solid rgba(59, 130, 246, 0.3)",
                      }}
                    >
                      {formatVatLabel(item.vatRate)}
                    </span>
                  </td>
                  <td style={{ padding: "10px 14px", color: "var(--text-secondary)" }}>
                    {item.unit || "—"}
                  </td>
                  <td style={{ padding: "10px 14px" }}>
                    <button
                      type="button"
                      onClick={() => void toggleActive(item)}
                      title="Kliknij, aby zmienić status"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        padding: "2px 8px",
                        borderRadius: 999,
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: "pointer",
                        border: item.isActive
                          ? "1px solid rgba(52, 211, 153, 0.35)"
                          : "1px solid var(--border-subtle)",
                        background: item.isActive
                          ? "rgba(52, 211, 153, 0.14)"
                          : "var(--bg-elevated)",
                        color: item.isActive ? "#34d399" : "var(--text-muted)",
                      }}
                    >
                      {item.isActive ? "Aktywna" : "Nieaktywna"}
                    </button>
                  </td>
                  <td style={{ padding: "10px 14px", textAlign: "right" }}>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          padding: "4px 8px",
                          borderRadius: 5,
                          border: "1px solid var(--border-subtle)",
                          background: "var(--bg-elevated)",
                          color: "var(--text-primary)",
                          fontSize: 11.5,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        <Edit3 size={12} /> Edytuj
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete({ id: item._id, name: item.name })}
                        title="Usuń pozycję"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: "5px 7px",
                          borderRadius: 5,
                          border: "1px solid rgba(248, 81, 73, 0.35)",
                          background: "rgba(248, 81, 73, 0.1)",
                          color: "var(--tone-danger)",
                          cursor: "pointer",
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal dodawania / edycji pozycji */}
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
          onClick={closeModal}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 460,
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 10,
              padding: 20,
              display: "flex",
              flexDirection: "column",
              gap: 14,
              boxShadow: "0 18px 44px rgba(0, 0, 0, 0.65)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>
                {editingId ? "Edytuj pozycję faktury" : "Nowa pozycja na fakturze"}
              </h2>
              <button
                type="button"
                onClick={closeModal}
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

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
                Nazwa pozycji na fakturze *
              </label>
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="np. Usługa montażu stolarki aluminiowej"
                autoFocus
                style={{
                  width: "100%",
                  background: "var(--bg-base)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 6,
                  padding: "8px 10px",
                  color: "var(--text-primary)",
                  fontSize: 13,
                  outline: "none",
                }}
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
                  Stawka VAT *
                </label>
                <select
                  value={draftVatRate}
                  onChange={(e) => setDraftVatRate(e.target.value)}
                  style={{
                    width: "100%",
                    background: "var(--bg-base)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 6,
                    padding: "8px 10px",
                    color: "var(--text-primary)",
                    fontSize: 13,
                    outline: "none",
                  }}
                >
                  {VAT_RATE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
                  Jednostka (opcjonalnie)
                </label>
                <input
                  type="text"
                  list="invoice-unit-presets"
                  value={draftUnit}
                  onChange={(e) => setDraftUnit(e.target.value)}
                  placeholder="np. szt., usł., m²"
                  style={{
                    width: "100%",
                    background: "var(--bg-base)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 6,
                    padding: "8px 10px",
                    color: "var(--text-primary)",
                    fontSize: 13,
                    outline: "none",
                  }}
                />
                <datalist id="invoice-unit-presets">
                  {UNIT_PRESETS.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </div>
            </div>

            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12.5,
                color: "var(--text-secondary)",
                cursor: "pointer",
                marginTop: 2,
              }}
            >
              <input
                type="checkbox"
                checked={draftIsActive}
                onChange={(e) => setDraftIsActive(e.target.checked)}
              />
              Pozycja aktywna (widoczna przy wystawianiu faktur)
            </label>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
              <button
                type="button"
                onClick={closeModal}
                disabled={saving}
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
                disabled={saving}
                style={{
                  background: "#d41d3c",
                  border: "none",
                  borderRadius: 6,
                  color: "#ffffff",
                  fontSize: 12,
                  fontWeight: 700,
                  padding: "7px 16px",
                  cursor: saving ? "not-allowed" : "pointer",
                  opacity: saving ? 0.7 : 1,
                }}
              >
                {saving ? "Zapisywanie..." : editingId ? "Zapisz zmiany" : "Dodaj pozycję"}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title="Usunąć pozycję faktury?"
        description={
          pendingDelete
            ? `Czy na pewno chcesz usunąć pozycję „${pendingDelete.name}”?`
            : ""
        }
        confirmLabel="Tak, usuń"
        variant="danger"
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (!deleting) setPendingDelete(null);
        }}
      />
    </div>
  );
}
