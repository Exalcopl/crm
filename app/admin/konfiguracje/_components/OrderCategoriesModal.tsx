"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  Link2,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { ConfirmModal } from "@/components/ui/confirm-modal";

const CATEGORY_COLORS = [
  "#38bdf8", // sky
  "#a78bfa", // violet
  "#34d399", // emerald
  "#f59e0b", // amber
  "#f472b6", // pink
  "#fb7185", // rose
  "#60a5fa", // blue
  "#2dd4bf", // teal
];

export function OrderCategoriesModal({ onClose }: { onClose: () => void }) {
  const categories = useQuery(api.orderCategories.list, {}) ?? [];
  const suppliers = useQuery(api.suppliers.list, {}) ?? [];
  const createMut = useMutation(api.orderCategories.create);
  const updateMut = useMutation(api.orderCategories.update);
  const removeMut = useMutation(api.orderCategories.remove);
  const setSuppliersMut = useMutation(api.orderCategories.setSuppliers);

  // Create form
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(CATEGORY_COLORS[0]!);
  const [creating, setCreating] = useState(false);

  // Rename / recolor inline
  const [editingId, setEditingId] = useState<Id<"orderCategories"> | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState(CATEGORY_COLORS[0]!);
  const [savingEdit, setSavingEdit] = useState(false);

  // Expanded supplier linking panel for a category
  const [linkingCatId, setLinkingCatId] = useState<Id<"orderCategories"> | null>(null);
  const [draftSupplierIds, setDraftSupplierIds] = useState<Id<"suppliers">[]>([]);
  const [supplierSearch, setSupplierSearch] = useState("");
  const [savingLinks, setSavingLinks] = useState(false);

  // Delete confirm
  const [deletingCategory, setDeletingCategory] = useState<{
    id: Id<"orderCategories">;
    name: string;
    supplierCount: number;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const supplierNameMap = useMemo(() => {
    const map = new Map<Id<"suppliers">, string>();
    for (const s of suppliers) {
      map.set(s._id, s.name);
    }
    return map;
  }, [suppliers]);

  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    const list = q
      ? suppliers.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            (s.city ?? "").toLowerCase().includes(q) ||
            s.nip.includes(q)
        )
      : suppliers;
    // Zaznaczeni dostawcy na górze dla wygody
    const selectedSet = new Set(draftSupplierIds);
    return [...list].sort((a, b) => {
      const aSel = selectedSet.has(a._id) ? 0 : 1;
      const bSel = selectedSet.has(b._id) ? 0 : 1;
      if (aSel !== bSel) return aSel - bSel;
      return a.name.localeCompare(b.name, "pl");
    });
  }, [suppliers, supplierSearch, draftSupplierIds]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !deletingCategory) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, deletingCategory]);

  function openLinkingPanel(
    catId: Id<"orderCategories">,
    currentSupplierIds: Id<"suppliers">[]
  ) {
    if (linkingCatId === catId) {
      setLinkingCatId(null);
      return;
    }
    setEditingId(null);
    setLinkingCatId(catId);
    setDraftSupplierIds(currentSupplierIds);
    setSupplierSearch("");
  }

  function toggleDraftSupplier(supplierId: Id<"suppliers">) {
    setDraftSupplierIds((prev) =>
      prev.includes(supplierId)
        ? prev.filter((id) => id !== supplierId)
        : [...prev, supplierId]
    );
  }

  async function handleSaveLinks() {
    if (!linkingCatId || savingLinks) return;
    setSavingLinks(true);
    try {
      await setSuppliersMut({
        categoryId: linkingCatId,
        supplierIds: draftSupplierIds,
      });
      toast.success("Zapisano powiązania dostawców z kategorią");
      setLinkingCatId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu powiązań");
    } finally {
      setSavingLinks(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    try {
      const createdId = await createMut({ name: newName.trim(), color: newColor });
      toast.success(`Dodano kategorię „${newName.trim()}” — wybierz powiązanych dostawców`);
      setNewName("");
      const nextIdx = (CATEGORY_COLORS.indexOf(newColor) + 1) % CATEGORY_COLORS.length;
      setNewColor(CATEGORY_COLORS[nextIdx]!);
      // Od razu rozwiń przypisywanie dostawców dla nowej kategorii
      setLinkingCatId(createdId);
      setDraftSupplierIds([]);
      setSupplierSearch("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd tworzenia kategorii");
    } finally {
      setCreating(false);
    }
  }

  function startEdit(cat: { _id: Id<"orderCategories">; name: string; color?: string }) {
    setLinkingCatId(null);
    setEditingId(cat._id);
    setEditName(cat.name);
    setEditColor(cat.color ?? CATEGORY_COLORS[0]!);
  }

  async function saveEdit() {
    if (!editingId || !editName.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      await updateMut({ id: editingId, name: editName.trim(), color: editColor });
      toast.success("Zaktualizowano kategorię");
      setEditingId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu kategorii");
    } finally {
      setSavingEdit(false);
    }
  }

  async function confirmDelete() {
    if (!deletingCategory || deleting) return;
    setDeleting(true);
    try {
      await removeMut({ id: deletingCategory.id });
      toast.success(`Usunięto kategorię „${deletingCategory.name}”`);
      if (linkingCatId === deletingCategory.id) setLinkingCatId(null);
      setDeletingCategory(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd usuwania kategorii");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 90,
        background: "rgba(0, 0, 0, 0.7)",
        backdropFilter: "blur(3px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          background: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
          borderRadius: 12,
          width: "100%",
          maxWidth: 640,
          maxHeight: "88vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.65)",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "14px 18px",
            borderBottom: "1px solid var(--border-default)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: 7,
                background: "rgba(56, 189, 248, 0.12)",
                border: "1px solid rgba(56, 189, 248, 0.25)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "var(--tone-info)",
              }}
            >
              <Tag size={14} />
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)" }}>
                Kategorie zamówień
              </div>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                Utwórz kategorię i od razu powiąż z nią wybranych dostawców
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij"
            style={{
              background: "transparent",
              border: "none",
              color: "var(--text-muted)",
              cursor: "pointer",
              padding: 4,
              borderRadius: 6,
              display: "flex",
              alignItems: "center",
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Create new category form */}
        <form
          onSubmit={(e) => void handleCreate(e)}
          style={{
            padding: "14px 18px",
            borderBottom: "1px solid var(--border-default)",
            background: "var(--bg-base)",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", gap: 8 }}>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nowa kategoria (np. Szkło, Profile aluminiowe, Okucia, Transport)"
              style={{
                flex: 1,
                background: "var(--bg-surface)",
                border: "1px solid var(--border-subtle)",
                borderRadius: 6,
                padding: "7px 10px",
                fontSize: 12,
                color: "var(--text-primary)",
                outline: "none",
              }}
              autoFocus
            />
            <button
              type="submit"
              disabled={!newName.trim() || creating}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                background: "#238636",
                border: "none",
                borderRadius: 6,
                padding: "7px 14px",
                color: "#fff",
                fontSize: 12,
                fontWeight: 700,
                cursor: !newName.trim() || creating ? "not-allowed" : "pointer",
                opacity: !newName.trim() || creating ? 0.55 : 1,
                whiteSpace: "nowrap",
              }}
            >
              <Plus size={13} />
              {creating ? "Dodaję..." : "Utwórz kategorię"}
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Kolor:</span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {CATEGORY_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setNewColor(color)}
                  aria-label={`Wybierz kolor ${color}`}
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: "50%",
                    background: color,
                    border: newColor === color ? "2px solid var(--text-primary)" : "2px solid transparent",
                    cursor: "pointer",
                    padding: 0,
                  }}
                />
              ))}
            </div>
          </div>
        </form>

        {/* Category list */}
        <div style={{ padding: "12px 18px", overflowY: "auto", flex: 1 }}>
          {categories.length === 0 ? (
            <div
              style={{
                textAlign: "center",
                padding: "32px 12px",
                fontSize: 12,
                color: "var(--text-dim)",
              }}
            >
              Brak zdefiniowanych kategorii zamówień. Utwórz pierwszą powyżej, a potem przypnij do niej dostawców.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {categories.map((cat) => {
                const isEditing = editingId === cat._id;
                const isLinking = linkingCatId === cat._id;
                const badgeColor = cat.color ?? CATEGORY_COLORS[0]!;
                const linkedNames = cat.supplierIds
                  .map((id) => supplierNameMap.get(id))
                  .filter((n): n is string => Boolean(n));

                return (
                  <div
                    key={cat._id}
                    style={{
                      borderRadius: 8,
                      background: "var(--bg-base)",
                      border: `1px solid ${isLinking ? badgeColor : "var(--border-default)"}`,
                      overflow: "hidden",
                      transition: "border-color 0.15s ease",
                    }}
                  >
                    {/* Category row */}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        padding: "9px 12px",
                      }}
                    >
                      {isEditing ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1 }}>
                          <div style={{ display: "flex", gap: 6 }}>
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void saveEdit();
                                } else if (e.key === "Escape") {
                                  setEditingId(null);
                                }
                              }}
                              style={{
                                flex: 1,
                                background: "var(--bg-surface)",
                                border: "1px solid #38bdf8",
                                borderRadius: 5,
                                padding: "4px 8px",
                                fontSize: 12,
                                color: "var(--text-primary)",
                                outline: "none",
                              }}
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => void saveEdit()}
                              disabled={savingEdit || !editName.trim()}
                              title="Zapisz"
                              style={{
                                background: "#238636",
                                border: "none",
                                borderRadius: 5,
                                padding: "4px 8px",
                                color: "#fff",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                              }}
                            >
                              <Check size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              title="Anuluj"
                              style={{
                                background: "var(--bg-elevated)",
                                border: "none",
                                borderRadius: 5,
                                padding: "4px 8px",
                                color: "var(--text-muted)",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                              }}
                            >
                              <X size={13} />
                            </button>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            {CATEGORY_COLORS.map((color) => (
                              <button
                                key={color}
                                type="button"
                                onClick={() => setEditColor(color)}
                                style={{
                                  width: 15,
                                  height: 15,
                                  borderRadius: "50%",
                                  background: color,
                                  border:
                                    editColor === color
                                      ? "2px solid var(--text-primary)"
                                      : "2px solid transparent",
                                  cursor: "pointer",
                                  padding: 0,
                                }}
                              />
                            ))}
                          </div>
                        </div>
                      ) : (
                        <>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <span
                                style={{
                                  width: 10,
                                  height: 10,
                                  borderRadius: "50%",
                                  background: badgeColor,
                                  flexShrink: 0,
                                }}
                              />
                              <span
                                style={{
                                  fontSize: 13,
                                  fontWeight: 600,
                                  color: "var(--text-primary)",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {cat.name}
                              </span>
                              <span
                                style={{
                                  fontSize: 10.5,
                                  color: "var(--text-muted)",
                                  background: "var(--overlay-subtle)",
                                  borderRadius: 999,
                                  padding: "1px 7px",
                                  flexShrink: 0,
                                }}
                              >
                                {cat.supplierCount}{" "}
                                {cat.supplierCount === 1 ? "dostawca" : "dostawców"}
                              </span>
                            </div>
                            {!isLinking && linkedNames.length > 0 && (
                              <div
                                style={{
                                  marginTop: 4,
                                  paddingLeft: 18,
                                  fontSize: 11,
                                  color: "var(--text-dim)",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                                title={linkedNames.join(", ")}
                              >
                                {linkedNames.join(", ")}
                              </div>
                            )}
                          </div>

                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 4,
                              flexShrink: 0,
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => openLinkingPanel(cat._id, cat.supplierIds)}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 5,
                                padding: "4px 9px",
                                borderRadius: 5,
                                border: `1px solid ${isLinking ? badgeColor : "var(--border-subtle)"}`,
                                background: isLinking ? `${badgeColor}20` : "var(--bg-surface)",
                                color: isLinking ? "var(--text-primary)" : "var(--text-secondary)",
                                fontSize: 11,
                                fontWeight: 600,
                                cursor: "pointer",
                              }}
                            >
                              <Link2 size={12} />
                              Powiąż dostawców
                              {isLinking ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                            </button>
                            <button
                              type="button"
                              title="Edytuj nazwę i kolor"
                              onClick={() => startEdit(cat)}
                              style={{
                                background: "transparent",
                                border: "none",
                                color: "var(--text-muted)",
                                cursor: "pointer",
                                padding: 5,
                                borderRadius: 5,
                                display: "inline-flex",
                                alignItems: "center",
                              }}
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              type="button"
                              title="Usuń kategorię"
                              onClick={() =>
                                setDeletingCategory({
                                  id: cat._id,
                                  name: cat.name,
                                  supplierCount: cat.supplierCount,
                                })
                              }
                              style={{
                                background: "transparent",
                                border: "none",
                                color: "var(--tone-danger)",
                                cursor: "pointer",
                                padding: 5,
                                borderRadius: 5,
                                display: "inline-flex",
                                alignItems: "center",
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Expanded supplier assignment panel */}
                    {isLinking && (
                      <div
                        style={{
                          borderTop: "1px solid var(--border-default)",
                          background: "var(--bg-surface)",
                          padding: "10px 12px",
                          display: "flex",
                          flexDirection: "column",
                          gap: 8,
                        }}
                      >
                        <div style={{ position: "relative" }}>
                          <Search
                            size={12}
                            style={{
                              position: "absolute",
                              left: 9,
                              top: "50%",
                              transform: "translateY(-50%)",
                              color: "var(--text-dim)",
                              pointerEvents: "none",
                            }}
                          />
                          <input
                            type="text"
                            value={supplierSearch}
                            onChange={(e) => setSupplierSearch(e.target.value)}
                            placeholder="Szukaj dostawcy po nazwie, mieście lub NIP…"
                            style={{
                              width: "100%",
                              background: "var(--bg-base)",
                              border: "1px solid var(--border-subtle)",
                              borderRadius: 6,
                              padding: "6px 10px 6px 28px",
                              fontSize: 11.5,
                              color: "var(--text-primary)",
                              outline: "none",
                              boxSizing: "border-box",
                            }}
                          />
                        </div>

                        <div
                          style={{
                            maxHeight: 210,
                            overflowY: "auto",
                            display: "flex",
                            flexDirection: "column",
                            gap: 4,
                            paddingRight: 2,
                          }}
                        >
                          {filteredSuppliers.length === 0 ? (
                            <div
                              style={{
                                padding: "14px 8px",
                                textAlign: "center",
                                fontSize: 11.5,
                                color: "var(--text-dim)",
                              }}
                            >
                              {supplierSearch.trim()
                                ? "Brak pasujących dostawców."
                                : "Brak dostawców w bazie."}
                            </div>
                          ) : (
                            filteredSuppliers.map((s) => {
                              const checked = draftSupplierIds.includes(s._id);
                              const meta = [s.city, s.nip ? `NIP ${s.nip}` : null]
                                .filter(Boolean)
                                .join(" · ");

                              return (
                                <button
                                  key={s._id}
                                  type="button"
                                  onClick={() => toggleDraftSupplier(s._id)}
                                  style={{
                                    width: "100%",
                                    textAlign: "left",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: 10,
                                    padding: "6px 9px",
                                    borderRadius: 6,
                                    border: `1px solid ${
                                      checked ? `${badgeColor}55` : "rgba(255,255,255,0.05)"
                                    }`,
                                    background: checked
                                      ? `${badgeColor}14`
                                      : "rgba(255,255,255,0.015)",
                                    cursor: "pointer",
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
                                        width: 16,
                                        height: 16,
                                        borderRadius: 4,
                                        border: `1px solid ${checked ? badgeColor : "var(--border-hover)"}`,
                                        background: checked ? badgeColor : "transparent",
                                        color: "var(--bg-base)",
                                        display: "inline-flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        flexShrink: 0,
                                      }}
                                    >
                                      {checked && <Check size={11} strokeWidth={3} />}
                                    </span>
                                    <div style={{ minWidth: 0, flex: 1 }}>
                                      <div
                                        style={{
                                          fontSize: 12,
                                          fontWeight: checked ? 600 : 500,
                                          color: checked ? "var(--text-primary)" : "var(--text-secondary)",
                                          overflow: "hidden",
                                          textOverflow: "ellipsis",
                                          whiteSpace: "nowrap",
                                        }}
                                      >
                                        {s.name}
                                        {!s.isActive && (
                                          <span
                                            style={{
                                              marginLeft: 6,
                                              fontSize: 10,
                                              color: "var(--text-dim)",
                                              fontWeight: 400,
                                            }}
                                          >
                                            (nieaktywny)
                                          </span>
                                        )}
                                      </div>
                                      {meta && (
                                        <div
                                          style={{
                                            fontSize: 10.5,
                                            color: "var(--text-dim)",
                                            overflow: "hidden",
                                            textOverflow: "ellipsis",
                                            whiteSpace: "nowrap",
                                          }}
                                        >
                                          {meta}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>

                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            paddingTop: 6,
                            borderTop: "1px solid var(--border-default)",
                          }}
                        >
                          <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                            Zaznaczono:{" "}
                            <strong style={{ color: "var(--text-primary)" }}>
                              {draftSupplierIds.length}
                            </strong>
                          </span>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button
                              type="button"
                              onClick={() => setLinkingCatId(null)}
                              disabled={savingLinks}
                              style={{
                                background: "transparent",
                                border: "1px solid var(--border-subtle)",
                                borderRadius: 5,
                                padding: "5px 10px",
                                color: "var(--text-muted)",
                                fontSize: 11.5,
                                fontWeight: 600,
                                cursor: "pointer",
                              }}
                            >
                              Anuluj
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSaveLinks()}
                              disabled={savingLinks}
                              style={{
                                background: "#238636",
                                border: "none",
                                borderRadius: 5,
                                padding: "5px 12px",
                                color: "#fff",
                                fontSize: 11.5,
                                fontWeight: 700,
                                cursor: savingLinks ? "not-allowed" : "pointer",
                                opacity: savingLinks ? 0.6 : 1,
                              }}
                            >
                              {savingLinks ? "Zapisywanie…" : "Zapisz powiązania"}
                            </button>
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
      </div>

      <ConfirmModal
        open={deletingCategory !== null}
        title="Usuń kategorię zamówienia"
        description={
          <>
            Czy na pewno chcesz usunąć kategorię{" "}
            <strong>„{deletingCategory?.name}”</strong>?
          </>
        }
        mutedNote={
          deletingCategory && deletingCategory.supplierCount > 0
            ? `Zostanie automatycznie odpięta od ${deletingCategory.supplierCount} ${
                deletingCategory.supplierCount === 1 ? "dostawcy" : "dostawców"
              }.`
            : "Tej operacji nie można cofnąć."
        }
        loading={deleting}
        onCancel={() => {
          if (!deleting) setDeletingCategory(null);
        }}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
