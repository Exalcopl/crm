"use client";

import React, { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { Check, Edit3, Plus, Tag, Trash2, X } from "lucide-react";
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
  const createMut = useMutation(api.orderCategories.create);
  const updateMut = useMutation(api.orderCategories.update);
  const removeMut = useMutation(api.orderCategories.remove);

  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(CATEGORY_COLORS[0]!);
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState<Id<"orderCategories"> | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState(CATEGORY_COLORS[0]!);
  const [savingEdit, setSavingEdit] = useState(false);

  const [deletingCategory, setDeletingCategory] = useState<{
    id: Id<"orderCategories">;
    name: string;
    supplierCount: number;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !deletingCategory) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, deletingCategory]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    try {
      await createMut({ name: newName.trim(), color: newColor });
      toast.success(`Dodano kategorię „${newName.trim()}”`);
      setNewName("");
      const nextIdx = (CATEGORY_COLORS.indexOf(newColor) + 1) % CATEGORY_COLORS.length;
      setNewColor(CATEGORY_COLORS[nextIdx]!);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd tworzenia kategorii");
    } finally {
      setCreating(false);
    }
  }

  function startEdit(cat: { _id: Id<"orderCategories">; name: string; color?: string }) {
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
          background: "#161b22",
          border: "1px solid #30363d",
          borderRadius: 12,
          width: "100%",
          maxWidth: 520,
          maxHeight: "85vh",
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
            borderBottom: "1px solid #21262d",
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
                color: "#38bdf8",
              }}
            >
              <Tag size={14} />
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#f0f6fc" }}>
                Kategorie zamówień
              </div>
              <div style={{ fontSize: 11, color: "#8b949e" }}>
                Twórz kategorie i przypisuj je do dostawców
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
              color: "#8b949e",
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
            borderBottom: "1px solid #21262d",
            background: "#0d1117",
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
              placeholder="Nazwa kategorii (np. Szkło, Profile aluminiowe, Okucia, Transport)"
              style={{
                flex: 1,
                background: "#161b22",
                border: "1px solid #30363d",
                borderRadius: 6,
                padding: "7px 10px",
                fontSize: 12,
                color: "#f0f6fc",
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
              {creating ? "Dodaję..." : "Dodaj"}
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 11, color: "#8b949e" }}>Kolor:</span>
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
                    border: newColor === color ? "2px solid #f0f6fc" : "2px solid transparent",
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
                padding: "28px 12px",
                fontSize: 12,
                color: "#6e7681",
              }}
            >
              Brak zdefiniowanych kategorii zamówień. Dodaj pierwszą powyżej.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {categories.map((cat) => {
                const isEditing = editingId === cat._id;
                const badgeColor = cat.color ?? CATEGORY_COLORS[0]!;

                return (
                  <div
                    key={cat._id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      padding: "8px 10px",
                      borderRadius: 7,
                      background: "#0d1117",
                      border: "1px solid #21262d",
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
                              background: "#161b22",
                              border: "1px solid #38bdf8",
                              borderRadius: 5,
                              padding: "4px 8px",
                              fontSize: 12,
                              color: "#f0f6fc",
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
                              background: "#21262d",
                              border: "none",
                              borderRadius: 5,
                              padding: "4px 8px",
                              color: "#8b949e",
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
                                border: editColor === color ? "2px solid #f0f6fc" : "2px solid transparent",
                                cursor: "pointer",
                                padding: 0,
                              }}
                            />
                          ))}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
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
                              fontSize: 12.5,
                              fontWeight: 600,
                              color: "#f0f6fc",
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
                              color: "#8b949e",
                              background: "rgba(255, 255, 255, 0.05)",
                              borderRadius: 999,
                              padding: "1px 7px",
                              flexShrink: 0,
                            }}
                          >
                            {cat.supplierCount}{" "}
                            {cat.supplierCount === 1 ? "dostawca" : "dostawców"}
                          </span>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0 }}>
                          <button
                            type="button"
                            title="Edytuj kategorię"
                            onClick={() => startEdit(cat)}
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "#8b949e",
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
                              color: "#f87171",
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
