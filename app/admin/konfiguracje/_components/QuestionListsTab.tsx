"use client";

import React, { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  HelpCircle,
  Plus,
  Edit3,
  Trash2,
  Search,
  ListChecks,
  ArrowUp,
  ArrowDown,
  X,
  AlertTriangle,
  Check,
} from "lucide-react";
import { toast } from "sonner";

type AnswerType = "text" | "boolean" | "number";

const ANSWER_TYPE_LABEL: Record<AnswerType, string> = {
  text: "Tekst",
  boolean: "TAK / NIE",
  number: "Liczba",
};

const PRESET_COLORS = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#06b6d4",
  "#ef4444",
  "#84cc16",
];

type ListSummary = {
  _id: Id<"questionLists">;
  name: string;
  color: string;
  description?: string;
  isActive: boolean;
  questionsCount: number;
  activeQuestionsCount: number;
  previewItems: Array<{
    _id: Id<"questionListItems">;
    text: string;
    answerType: string;
    isRequired: boolean;
    isActive: boolean;
  }>;
};

type QuestionItem = {
  _id: Id<"questionListItems">;
  listId: Id<"questionLists">;
  text: string;
  answerType: AnswerType;
  units?: string[];
  isRequired: boolean;
  isActive: boolean;
  order: number;
};

// ─── Modal: Tworzenie / Edycja Listy ─────────────────────────────────────────

function ListFormModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: ListSummary | null;
  onClose: () => void;
  onSaved?: (listId: Id<"questionLists">) => void;
}) {
  const createList = useMutation(api.questionLists.createList);
  const updateList = useMutation(api.questionLists.updateList);

  const [name, setName] = useState(initial?.name ?? "");
  const [color, setColor] = useState(initial?.color ?? PRESET_COLORS[0]);
  const [description, setDescription] = useState(initial?.description ?? "");
  const [isActive, setIsActive] = useState(initial?.isActive ?? true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      if (initial) {
        await updateList({
          id: initial._id,
          name: name.trim(),
          color,
          description: description.trim() || undefined,
          isActive,
        });
        toast.success(`Zapisano listę „${name.trim()}”`);
        onClose();
      } else {
        const newId = await createList({
          name: name.trim(),
          color,
          description: description.trim() || undefined,
          isActive,
        });
        toast.success(`Utworzono listę „${name.trim()}”`);
        onClose();
        onSaved?.(newId);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się zapisać listy");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.7)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1100,
        padding: 16,
      }}
      onClick={() => !saving && onClose()}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
          borderRadius: 10,
          width: "100%",
          maxWidth: 460,
          overflow: "hidden",
          boxShadow: "0 16px 40px rgba(0,0,0,0.55)",
        }}
      >
        <div
          style={{
            padding: "14px 18px",
            borderBottom: "1px solid var(--border-subtle)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>
            {initial ? "Edytuj listę pytań" : "Nowa lista pytań"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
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

        <div style={{ padding: 18, display: "flex", flexDirection: "column", gap: 14 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
              Nazwa listy <span style={{ color: "var(--tone-danger)" }}>*</span>
            </span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="np. Pergola — pomiar, Stolarka aluminiowa, Montaż..."
              autoFocus
              disabled={saving}
              style={{
                background: "var(--bg-base)",
                border: "1px solid var(--border-subtle)",
                borderRadius: 6,
                padding: "8px 10px",
                fontSize: 13,
                color: "var(--text-primary)",
                outline: "none",
              }}
            />
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
              Opis (opcjonalnie)
            </span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Krótki opis kiedy używać tej listy..."
              rows={2}
              disabled={saving}
              style={{
                background: "var(--bg-base)",
                border: "1px solid var(--border-subtle)",
                borderRadius: 6,
                padding: "8px 10px",
                fontSize: 12,
                color: "var(--text-primary)",
                outline: "none",
                resize: "vertical",
                fontFamily: "inherit",
              }}
            />
          </label>

          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>Kolor wyróżnienia</span>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: "50%",
                    background: c,
                    border: color === c ? "2px solid #ffffff" : "2px solid transparent",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {color === c && <Check size={12} color="#fff" strokeWidth={3} />}
                </button>
              ))}
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                title="Własny kolor"
                style={{
                  width: 28,
                  height: 24,
                  background: "transparent",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 4,
                  cursor: "pointer",
                }}
              />
            </div>
          </div>

          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 12, color: "var(--text-secondary)" }}>
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              disabled={saving}
            />
            <span>Aktywna (dostępna do wyboru w wycenach)</span>
          </label>
        </div>

        <div
          style={{
            padding: "12px 18px",
            borderTop: "1px solid var(--border-subtle)",
            background: "var(--bg-base)",
            display: "flex",
            justifyContent: "flex-end",
            gap: 8,
          }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            style={{
              background: "var(--bg-elevated)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 6,
              color: "var(--text-secondary)",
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
            disabled={saving || !name.trim()}
            style={{
              background: "#238636",
              border: "none",
              borderRadius: 6,
              color: "#fff",
              fontSize: 12,
              fontWeight: 700,
              padding: "7px 16px",
              cursor: saving || !name.trim() ? "not-allowed" : "pointer",
              opacity: saving || !name.trim() ? 0.6 : 1,
            }}
          >
            {saving ? "Zapisywanie…" : initial ? "Zapisz zmiany" : "Utwórz i dodaj pytania"}
          </button>
        </div>
      </form>
    </div>
  );
}

// ─── Modal: Edycja pytań w liście ────────────────────────────────────────────

function QuestionItemsModal({
  listId,
  onClose,
}: {
  listId: Id<"questionLists">;
  onClose: () => void;
}) {
  const data = useQuery(api.questionLists.getWithItems, { listId });
  const addQuestion = useMutation(api.questionLists.addQuestion);
  const updateQuestion = useMutation(api.questionLists.updateQuestion);
  const toggleQuestionActive = useMutation(api.questionLists.toggleQuestionActive);
  const moveQuestion = useMutation(api.questionLists.moveQuestion);
  const removeQuestion = useMutation(api.questionLists.removeQuestion);

  const [editingItem, setEditingItem] = useState<QuestionItem | null>(null);
  const [text, setText] = useState("");
  const [answerType, setAnswerType] = useState<AnswerType>("text");
  const [unitsText, setUnitsText] = useState("");
  const [isRequired, setIsRequired] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function resetForm() {
    setEditingItem(null);
    setText("");
    setAnswerType("text");
    setUnitsText("");
    setIsRequired(false);
    setIsActive(true);
  }

  function startEdit(item: QuestionItem) {
    setEditingItem(item);
    setText(item.text);
    setAnswerType(item.answerType);
    setUnitsText((item.units ?? []).join(", "));
    setIsRequired(item.isRequired);
    setIsActive(item.isActive);
  }

  async function handleSaveQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || saving) return;
    setSaving(true);
    try {
      const units =
        answerType === "number"
          ? unitsText
              .split(",")
              .map((u) => u.trim())
              .filter(Boolean)
          : undefined;

      if (editingItem) {
        await updateQuestion({
          id: editingItem._id,
          text: text.trim(),
          answerType,
          units,
          isRequired,
          isActive,
        });
        toast.success("Zaktualizowano pytanie");
      } else {
        await addQuestion({
          listId,
          text: text.trim(),
          answerType,
          units,
          isRequired,
          isActive,
        });
        toast.success("Dodano pytanie");
      }
      resetForm();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się zapisać pytania");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: QuestionItem) {
    try {
      await removeQuestion({ id: item._id });
      if (editingItem?._id === item._id) resetForm();
      toast.success("Usunięto pytanie");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się usunąć");
    }
  }

  const listDoc = data?.list;
  const items = (data?.items ?? []) as QuestionItem[];

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.72)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1100,
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
          borderRadius: 10,
          width: "100%",
          maxWidth: 780,
          maxHeight: "88vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "0 20px 50px rgba(0,0,0,0.6)",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "14px 18px",
            borderBottom: "1px solid var(--border-subtle)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: "50%",
                background: listDoc?.color ?? "#3b82f6",
                flexShrink: 0,
              }}
            />
            <div>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>
                Pytania w liście: {listDoc?.name ?? "…"}
              </h3>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                {items.length} {items.length === 1 ? "pytanie" : "pytań"} · kolejnść ustalasz strzałkami
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--text-muted)",
              cursor: "pointer",
              padding: 4,
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: 18, overflowY: "auto", display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Formularz dodawania / edycji pytania */}
          <form
            onSubmit={(e) => void handleSaveQuestion(e)}
            style={{
              background: "var(--bg-base)",
              border: editingItem ? "1px solid #3b82f6" : "1px solid var(--border-subtle)",
              borderRadius: 8,
              padding: 14,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: editingItem ? "#60a5fa" : "var(--text-primary)" }}>
                {editingItem ? "Edycja pytania" : "Dodaj nowe pytanie"}
              </span>
              {editingItem && (
                <button
                  type="button"
                  onClick={resetForm}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "var(--text-muted)",
                    fontSize: 11,
                    cursor: "pointer",
                    textDecoration: "underline",
                  }}
                >
                  Anuluj edycję
                </button>
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 160px", gap: 10 }}>
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Treść pytania (np. Jaka jest szerokość tarasu?)"
                disabled={saving}
                style={{
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 6,
                  padding: "7px 10px",
                  fontSize: 13,
                  color: "var(--text-primary)",
                  outline: "none",
                }}
              />
              <select
                value={answerType}
                onChange={(e) => setAnswerType(e.target.value as AnswerType)}
                disabled={saving}
                style={{
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 6,
                  padding: "7px 10px",
                  fontSize: 12,
                  color: "var(--text-primary)",
                  outline: "none",
                }}
              >
                <option value="text">Tekst</option>
                <option value="boolean">TAK / NIE</option>
                <option value="number">Liczba</option>
              </select>
            </div>

            {answerType === "number" && (
              <input
                type="text"
                value={unitsText}
                onChange={(e) => setUnitsText(e.target.value)}
                placeholder="Jednostki oddzielone przecinkiem (opcjonalnie), np. cm, mm, m, szt."
                disabled={saving}
                style={{
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 6,
                  padding: "6px 10px",
                  fontSize: 12,
                  color: "var(--text-primary)",
                  outline: "none",
                }}
              />
            )}

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--text-secondary)", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={isRequired}
                    onChange={(e) => setIsRequired(e.target.checked)}
                    disabled={saving}
                  />
                  <span>Wymagane</span>
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--text-secondary)", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    disabled={saving}
                  />
                  <span>Aktywne</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={saving || !text.trim()}
                style={{
                  background: editingItem ? "#1f6feb" : "#238636",
                  border: "none",
                  borderRadius: 6,
                  color: "#fff",
                  fontSize: 12,
                  fontWeight: 700,
                  padding: "6px 14px",
                  cursor: saving || !text.trim() ? "not-allowed" : "pointer",
                  opacity: saving || !text.trim() ? 0.6 : 1,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Plus size={14} />
                <span>{editingItem ? "Zapisz pytanie" : "Dodaj pytanie"}</span>
              </button>
            </div>
          </form>

          {/* Lista pytań */}
          {items.length === 0 ? (
            <div style={{ textAlign: "center", padding: "28px 16px", color: "var(--text-muted)", fontSize: 13 }}>
              Ta lista nie ma jeszcze pytań. Dodaj pierwsze powyżej.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {items.map((item, idx) => (
                <div
                  key={item._id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "9px 12px",
                    borderRadius: 8,
                    background: "var(--bg-base)",
                    border: editingItem?._id === item._id ? "1px solid #3b82f6" : "1px solid var(--border-default)",
                    opacity: item.isActive ? 1 : 0.55,
                  }}
                >
                  <span style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 700, minWidth: 20 }}>
                    {idx + 1}.
                  </span>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, color: "var(--text-primary)", fontWeight: 500 }}>
                      {item.text}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 3, flexWrap: "wrap" }}>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 600,
                          padding: "1px 6px",
                          borderRadius: 4,
                          background: "rgba(59,130,246,0.14)",
                          color: "var(--tone-info)",
                        }}
                      >
                        {ANSWER_TYPE_LABEL[item.answerType]}
                      </span>
                      {item.answerType === "number" && item.units && item.units.length > 0 && (
                        <span style={{ fontSize: 10, color: "var(--text-muted)" }}>
                          Jednostki: {item.units.join(", ")}
                        </span>
                      )}
                      {item.isRequired && (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 600,
                            padding: "1px 6px",
                            borderRadius: 4,
                            background: "rgba(251,191,36,0.15)",
                            color: "var(--tone-warning)",
                          }}
                        >
                          Wymagane
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void toggleQuestionActive({ id: item._id })}
                    style={{
                      fontSize: 10,
                      fontWeight: 600,
                      padding: "3px 8px",
                      borderRadius: 999,
                      border: `1px solid ${item.isActive ? "rgba(63,185,80,0.4)" : "var(--border-subtle)"}`,
                      background: item.isActive ? "rgba(63,185,80,0.12)" : "transparent",
                      color: item.isActive ? "#56d364" : "var(--text-muted)",
                      cursor: "pointer",
                    }}
                  >
                    {item.isActive ? "Aktywne" : "Ukryte"}
                  </button>

                  <div style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => void moveQuestion({ id: item._id, direction: "up" })}
                      title="W górę"
                      style={{
                        background: "transparent",
                        border: "1px solid var(--border-subtle)",
                        borderRadius: 4,
                        color: "var(--text-secondary)",
                        padding: 4,
                        cursor: idx === 0 ? "not-allowed" : "pointer",
                        opacity: idx === 0 ? 0.35 : 1,
                      }}
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1}
                      onClick={() => void moveQuestion({ id: item._id, direction: "down" })}
                      title="W dół"
                      style={{
                        background: "transparent",
                        border: "1px solid var(--border-subtle)",
                        borderRadius: 4,
                        color: "var(--text-secondary)",
                        padding: 4,
                        cursor: idx === items.length - 1 ? "not-allowed" : "pointer",
                        opacity: idx === items.length - 1 ? 0.35 : 1,
                      }}
                    >
                      <ArrowDown size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(item)}
                      title="Edytuj"
                      style={{
                        background: "transparent",
                        border: "1px solid var(--border-subtle)",
                        borderRadius: 4,
                        color: "var(--text-secondary)",
                        padding: 4,
                        cursor: "pointer",
                      }}
                    >
                      <Edit3 size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item)}
                      title="Usuń"
                      style={{
                        background: "transparent",
                        border: "1px solid rgba(248,81,73,0.35)",
                        borderRadius: 4,
                        color: "var(--tone-danger)",
                        padding: 4,
                        cursor: "pointer",
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Główna zakładka: Listy pytań ────────────────────────────────────────────

export function QuestionListsTab({
  createTrigger,
  onCreateTriggerHandled,
}: {
  createTrigger?: boolean;
  onCreateTriggerHandled?: () => void;
}) {
  const lists = (useQuery(api.questionLists.list) ?? []) as ListSummary[];
  const toggleListActive = useMutation(api.questionLists.toggleListActive);
  const removeList = useMutation(api.questionLists.removeList);

  const [searchQuery, setSearchQuery] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingList, setEditingList] = useState<ListSummary | null>(null);
  const [managingListId, setManagingListId] = useState<Id<"questionLists"> | null>(null);
  const [deletingList, setDeletingList] = useState<ListSummary | null>(null);

  useEffect(() => {
    if (createTrigger) {
      setEditingList(null);
      setFormOpen(true);
      onCreateTriggerHandled?.();
    }
  }, [createTrigger, onCreateTriggerHandled]);

  const filtered = lists.filter((l) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      l.name.toLowerCase().includes(q) ||
      (l.description ?? "").toLowerCase().includes(q)
    );
  });

  async function confirmDelete() {
    if (!deletingList) return;
    try {
      await removeList({ id: deletingList._id });
      toast.success(`Usunięto listę „${deletingList.name}”`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się usunąć listy");
    } finally {
      setDeletingList(null);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Pasek narzędzi + wyszukiwarka */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          background: "var(--bg-surface)",
          padding: "6px 12px",
          borderRadius: 8,
          border: "1px solid var(--border-subtle)",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div
          style={{
            background: "var(--bg-elevated)",
            border: "1px solid var(--border-subtle)",
            borderRadius: 6,
            color: "var(--text-primary)",
            fontSize: 12,
            fontWeight: 700,
            padding: "6px 12px",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <HelpCircle size={14} style={{ color: "#3b82f6" }} />
          <span>Listy pytań do wycen ({lists.length})</span>
        </div>

        <div style={{ position: "relative", width: 260 }}>
          <Search
            size={14}
            style={{
              position: "absolute",
              left: 10,
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--text-muted)",
            }}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Szukaj listy pytań..."
            style={{
              width: "100%",
              background: "var(--bg-base)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 6,
              padding: "5px 10px 5px 30px",
              fontSize: 12,
              color: "var(--text-primary)",
              outline: "none",
            }}
          />
        </div>
      </div>

      {/* Siatka kart list */}
      {filtered.length === 0 ? (
        <div
          style={{
            background: "var(--bg-surface)",
            border: "1px dashed var(--border-subtle)",
            borderRadius: 10,
            padding: "40px 24px",
            textAlign: "center",
            color: "var(--text-muted)",
            fontSize: 13,
          }}
        >
          {lists.length === 0
            ? "Brak list pytań. Kliknij „Nowa Lista Pytań”, aby utworzyć pierwszą listę do wyboru w wycenach."
            : "Brak list pasujących do wyszukiwania."}
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: 16 }}>
          {filtered.map((l) => (
            <div
              key={l._id}
              style={{
                background: "var(--bg-surface)",
                border: "1px solid var(--border-subtle)",
                borderTop: `3px solid ${l.color}`,
                borderRadius: 8,
                padding: 14,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: 12,
                opacity: l.isActive ? 1 : 0.6,
                boxShadow: "0 4px 12px rgba(0,0,0,0.2)",
              }}
            >
              <div>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
                  <div style={{ minWidth: 0 }}>
                    <h2 style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)", margin: 0, display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ width: 9, height: 9, borderRadius: "50%", background: l.color, flexShrink: 0 }} />
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.name}</span>
                    </h2>
                    {l.description && (
                      <p style={{ fontSize: 11, color: "var(--text-muted)", margin: "4px 0 0 0", lineHeight: 1.4 }}>
                        {l.description}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void toggleListActive({ id: l._id })}
                    style={{
                      fontSize: 10,
                      fontWeight: 600,
                      padding: "2px 8px",
                      borderRadius: 999,
                      border: `1px solid ${l.isActive ? "rgba(63,185,80,0.4)" : "var(--border-subtle)"}`,
                      background: l.isActive ? "rgba(63,185,80,0.12)" : "transparent",
                      color: l.isActive ? "#56d364" : "var(--text-muted)",
                      cursor: "pointer",
                      flexShrink: 0,
                    }}
                  >
                    {l.isActive ? "Aktywna" : "Ukryta"}
                  </button>
                </div>

                {/* Podgląd pytań */}
                <div
                  style={{
                    background: "var(--bg-base)",
                    border: "1px solid var(--border-default)",
                    borderRadius: 6,
                    padding: "8px 10px",
                    marginTop: 8,
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  {l.previewItems.length === 0 ? (
                    <span style={{ fontSize: 11, color: "var(--text-dim)", fontStyle: "italic" }}>
                      Brak pytań na tej liście
                    </span>
                  ) : (
                    <>
                      {l.previewItems.map((item, idx) => (
                        <div
                          key={item._id}
                          style={{
                            fontSize: 11.5,
                            color: item.isActive ? "var(--text-secondary)" : "var(--text-dim)",
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                          }}
                        >
                          <span style={{ color: "var(--text-dim)", fontSize: 10 }}>{idx + 1}.</span>
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                            {item.text}
                          </span>
                          {item.isRequired && <span style={{ color: "var(--tone-warning)", fontSize: 10 }}>*</span>}
                        </div>
                      ))}
                      {l.questionsCount > l.previewItems.length && (
                        <div style={{ fontSize: 10.5, color: "var(--text-muted)", marginTop: 2 }}>
                          + {l.questionsCount - l.previewItems.length} więcej…
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Stopka z akcjami */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, paddingTop: 4, borderTop: "1px solid var(--border-default)" }}>
                <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  Pytań: <strong style={{ color: "var(--text-secondary)" }}>{l.activeQuestionsCount}</strong>
                  {l.questionsCount !== l.activeQuestionsCount && ` / ${l.questionsCount}`}
                </span>

                <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => setManagingListId(l._id)}
                    style={{
                      background: "rgba(59,130,246,0.14)",
                      border: "1px solid rgba(59,130,246,0.35)",
                      borderRadius: 6,
                      color: "var(--tone-info)",
                      fontSize: 11,
                      fontWeight: 600,
                      padding: "4px 10px",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                    }}
                  >
                    <ListChecks size={13} />
                    <span>Pytania</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingList(l);
                      setFormOpen(true);
                    }}
                    title="Edytuj ustawienia listy"
                    style={{
                      background: "var(--bg-elevated)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: 6,
                      color: "var(--text-secondary)",
                      padding: "5px 7px",
                      cursor: "pointer",
                    }}
                  >
                    <Edit3 size={13} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeletingList(l)}
                    title="Usuń listę"
                    style={{
                      background: "rgba(248,81,73,0.1)",
                      border: "1px solid rgba(248,81,73,0.3)",
                      borderRadius: 6,
                      color: "var(--tone-danger)",
                      padding: "5px 7px",
                      cursor: "pointer",
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modale */}
      {formOpen && (
        <ListFormModal
          initial={editingList}
          onClose={() => {
            setFormOpen(false);
            setEditingList(null);
          }}
          onSaved={(newId) => setManagingListId(newId)}
        />
      )}

      {managingListId && (
        <QuestionItemsModal
          listId={managingListId}
          onClose={() => setManagingListId(null)}
        />
      )}

      {deletingList && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.72)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1200,
            padding: 16,
          }}
          onClick={() => setDeletingList(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 10,
              maxWidth: 420,
              width: "100%",
              padding: 20,
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10, color: "var(--tone-danger)" }}>
              <AlertTriangle size={20} />
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>
                Usuń listę pytań
              </h3>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
              Czy na pewno chcesz usunąć listę <strong>{deletingList.name}</strong> wraz ze wszystkimi pytaniami i zapisanymi na wycenach odpowiedziami? Tej operacji nie można cofnąć.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
              <button
                type="button"
                onClick={() => setDeletingList(null)}
                style={{
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 6,
                  color: "var(--text-secondary)",
                  fontSize: 12,
                  fontWeight: 600,
                  padding: "7px 14px",
                  cursor: "pointer",
                }}
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete()}
                style={{
                  background: "#da3633",
                  border: "none",
                  borderRadius: 6,
                  color: "#fff",
                  fontSize: 12,
                  fontWeight: 700,
                  padding: "7px 14px",
                  cursor: "pointer",
                }}
              >
                Tak, usuń
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
