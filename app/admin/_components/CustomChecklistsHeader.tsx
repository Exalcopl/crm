"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { CheckSquare, Square, Plus, Trash2, Edit2, BookmarkPlus, Check, X, FolderOpen, AlertTriangle, RotateCcw, Calendar, Clock, ChevronDown, ChevronUp } from "lucide-react";
import { toast } from "sonner";

export type ChecklistItem = {
  id: string;
  label: string;
  checked: boolean;
  startDate?: string;
  endDate?: string;
  level?: number;
};

export function getDeadlineBadge(startDate?: string, endDate?: string, isDone?: boolean) {
  if (isDone) return null;
  if (!endDate) return null;

  const now = Date.now();
  const endMs = new Date(`${endDate}T23:59:59`).getTime();
  if (isNaN(endMs)) return null;

  const diffHours = (endMs - now) / (1000 * 60 * 60);

  if (diffHours < 0) {
    return {
      type: "overdue" as const,
      color: "var(--tone-danger)",
      bg: "rgba(248, 81, 73, 0.15)",
      border: "rgba(248, 81, 73, 0.35)",
      label: `Zaległe (${endDate})`,
      icon: "🔴",
    };
  } else if (diffHours <= 24) {
    return {
      type: "due_soon" as const,
      color: "#e3b341",
      bg: "rgba(227, 179, 65, 0.15)",
      border: "rgba(227, 179, 65, 0.35)",
      label: `Dziś (${endDate})`,
      icon: "🟡",
    };
  } else {
    return {
      type: "on_time" as const,
      color: "var(--tone-success)",
      bg: "rgba(63, 185, 80, 0.12)",
      border: "rgba(63, 185, 80, 0.25)",
      label: endDate,
      icon: "🟢",
    };
  }
}

export type CustomList = {
  id: string;
  title: string;
  color: string;
  items: ChecklistItem[];
  startDate?: string;
  endDate?: string;
  done?: boolean;
};


export const COLOR_PALETTE = [
  { hex: "#3b82f6", name: "Niebieski" },
  { hex: "#8b5cf6", name: "Fioletowy" },
  { hex: "#10b981", name: "Zielony" },
  { hex: "#f59e0b", name: "Bursztynowy" },
  { hex: "#ec4899", name: "Różowy" },
  { hex: "#06b6d4", name: "Cyjan" },
];

export function normalizeChecklists(raw: any): CustomList[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw as CustomList[];
  
  // Backwards compatibility for legacy col1, col2, col3
  const result: CustomList[] = [];
  if (raw.col1 && Array.isArray(raw.col1) && raw.col1.length > 0) {
    result.push({
      id: "col1",
      title: "Dokumentacja & Wymagania",
      color: "#3b82f6",
      items: raw.col1,
    });
  }
  if (raw.col2 && Array.isArray(raw.col2) && raw.col2.length > 0) {
    result.push({
      id: "col2",
      title: "Kalkulacja & Produkcja",
      color: "#8b5cf6",
      items: raw.col2,
    });
  }
  if (raw.col3 && Array.isArray(raw.col3) && raw.col3.length > 0) {
    result.push({
      id: "col3",
      title: "Logistyka & Montaż",
      color: "#10b981",
      items: raw.col3,
    });
  }
  return result;
}

interface CustomChecklistsHeaderProps {
  initialChecklists: any;
  onSave: (updatedLists: CustomList[]) => Promise<void>;
  disabled?: boolean;
  /** Optional inline status pipeline rendered in the same slim row as the minimal checklist trigger/toggle */
  statusPipeline?: React.ReactNode;
}

export function CustomChecklistsHeader({
  initialChecklists,
  onSave,
  disabled = false,
  statusPipeline,
}: CustomChecklistsHeaderProps) {
  const normalized = useMemo(() => normalizeChecklists(initialChecklists), [initialChecklists]);
  const [lists, setLists] = useState<CustomList[]>(normalized);
  const [newItemText, setNewItemText] = useState<{ [listId: string]: string }>({});

  // Minimalist empty popover & collapse state
  const [isEmptyMenuOpen, setIsEmptyMenuOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  
  // New list creation state
  const [isAddingList, setIsAddingList] = useState(false);
  const [newListTitle, setNewListTitle] = useState("");
  const [newListColor, setNewListColor] = useState("#3b82f6");

  // Inline title editing state
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [editingTitleText, setEditingTitleText] = useState("");

  // Color picker state
  const [openColorPickerId, setOpenColorPickerId] = useState<string | null>(null);

  // Template saving modal state
  const [isSaveTemplateModalOpen, setIsSaveTemplateModalOpen] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [isPresetDropdownOpen, setIsPresetDropdownOpen] = useState(false);

  // Single column save modal
  const [savingSingleList, setSavingSingleList] = useState<CustomList | null>(null);
  const [singleTemplateName, setSingleTemplateName] = useState("");

  // Single column load dropdowns
  const [activeSingleLoadListId, setActiveSingleLoadListId] = useState<string | null>(null);
  const [activeSingleLoadSlotIndex, setActiveSingleLoadSlotIndex] = useState<number | null>(null);

  // Date picker state
  const [editingDatesItemId, setEditingDatesItemId] = useState<string | null>(null);

  // Conflict modal state
  const [conflictState, setConflictState] = useState<{
    targetSlotIndex: number;
    incomingList: CustomList;
  } | null>(null);

  // Potykacze (Confirmation Modals)
  const [deletingTemplate, setDeletingTemplate] = useState<{ id: any; name: string } | null>(null);
  const [deletingList, setDeletingList] = useState<{ id: string; title: string } | null>(null);

  // Convex query & mutations for templates
  const userTemplates = useQuery(api.checklistTemplates.list) ?? [];
  const saveTemplateMut = useMutation(api.checklistTemplates.saveTemplate);
  const saveSingleTemplateMut = useMutation(api.checklistTemplates.saveSingleTemplate);
  const removeTemplateMut = useMutation(api.checklistTemplates.removeTemplate);
  const seedDefaultsMut = useMutation(api.checklistTemplates.seedDefaults);

  const singleTemplates = useMemo(() => userTemplates.filter((t: any) => t.scope === "single"), [userTemplates]);
  const fullSetTemplates = useMemo(() => userTemplates.filter((t: any) => t.scope !== "single"), [userTemplates]);

  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLists(normalized);
  }, [normalized]);

  useEffect(() => {
    const hasOpenDropdown =
      isEmptyMenuOpen ||
      isPresetDropdownOpen ||
      activeSingleLoadSlotIndex !== null ||
      activeSingleLoadListId !== null;
    if (!hasOpenDropdown || deletingTemplate) return;

    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsEmptyMenuOpen(false);
        setIsPresetDropdownOpen(false);
        setActiveSingleLoadSlotIndex(null);
        setActiveSingleLoadListId(null);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setIsEmptyMenuOpen(false);
        setIsPresetDropdownOpen(false);
        setActiveSingleLoadSlotIndex(null);
        setActiveSingleLoadListId(null);
      }
    }
    window.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isEmptyMenuOpen, isPresetDropdownOpen, activeSingleLoadSlotIndex, activeSingleLoadListId, deletingTemplate]);

  async function updateAndSave(nextLists: CustomList[]) {
    setLists(nextLists);
    try {
      await onSave(nextLists);
    } catch {
      toast.error("Nie udało się zapisać zmian w checklistach");
    }
  }

  function handleSaveItemDates(listId: string, itemId: string, startDate?: string, endDate?: string) {
    if (disabled) return;
    const next = lists.map((l) => {
      if (l.id !== listId) return l;
      return {
        ...l,
        items: l.items.map((i) =>
          i.id === itemId
            ? { ...i, startDate: startDate || undefined, endDate: endDate || undefined }
            : i
        ),
      };
    });
    setEditingDatesItemId(null);
    void updateAndSave(next);
  }

  function handleSaveListDates(listId: string, startDate?: string, endDate?: string) {
    if (disabled) return;
    const next = lists.map((l) => {
      if (l.id !== listId) return l;
      return {
        ...l,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      };
    });
    setEditingDatesItemId(null);
    void updateAndSave(next);
  }


  // --- Handlers ---
  function handleToggleItem(listId: string, itemId: string) {
    if (disabled) return;
    const next = lists.map((l) => {
      if (l.id !== listId) return l;
      return {
        ...l,
        items: l.items.map((i) => (i.id === itemId ? { ...i, checked: !i.checked } : i)),
      };
    });
    void updateAndSave(next);
  }

  function handleAddItem(listId: string) {
    if (disabled) return;
    const text = newItemText[listId]?.trim();
    if (!text) return;
    const next = lists.map((l) => {
      if (l.id !== listId) return l;
      return {
        ...l,
        items: [...l.items, { id: `item_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`, label: text, checked: false }],
      };
    });
    setNewItemText((prev) => ({ ...prev, [listId]: "" }));
    void updateAndSave(next);
  }

  function handleRemoveItem(listId: string, itemId: string) {
    if (disabled) return;
    const next = lists.map((l) => {
      if (l.id !== listId) return l;
      return {
        ...l,
        items: l.items.filter((i) => i.id !== itemId),
      };
    });
    void updateAndSave(next);
  }

  function handleCreateList() {
    if (disabled) return;
    const title = newListTitle.trim() || `Lista ${lists.length + 1}`;
    if (lists.length >= 20) {
      toast.error("Osiągnięto maksymalną liczbę list (20)");
      return;
    }
    const newList: CustomList = {
      id: `list_${Date.now()}`,
      title,
      color: newListColor,
      items: [],
    };
    const next = [...lists, newList];
    setIsAddingList(false);
    setIsEmptyMenuOpen(false);
    setIsCollapsed(false);
    setNewListTitle("");
    void updateAndSave(next);
    toast.success(`Utworzono listę: „${title}”`);
  }

  function confirmRemoveList() {
    if (!deletingList) return;
    const next = lists.filter((l) => l.id !== deletingList.id);
    void updateAndSave(next);
    toast.success(`Usunięto listę „${deletingList.title}”`);
    setDeletingList(null);
  }

  function handleSaveTitle(listId: string) {
    if (disabled) return;
    const cleaned = editingTitleText.trim();
    if (cleaned) {
      const next = lists.map((l) => (l.id === listId ? { ...l, title: cleaned } : l));
      void updateAndSave(next);
    }
    setEditingTitleId(null);
  }

  function handleChangeColor(listId: string, color: string) {
    if (disabled) return;
    const next = lists.map((l) => (l.id === listId ? { ...l, color } : l));
    setOpenColorPickerId(null);
    void updateAndSave(next);
  }

  function handleApplyPreset(presetLists: CustomList[]) {
    if (disabled) return;
    const freshLists: CustomList[] = presetLists.map((l, idx) => ({
      id: `list_${Date.now()}_${idx}`,
      title: l.title,
      color: l.color,
      items: l.items.map((i, iIdx) => ({
        id: `item_${Date.now()}_${idx}_${iIdx}`,
        label: i.label,
        checked: false,
      })),
    }));
    setIsPresetDropdownOpen(false);
    setIsEmptyMenuOpen(false);
    setIsCollapsed(false);
    void updateAndSave(freshLists);
    toast.success("Wczytano zestaw list z szablonu");
  }

  function handleSelectSingleTemplate(template: any, slotIndex: number) {
    if (disabled) return;
    const incomingList: CustomList = template.singleList ?? template.lists?.[0] ?? {
      id: `list_${Date.now()}`,
      title: template.name,
      color: "#3b82f6",
      items: [],
    };

    const targetList = lists[slotIndex];
    if (targetList && targetList.items.length > 0) {
      setConflictState({
        targetSlotIndex: slotIndex,
        incomingList,
      });
    } else {
      applySingleTemplateToSlot(slotIndex, incomingList, "replace");
    }

    setActiveSingleLoadListId(null);
    setActiveSingleLoadSlotIndex(null);
    setIsEmptyMenuOpen(false);
    setIsCollapsed(false);
  }

  function applySingleTemplateToSlot(slotIndex: number, incoming: CustomList, mode: "replace" | "append") {
    const targetList = lists[slotIndex];

    const freshList: CustomList = {
      id: mode === "replace" || !targetList ? `list_${Date.now()}_${slotIndex}` : targetList.id,
      title: mode === "replace" || !targetList ? incoming.title : targetList.title,
      color: mode === "replace" || !targetList ? incoming.color : targetList.color,
      items: mode === "replace" || !targetList
        ? incoming.items.map((i, idx) => ({ id: `item_${Date.now()}_${idx}`, label: i.label, checked: false }))
        : [
            ...targetList.items,
            ...incoming.items.map((i, idx) => ({ id: `item_${Date.now()}_append_${idx}`, label: i.label, checked: false })),
          ],
    };

    const next = [...lists];
    if (slotIndex < next.length) {
      next[slotIndex] = freshList;
    } else {
      next.push(freshList);
    }

    void updateAndSave(next);
    toast.success(mode === "replace" ? `Wczytano szablon do slotu ${slotIndex + 1}` : `Dołączono punkty szablonu do slotu ${slotIndex + 1}`);
  }

  async function handleSaveAsTemplate() {
    if (!templateName.trim()) {
      toast.error("Wpisz nazwę szablonu");
      return;
    }
    try {
      await saveTemplateMut({
        name: templateName.trim(),
        lists,
      });
      setIsSaveTemplateModalOpen(false);
      setTemplateName("");
      toast.success("Szablon zestawu został pomyślnie zapisany!");
    } catch {
      toast.error("Błąd zapisywania szablonu");
    }
  }

  async function handleSaveSingleAsTemplate() {
    if (!savingSingleList || !singleTemplateName.trim()) {
      toast.error("Wpisz nazwę szablonu");
      return;
    }
    try {
      await saveSingleTemplateMut({
        name: singleTemplateName.trim(),
        singleList: savingSingleList,
      });
      setSavingSingleList(null);
      setSingleTemplateName("");
      toast.success(`Zapisano szablon listy „${savingSingleList.title}”!`);
    } catch {
      toast.error("Błąd zapisywania szablonu");
    }
  }

  async function confirmDeleteTemplate() {
    if (!deletingTemplate) return;
    try {
      if (deletingTemplate.id) {
        await removeTemplateMut({ id: deletingTemplate.id });
        toast.success(`Usunięto szablon „${deletingTemplate.name}”`);
      } else {
        toast.error("Brak identyfikatora szablonu do usunięcia");
      }
    } catch {
      toast.error("Nie udało się usunąć szablonu");
    } finally {
      setDeletingTemplate(null);
    }
  }

  const remainingSlots = Math.max(0, 3 - lists.length);
  const isEmpty = lists.length === 0;
  const totalItemsDone = useMemo(
    () => lists.reduce((sum, l) => sum + l.items.filter((i) => i.checked).length, 0),
    [lists],
  );
  const totalItemsAll = useMemo(
    () => lists.reduce((sum, l) => sum + l.items.length, 0),
    [lists],
  );
  const isIntegrated = Boolean(statusPipeline);

  const renderPresetDropdown = () => (
    <div
      style={{
        position: "absolute",
        top: "100%",
        right: 0,
        marginTop: 6,
        width: 270,
        background: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
        borderRadius: 8,
        padding: 8,
        boxShadow: "var(--shadow-modal)",
        zIndex: 100,
      }}
    >
      <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.5px", color: "var(--text-muted)", padding: "4px 6px", marginBottom: 4 }}>
        Dostępne zestawy 3 list
      </div>

      {fullSetTemplates.length > 0 ? (
        fullSetTemplates.map((t) => (
          <div
            key={t._id}
            onClick={() => handleApplyPreset(t.lists ?? [])}
            style={{
              width: "100%",
              borderRadius: 6,
              padding: "7px 10px",
              fontSize: 12,
              color: "var(--text-secondary)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              transition: "background 0.15s",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--overlay-hover)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
          >
            <span style={{ fontWeight: 600, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {t.name}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setDeletingTemplate({ id: t._id, name: t.name });
              }}
              style={{ background: "none", border: "none", color: "var(--tone-danger)", cursor: "pointer", padding: "3px 6px", borderRadius: 4 }}
              title="Usuń ten szablon"
              onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(248, 81, 73, 0.18)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))
      ) : (
        <div style={{ padding: "10px 8px", fontStyle: "italic", fontSize: 12, color: "var(--text-muted)", textAlign: "center" }}>
          Brak zapisanych zestawów
        </div>
      )}
    </div>
  );

  const renderSingleTemplateDropdown = (slotIndex: number, headerText: string) => (
    <div
      style={{
        position: "absolute",
        top: "100%",
        right: 0,
        marginTop: 6,
        width: 240,
        background: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
        borderRadius: 8,
        padding: 8,
        boxShadow: "var(--shadow-modal)",
        zIndex: 100,
      }}
    >
      <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)", padding: "4px 6px", marginBottom: 4 }}>
        {headerText}
      </div>
      {singleTemplates.length > 0 ? (
        singleTemplates.map((st) => (
          <div
            key={st._id}
            onClick={() => handleSelectSingleTemplate(st, slotIndex)}
            style={{
              width: "100%",
              borderRadius: 6,
              padding: "6px 8px",
              fontSize: 12,
              color: "var(--text-secondary)",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              transition: "background 0.15s",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--overlay-hover)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
          >
            <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {st.name}
            </span>
            <span style={{ fontSize: 10, color: "var(--text-muted)", background: "var(--overlay-subtle)", padding: "1px 5px", borderRadius: 4, flexShrink: 0 }}>
              {(st.singleList?.items?.length ?? st.lists?.[0]?.items?.length ?? 0)} pkt
            </span>
          </div>
        ))
      ) : (
        <div style={{ padding: "8px", fontStyle: "italic", fontSize: 11, color: "var(--text-muted)", textAlign: "center" }}>
          Brak szablonów 1 kolumny
        </div>
      )}
    </div>
  );

  const renderEmptyPopover = () => (
    <div
      style={{
        position: "absolute",
        top: "calc(100% + 6px)",
        right: 0,
        width: 288,
        background: "var(--bg-surface)",
        border: "1px solid var(--border-default)",
        borderRadius: 10,
        padding: 10,
        boxShadow: "var(--shadow-modal)",
        zIndex: 120,
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      {/* Quick create new list */}
      <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
        <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--text-muted)" }}>
          Nowa lista
        </div>
        <input
          type="text"
          value={newListTitle}
          onChange={(e) => setNewListTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleCreateList();
            if (e.key === "Escape") setIsEmptyMenuOpen(false);
          }}
          placeholder="Nazwa listy (np. Pomiary)…"
          autoFocus
          style={{
            background: "var(--bg-input)",
            border: "1px solid var(--border-default)",
            borderRadius: 6,
            padding: "6px 9px",
            fontSize: 12,
            color: "var(--text-primary)",
            outline: "none",
            width: "100%",
          }}
        />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
            {COLOR_PALETTE.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => setNewListColor(c.hex)}
                title={c.name}
                style={{
                  width: 15,
                  height: 15,
                  borderRadius: "50%",
                  background: c.hex,
                  border: "none",
                  outline: newListColor === c.hex ? "2px solid var(--text-primary)" : "none",
                  outlineOffset: 1,
                  cursor: "pointer",
                  padding: 0,
                }}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={handleCreateList}
            style={{
              background: "var(--cta-bg)",
              border: "none",
              borderRadius: 6,
              color: "var(--cta-fg)",
              fontSize: 11.5,
              fontWeight: 600,
              padding: "4px 11px",
              cursor: "pointer",
            }}
          >
            Dodaj
          </button>
        </div>
      </div>

      {/* Single list templates */}
      <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: 8 }}>
        <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--text-muted)", marginBottom: 4 }}>
          Szablon listy
        </div>
        {singleTemplates.length > 0 ? (
          <div style={{ maxHeight: 132, overflowY: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
            {singleTemplates.map((st) => (
              <button
                key={st._id}
                type="button"
                onClick={() => handleSelectSingleTemplate(st, 0)}
                style={{
                  width: "100%",
                  background: "transparent",
                  border: "none",
                  borderRadius: 6,
                  padding: "5px 7px",
                  fontSize: 12,
                  color: "var(--text-secondary)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  textAlign: "left",
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = "var(--overlay-hover)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
              >
                <span style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {st.name}
                </span>
                <span style={{ fontSize: 10, color: "var(--text-muted)", flexShrink: 0 }}>
                  {(st.singleList?.items?.length ?? st.lists?.[0]?.items?.length ?? 0)} pkt
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: 11, color: "var(--text-faint)", padding: "2px 2px" }}>
            Brak zapisanych szablonów listy
          </div>
        )}
      </div>

      {/* Full set templates */}
      <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: 8 }}>
        <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--text-muted)", marginBottom: 4 }}>
          Zestaw list
        </div>
        {fullSetTemplates.length > 0 ? (
          <div style={{ maxHeight: 132, overflowY: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
            {fullSetTemplates.map((t) => (
              <div
                key={t._id}
                onClick={() => handleApplyPreset(t.lists ?? [])}
                style={{
                  width: "100%",
                  borderRadius: 6,
                  padding: "5px 7px",
                  fontSize: 12,
                  color: "var(--text-secondary)",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = "var(--overlay-hover)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
              >
                <span style={{ fontWeight: 500, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {t.name}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeletingTemplate({ id: t._id, name: t.name });
                  }}
                  style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", padding: "2px 4px", borderRadius: 4, display: "inline-flex" }}
                  title="Usuń ten szablon"
                  onMouseEnter={(e) => {
                    e.currentTarget.style.color = "var(--tone-danger)";
                    e.currentTarget.style.background = "var(--tone-danger-bg)";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.color = "var(--text-muted)";
                    e.currentTarget.style.background = "none";
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: 11, color: "var(--text-faint)", padding: "2px 2px" }}>
            Brak zapisanych zestawów
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      ref={containerRef}
      style={
        isIntegrated
          ? undefined
          : isEmpty
            ? {
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                marginTop: 6,
              }
            : {
                background: "var(--bg-surface)",
                border: "1px solid var(--border-default)",
                borderRadius: 12,
                padding: "16px 18px",
                marginTop: 12,
                boxShadow: "var(--shadow-card)",
              }
      }
    >
      {/* Integrated slim status bar row with minimal checklist trigger/toggle on the right */}
      {isIntegrated && (
        <div className="order-header-status-row">
          {statusPipeline}

          {isEmpty ? (
            !disabled && (
              <>
                <span className="order-header-sep" aria-hidden />
                <div style={{ position: "relative", flexShrink: 0 }}>
                  <button
                    type="button"
                    className={`order-header-ghost-btn${isEmptyMenuOpen ? " is-active" : ""}`}
                    onClick={() => {
                      setIsEmptyMenuOpen((prev) => !prev);
                      setNewListTitle("");
                    }}
                    title="Dodaj listę zadań lub wczytaj szablon"
                  >
                    <Plus size={12} />
                    <span>Lista zadań</span>
                    <ChevronDown size={11} style={{ opacity: 0.65 }} />
                  </button>
                  {isEmptyMenuOpen && renderEmptyPopover()}
                </div>
              </>
            )
          ) : (
            <>
              <span className="order-header-sep" aria-hidden />
              <button
                type="button"
                className="order-header-ghost-btn"
                onClick={() => setIsCollapsed((prev) => !prev)}
                title={isCollapsed ? "Rozwiń listy zadań" : "Zwiń listy zadań"}
                style={{ flexShrink: 0 }}
              >
                <CheckSquare size={12} style={{ color: "var(--tone-info)" }} />
                <span>
                  Zadania{" "}
                  <strong style={{ fontWeight: 600, color: "var(--text-primary)" }}>
                    {totalItemsAll > 0 ? `${totalItemsDone}/${totalItemsAll}` : `${lists.length}`}
                  </strong>
                </span>
                {isCollapsed ? <ChevronDown size={11} /> : <ChevronUp size={11} />}
              </button>
            </>
          )}
        </div>
      )}

      {/* Standalone empty fallback (when used without statusPipeline) */}
      {!isIntegrated && isEmpty && !disabled && (
        <div style={{ position: "relative" }}>
          <button
            type="button"
            className={`order-header-ghost-btn${isEmptyMenuOpen ? " is-active" : ""}`}
            onClick={() => {
              setIsEmptyMenuOpen((prev) => !prev);
              setNewListTitle("");
            }}
          >
            <Plus size={12} />
            <span>Lista zadań</span>
            <ChevronDown size={11} style={{ opacity: 0.65 }} />
          </button>
          {isEmptyMenuOpen && renderEmptyPopover()}
        </div>
      )}

      {/* Populated checklist grid */}
      {!isEmpty && !isCollapsed && (
        <div
          style={
            isIntegrated
              ? {
                  borderTop: "1px solid var(--border-subtle)",
                  padding: "12px 14px 14px",
                }
              : undefined
          }
        >
          {/* Bar top control: Header title & Presets */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12, padding: "0 2px", gap: 8, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--text-muted)", display: "inline-flex", alignItems: "center", gap: 7 }}>
                <CheckSquare size={14} style={{ color: "var(--tone-info)" }} />
                <span>Listy zadań i weryfikacji</span>
                <span style={{ fontSize: 10.5, fontWeight: 600, background: "var(--tone-info-bg)", color: "var(--tone-info)", border: "1px solid var(--tone-info-border)", padding: "1px 7px", borderRadius: 10 }}>
                  {lists.length} {lists.length === 1 ? "lista" : lists.length >= 2 && lists.length <= 4 ? "listy" : "list"}
                </span>
              </span>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {lists.length > 0 && !disabled && (
                <button
                  type="button"
                  onClick={() => setIsSaveTemplateModalOpen(true)}
                  style={{
                    background: "var(--tone-warning-bg)",
                    border: "1px solid var(--tone-warning-border)",
                    borderRadius: 6,
                    color: "var(--tone-warning)",
                    fontSize: 11.5,
                    fontWeight: 600,
                    padding: "4px 10px",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    transition: "all 0.15s ease",
                  }}
                  title="Zapisz obecny zestaw 3 list jako szablon"
                >
                  <BookmarkPlus size={13} style={{ color: "#f59e0b" }} />
                  <span>Zapisz zestaw jako szablon</span>
                </button>
              )}

              {/* Load template dropdown */}
              {!disabled && (
                <div style={{ position: "relative" }}>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSingleLoadSlotIndex(null);
                      setActiveSingleLoadListId(null);
                      setIsPresetDropdownOpen(!isPresetDropdownOpen);
                    }}
                    style={{
                      background: "var(--tone-info-bg)",
                      border: "1px solid var(--tone-info-border)",
                      borderRadius: 6,
                      color: "var(--tone-info)",
                      fontSize: 11.5,
                      fontWeight: 600,
                      padding: "4px 10px",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      transition: "all 0.15s ease",
                    }}
                  >
                    <FolderOpen size={13} />
                    <span>Wczytaj zestaw list</span>
                  </button>

                  {isPresetDropdownOpen && renderPresetDropdown()}
                </div>
              )}
            </div>
          </div>

          {/* Grid of columns - kept in a single line */}
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(3, lists.length)}, minmax(0, 1fr))`, gap: 12 }}>
        {/* Render Existing Custom Lists */}
        {lists.map((list, slotIdx) => {
          const doneCount = list.items.filter((i) => i.checked).length;
          const totalCount = list.items.length;
          const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
          const isLoadSingleOpen = activeSingleLoadListId === list.id;

          return (
            <div
              key={list.id}
              style={{
                background: "var(--bg-surface)",
                border: `1px solid ${list.color}45`,
                borderRadius: 10,
                padding: "14px 16px",
                display: "flex",
                flexDirection: "column",
                gap: 10,
                position: "relative",
                boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
              }}
            >
              {/* Header row */}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: "50%",
                      background: list.color,
                      boxShadow: `0 0 10px ${list.color}aa`,
                      flexShrink: 0,
                    }}
                  />

                  {editingTitleId === list.id ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1 }}>
                      <input
                        type="text"
                        value={editingTitleText}
                        onChange={(e) => setEditingTitleText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveTitle(list.id);
                          if (e.key === "Escape") setEditingTitleId(null);
                        }}
                        autoFocus
                        style={{
                          background: "var(--bg-base)",
                          border: `1px solid ${list.color}`,
                          borderRadius: 6,
                          color: "var(--text-primary)",
                          fontSize: 13,
                          fontWeight: 700,
                          padding: "3px 8px",
                          width: "100%",
                          outline: "none",
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveTitle(list.id)}
                        style={{ background: "none", border: "none", color: "var(--tone-success)", cursor: "pointer", padding: 2 }}
                      >
                        <Check size={15} />
                      </button>
                    </div>
                  ) : (
                    <span
                      onClick={() => {
                        if (disabled) return;
                        setEditingTitleId(list.id);
                        setEditingTitleText(list.title);
                      }}
                      style={{
                        fontSize: 13,
                        fontWeight: 700,
                        color: "var(--text-primary)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        cursor: disabled ? "default" : "pointer",
                      }}
                      title={disabled ? undefined : "Kliknij, aby zmienić nazwę listy"}
                    >
                      {list.title}
                    </span>
                  )}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 5, position: "relative" }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: list.color, background: `${list.color}20`, border: `1px solid ${list.color}44`, padding: "2px 7px", borderRadius: 10 }}>
                    {doneCount}/{totalCount}
                  </span>

                  {(() => {
                    const badge = getDeadlineBadge(
                      list.startDate,
                      list.endDate,
                      totalCount > 0 ? doneCount === totalCount : Boolean(list.done)
                    );
                    if (!badge) return null;
                    return (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!disabled) setEditingDatesItemId(editingDatesItemId === list.id ? null : list.id);
                        }}
                        style={{
                          fontSize: 10,
                          fontWeight: 600,
                          color: badge.color,
                          background: badge.bg,
                          border: `1px solid ${badge.border}`,
                          padding: "2px 6px",
                          borderRadius: 8,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          whiteSpace: "nowrap",
                          cursor: disabled ? "default" : "pointer",
                        }}
                        title={`Termin listy: ${list.startDate ? `${list.startDate} — ` : ""}${list.endDate}. Kliknij, aby zmienić.`}
                      >
                        <span>{badge.icon}</span>
                        <span>{badge.label}</span>
                      </span>
                    );
                  })()}

                  {!disabled && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingDatesItemId(editingDatesItemId === list.id ? null : list.id);
                      }}
                      style={{
                        background: editingDatesItemId === list.id ? "rgba(59, 130, 246, 0.2)" : "none",
                        border: "none",
                        color: list.endDate ? "#60a5fa" : "var(--text-muted)",
                        cursor: "pointer",
                        padding: 3,
                        borderRadius: 4,
                        display: "flex",
                      }}
                      title="Ustaw datę rozpoczęcia i termin zakończenia listy"
                    >
                      <Calendar size={14} />
                    </button>
                  )}

                  {editingDatesItemId === list.id && (
                    <ItemDatePickerPopover
                      item={{ id: list.id, label: list.title, checked: false, startDate: list.startDate, endDate: list.endDate }}
                      onSave={(start, end) => handleSaveListDates(list.id, start, end)}
                      onClose={() => setEditingDatesItemId(null)}
                    />
                  )}

                  {!disabled && (
                    <>
                      {/* Save single list as template button */}
                      <button
                        type="button"
                        onClick={() => {
                          setSavingSingleList(list);
                          setSingleTemplateName(list.title);
                        }}
                        style={{ background: "none", border: "none", color: "#f59e0b", cursor: "pointer", padding: 3, borderRadius: 4, display: "flex" }}
                        title="Zapisz tę pojedynczą listę jako szablon"
                      >
                        <BookmarkPlus size={14} />
                      </button>

                      {/* Load single list template to this slot */}
                      <div style={{ position: "relative" }}>
                        <button
                          type="button"
                          onClick={() => setActiveSingleLoadListId(isLoadSingleOpen ? null : list.id)}
                          style={{ background: "none", border: "none", color: "var(--tone-info)", cursor: "pointer", padding: 3, borderRadius: 4, display: "flex" }}
                          title="Wczytaj szablon do tej kolumny"
                        >
                          <FolderOpen size={14} />
                        </button>

                        {isLoadSingleOpen &&
                          renderSingleTemplateDropdown(slotIdx, `Szablony dla kolumny ${slotIdx + 1}`)}
                      </div>



                      <button
                        type="button"
                        onClick={() => setDeletingList({ id: list.id, title: list.title })}
                        style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", padding: 3, borderRadius: 4, display: "flex" }}
                        title="Usuń całą listę"
                        onMouseEnter={(e) => (e.currentTarget.style.color = "#f85149")}
                        onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
                      >
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Progress bar */}
              <div style={{ width: "100%", height: 6, background: "var(--bg-progress-track)", borderRadius: 4, overflow: "hidden", marginTop: 2 }}>
                <div style={{ width: `${pct}%`, height: "100%", background: list.color, borderRadius: 4, boxShadow: `0 0 8px ${list.color}88`, transition: "width 0.25s ease-out" }} />
              </div>

              {/* Items list */}
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4, flex: 1 }}>
                {list.items.map((item) => {
                  const level = item.level ?? 0;
                  const indentPx = level * 18;

                  return (
                    <div
                      key={item.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        padding: "7px 10px",
                        marginLeft: indentPx,
                        borderRadius: 6,
                        background: item.checked
                          ? "rgba(63,185,80,0.06)"
                          : level > 0
                            ? "rgba(255,255,255,0.03)"
                            : "rgba(255,255,255,0.02)",
                        border: item.checked
                          ? "1px solid rgba(63,185,80,0.18)"
                          : "1px solid rgba(255,255,255,0.04)",
                        borderLeft: level > 0
                          ? `3px solid ${list.color}cc`
                          : item.checked
                            ? "1px solid rgba(63,185,80,0.18)"
                            : "1px solid rgba(255,255,255,0.04)",
                        transition: "all 0.15s ease",
                      }}
                      onMouseEnter={(e) => {
                        if (!item.checked) e.currentTarget.style.background = "var(--overlay-subtle)";
                      }}
                      onMouseLeave={(e) => {
                        if (!item.checked)
                          e.currentTarget.style.background = level > 0 ? "var(--overlay-subtle)" : "var(--overlay-subtle)";
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleItem(list.id, item.id)}
                        disabled={disabled}
                        style={{
                          background: "none",
                          border: "none",
                          cursor: disabled ? "default" : "pointer",
                          padding: 0,
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          color: item.checked ? "#3fb950" : level > 0 ? list.color : "var(--text-muted)",
                          textAlign: "left",
                          flex: 1,
                        }}
                      >
                        {level > 0 && (
                          <span
                            style={{
                              color: list.color,
                              fontSize: 11,
                              fontWeight: 700,
                              flexShrink: 0,
                              opacity: 0.85,
                              marginRight: -2,
                            }}
                            title={`Podzadanie (Poziom ${level})`}
                          >
                            ↳
                          </span>
                        )}
                        {item.checked ? <CheckSquare size={17} style={{ flexShrink: 0 }} /> : <Square size={17} style={{ flexShrink: 0 }} />}
                        <span
                          style={{
                            fontSize: 13,
                            fontWeight: item.checked ? 400 : level > 0 ? 500 : 600,
                            color: item.checked ? "var(--text-muted)" : "var(--text-primary)",
                            textDecoration: item.checked ? "line-through" : "none",
                            lineHeight: 1.4,
                          }}
                        >
                          {item.label}
                        </span>
                      </button>

                      {/* Deadline status badge & Calendar picker trigger */}
                      <div style={{ display: "flex", alignItems: "center", gap: 5, position: "relative" }}>
                        {(() => {
                          const badge = getDeadlineBadge(item.startDate, item.endDate, item.checked);
                          if (!badge) return null;
                          return (
                            <span
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!disabled) setEditingDatesItemId(editingDatesItemId === item.id ? null : item.id);
                              }}
                              style={{
                                fontSize: 10,
                                fontWeight: 600,
                                color: badge.color,
                                background: badge.bg,
                                border: `1px solid ${badge.border}`,
                                padding: "2px 6px",
                                borderRadius: 8,
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                whiteSpace: "nowrap",
                                cursor: disabled ? "default" : "pointer",
                              }}
                              title={`Termin: ${item.startDate ? `${item.startDate} — ` : ""}${item.endDate}. Kliknij, aby zmienić.`}
                            >
                              <span>{badge.icon}</span>
                              <span>{badge.label}</span>
                            </span>
                          );
                        })()}

                        {!disabled && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingDatesItemId(editingDatesItemId === item.id ? null : item.id);
                            }}
                            style={{
                              background: editingDatesItemId === item.id ? "rgba(59, 130, 246, 0.2)" : "none",
                              border: "none",
                              color: item.endDate ? "#60a5fa" : "var(--text-faint)",
                              cursor: "pointer",
                              padding: 3,
                              borderRadius: 4,
                              display: "flex",
                            }}
                            title="Ustaw datę rozpoczęcia i termin zakończenia"
                          >
                            <Calendar size={14} />
                          </button>
                        )}

                        {editingDatesItemId === item.id && (
                          <ItemDatePickerPopover
                            item={item}
                            onSave={(start, end) => handleSaveItemDates(list.id, item.id, start, end)}
                            onClose={() => setEditingDatesItemId(null)}
                          />
                        )}

                        {!disabled && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(list.id, item.id)}
                            style={{ background: "none", border: "none", color: "var(--text-faint)", cursor: "pointer", padding: 3, borderRadius: 4, display: "flex" }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.color = "#f85149";
                              e.currentTarget.style.background = "rgba(248, 81, 73, 0.15)";
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.color = "var(--text-faint)";
                              e.currentTarget.style.background = "transparent";
                            }}
                            title="Usuń punkt"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>

                    </div>
                  );
                })}
              </div>


              {/* Add item input */}
              {!disabled && (
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 8 }}>
                  <input
                    type="text"
                    value={newItemText[list.id] || ""}
                    onChange={(e) => setNewItemText({ ...newItemText, [list.id]: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleAddItem(list.id);
                    }}
                    placeholder="+ Dodaj punkt…"
                    style={{
                      background: "var(--bg-base)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: 6,
                      padding: "6px 10px",
                      fontSize: 12,
                      color: "var(--text-primary)",
                      flex: 1,
                      outline: "none",
                      transition: "border-color 0.15s ease",
                    }}
                    onFocus={(e) => (e.target.style.borderColor = list.color)}
                    onBlur={(e) => (e.target.style.borderColor = "var(--border-subtle)")}
                  />
                  {newItemText[list.id]?.trim() && (
                    <button
                      type="button"
                      onClick={() => handleAddItem(list.id)}
                      style={{
                        background: list.color,
                        border: "none",
                        borderRadius: 6,
                        color: "#fff",
                        fontSize: 12,
                        fontWeight: 600,
                        padding: "6px 12px",
                        cursor: "pointer",
                        transition: "opacity 0.15s ease",
                      }}
                    >
                      Dodaj
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Render Placeholders for remaining slots up to 3 */}
        {Array.from({ length: remainingSlots }).map((_, idx) => {
          const slotIndex = lists.length + idx;

          if (isAddingList && idx === 0) {
            return (
              <div
                key={`adding_slot_${idx}`}
                style={{
                  background: "var(--bg-surface)",
                  border: "1px solid #3b82f6",
                  borderRadius: 10,
                  padding: "14px 16px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)" }}>Nowa lista checkboxów</div>
                <input
                  type="text"
                  value={newListTitle}
                  onChange={(e) => setNewListTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCreateList();
                    if (e.key === "Escape") setIsAddingList(false);
                  }}
                  placeholder="Nazwa listy (np. Pomiary, Dokumentacja)…"
                  autoFocus
                  style={{
                    background: "var(--bg-base)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 6,
                    padding: "6px 10px",
                    fontSize: 12,
                    color: "var(--text-primary)",
                    outline: "none",
                  }}
                />

                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Kolor:</span>
                  <div style={{ display: "flex", gap: 6 }}>
                    {COLOR_PALETTE.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setNewListColor(c.hex)}
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: "50%",
                          background: c.hex,
                          border: "none",
                          outline: newListColor === c.hex ? "2px solid var(--text-primary)" : "none",
                          outlineOffset: 1,
                          cursor: "pointer",
                        }}
                      />
                    ))}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={handleCreateList}
                    style={{
                      background: "#3b82f6",
                      border: "none",
                      borderRadius: 6,
                      color: "#fff",
                      fontSize: 12,
                      fontWeight: 600,
                      padding: "6px 14px",
                      cursor: "pointer",
                    }}
                  >
                    Stwórz listę
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddingList(false)}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: "var(--text-muted)",
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    Anuluj
                  </button>
                </div>
              </div>
            );
          }

          const isLoadSingleSlotOpen = activeSingleLoadSlotIndex === slotIndex;

          return (
            <div
              key={`empty_slot_${slotIndex}`}
              style={{
                background: "var(--bg-nested)",
                border: "1.5px dashed var(--border-dashed)",
                borderRadius: 10,
                padding: "24px 16px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 12,
                position: "relative",
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", letterSpacing: "0.5px" }}>
                PUSTY SLOT {slotIndex + 1}/3
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                <button
                  type="button"
                  onClick={() => {
                    if (disabled) return;
                    setIsAddingList(true);
                    setNewListTitle("");
                  }}
                  style={{
                    background: "var(--tone-info-bg)",
                    border: "1px solid var(--tone-info-border)",
                    borderRadius: 6,
                    color: "var(--tone-info)",
                    fontSize: 12,
                    fontWeight: 600,
                    padding: "6px 12px",
                    cursor: disabled ? "default" : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <Plus size={14} />
                  <span>Nowa lista</span>
                </button>

                <div style={{ position: "relative" }}>
                  <button
                    type="button"
                    onClick={() => {
                      if (disabled) return;
                      setActiveSingleLoadSlotIndex(isLoadSingleSlotOpen ? null : slotIndex);
                    }}
                    style={{
                      background: "var(--tone-danger-bg)",
                      border: "1px solid var(--tone-danger-border)",
                      borderRadius: 6,
                      color: "var(--tone-danger)",
                      fontSize: 12,
                      fontWeight: 600,
                      padding: "6px 12px",
                      cursor: disabled ? "default" : "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <FolderOpen size={14} />
                    <span>Wczytaj szablon</span>
                  </button>

                  {isLoadSingleSlotOpen &&
                    renderSingleTemplateDropdown(slotIndex, `Szablony dla slotu ${slotIndex + 1}`)}
                </div>
              </div>
            </div>
          );
        })}
          </div>
        </div>
      )}

      {/* Save Full Set Template Modal */}
      {isSaveTemplateModalOpen && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "var(--backdrop-modal)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
          }}
          onClick={() => setIsSaveTemplateModalOpen(false)}
        >
          <div
            style={{
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              padding: 16,
              width: 340,
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)" }}>Zapisz obecne 3 listy jako zestaw szablonów</div>
            <input
              type="text"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder="Wpisz nazwę szablonu (np. Montaż Rolet Zestaw)..."
              autoFocus
              style={{
                background: "var(--bg-base)",
                border: "1px solid var(--border-subtle)",
                borderRadius: 4,
                padding: "6px 10px",
                fontSize: 12,
                color: "var(--text-primary)",
                outline: "none",
              }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
              <button
                type="button"
                onClick={() => setIsSaveTemplateModalOpen(false)}
                style={{ background: "transparent", border: "none", color: "var(--text-muted)", fontSize: 11, cursor: "pointer" }}
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => void handleSaveAsTemplate()}
                style={{
                  background: "#3b82f6",
                  border: "none",
                  borderRadius: 4,
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 600,
                  padding: "5px 12px",
                  cursor: "pointer",
                }}
              >
                Zapisz Zestaw
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Save Single Column Template Modal */}
      {savingSingleList && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "var(--backdrop-modal)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
          }}
          onClick={() => setSavingSingleList(null)}
        >
          <div
            style={{
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              padding: 16,
              width: 340,
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)" }}>
              Zapisz listę „{savingSingleList.title}” jako szablon
            </div>
            <input
              type="text"
              value={singleTemplateName}
              onChange={(e) => setSingleTemplateName(e.target.value)}
              placeholder="Nazwa szablonu (np. Kontrola Pomiary)..."
              autoFocus
              style={{
                background: "var(--bg-base)",
                border: "1px solid var(--border-subtle)",
                borderRadius: 4,
                padding: "6px 10px",
                fontSize: 12,
                color: "var(--text-primary)",
                outline: "none",
              }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
              <button
                type="button"
                onClick={() => setSavingSingleList(null)}
                style={{ background: "transparent", border: "none", color: "var(--text-muted)", fontSize: 11, cursor: "pointer" }}
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => void handleSaveSingleAsTemplate()}
                style={{
                  background: "#f59e0b",
                  border: "none",
                  borderRadius: 4,
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "5px 12px",
                  cursor: "pointer",
                }}
              >
                Zapisz Szablon Listy
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Conflict Modal: "Potykacz przy konflikcie" (Replace vs Append) */}
      {conflictState && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.75)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
          }}
          onClick={() => setConflictState(null)}
        >
          <div
            style={{
              background: "var(--bg-surface)",
              border: "1px solid rgba(245, 158, 11, 0.4)",
              borderRadius: 8,
              padding: 20,
              width: 420,
              display: "flex",
              flexDirection: "column",
              gap: 14,
              boxShadow: "0 16px 40px rgba(0,0,0,0.7)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#f59e0b", fontSize: 14, fontWeight: 700 }}>
              <AlertTriangle size={18} />
              <span>Wczytanie szablonu do zajętego slotu</span>
            </div>
            <div style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.5 }}>
              Slot {conflictState.targetSlotIndex + 1} zawiera już listę <strong style={{ color: "var(--text-primary)" }}>„{lists[conflictState.targetSlotIndex]?.title}”</strong> z {lists[conflictState.targetSlotIndex]?.items.length} punktami.
              <br />
              Wybierz, w jaki sposób chcesz wczytać szablon <strong style={{ color: "var(--text-primary)" }}>„{conflictState.incomingList.title}”</strong>:
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
              <button
                type="button"
                onClick={() => {
                  applySingleTemplateToSlot(conflictState.targetSlotIndex, conflictState.incomingList, "replace");
                  setConflictState(null);
                }}
                style={{
                  background: "#da3633",
                  border: "none",
                  borderRadius: 6,
                  color: "#fff",
                  fontSize: 12,
                  fontWeight: 700,
                  padding: "8px 12px",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                Zastąp obecną listę
              </button>

              <button
                type="button"
                onClick={() => {
                  applySingleTemplateToSlot(conflictState.targetSlotIndex, conflictState.incomingList, "append");
                  setConflictState(null);
                }}
                style={{
                  background: "#238636",
                  border: "none",
                  borderRadius: 6,
                  color: "#fff",
                  fontSize: 12,
                  fontWeight: 700,
                  padding: "8px 12px",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                Dołącz punkty na koniec
              </button>

              <button
                type="button"
                onClick={() => setConflictState(null)}
                style={{
                  background: "transparent",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 6,
                  color: "var(--text-muted)",
                  fontSize: 12,
                  fontWeight: 600,
                  padding: "6px 12px",
                  cursor: "pointer",
                  textAlign: "center",
                }}
              >
                Anuluj
              </button>
            </div>
          </div>
        </div>
      )}


      {/* Potykacz: Confirmation modal for deleting a template */}
      {deletingTemplate && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.7)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
          }}
          onClick={() => setDeletingTemplate(null)}
        >
          <div
            style={{
              background: "var(--bg-surface)",
              border: "1px solid rgba(248, 81, 73, 0.4)",
              borderRadius: 8,
              padding: 18,
              width: 360,
              display: "flex",
              flexDirection: "column",
              gap: 12,
              boxShadow: "0 12px 32px rgba(0,0,0,0.6)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--tone-danger)", fontSize: 14, fontWeight: 700 }}>
              <AlertTriangle size={18} />
              <span>Usunięcie szablonu</span>
            </div>
            <div style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.5 }}>
              Czy na pewno chcesz usunąć szablon <strong style={{ color: "var(--text-primary)" }}>„{deletingTemplate.name}”</strong>? Operacji tej nie można cofnąć.
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
              <button
                type="button"
                onClick={() => setDeletingTemplate(null)}
                style={{
                  background: "transparent",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 5,
                  color: "var(--text-muted)",
                  fontSize: 11,
                  fontWeight: 600,
                  padding: "6px 12px",
                  cursor: "pointer",
                }}
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => void confirmDeleteTemplate()}
                style={{
                  background: "#da3633",
                  border: "none",
                  borderRadius: 5,
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "6px 14px",
                  cursor: "pointer",
                }}
              >
                Tak, usuń szablon
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Potykacz: Confirmation modal for deleting a custom list */}
      {deletingList && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.7)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
          }}
          onClick={() => setDeletingList(null)}
        >
          <div
            style={{
              background: "var(--bg-surface)",
              border: "1px solid rgba(248, 81, 73, 0.4)",
              borderRadius: 8,
              padding: 18,
              width: 360,
              display: "flex",
              flexDirection: "column",
              gap: 12,
              boxShadow: "0 12px 32px rgba(0,0,0,0.6)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--tone-danger)", fontSize: 14, fontWeight: 700 }}>
              <AlertTriangle size={18} />
              <span>Usunięcie listy</span>
            </div>
            <div style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.5 }}>
              Czy na pewno chcesz usunąć całą listę <strong style={{ color: "var(--text-primary)" }}>„{deletingList.title}”</strong> wraz ze wszystkimi punktami?
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
              <button
                type="button"
                onClick={() => setDeletingList(null)}
                style={{
                  background: "transparent",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 5,
                  color: "var(--text-muted)",
                  fontSize: 11,
                  fontWeight: 600,
                  padding: "6px 12px",
                  cursor: "pointer",
                }}
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={confirmRemoveList}
                style={{
                  background: "#da3633",
                  border: "none",
                  borderRadius: 5,
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "6px 14px",
                  cursor: "pointer",
                }}
              >
                Tak, usuń listę
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ItemDatePickerPopover({
  item,
  onSave,
  onClose,
}: {
  item: ChecklistItem;
  onSave: (startDate?: string, endDate?: string) => void;
  onClose: () => void;
}) {
  const [start, setStart] = useState(item.startDate || "");
  const [end, setEnd] = useState(item.endDate || "");

  const todayStr = new Date().toISOString().split("T")[0];

  const applyPreset = (days: number) => {
    const s = start || todayStr;
    const startDateObj = new Date(s + "T00:00:00");
    startDateObj.setDate(startDateObj.getDate() + days);
    const e = startDateObj.toISOString().split("T")[0];
    setStart(s);
    setEnd(e);
  };

  const handleSave = () => {
    if (start && end && start > end) {
      toast.error("Data rozpoczęcia nie może być późniejsza niż data zakończenia");
      return;
    }
    onSave(start, end);
  };

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        position: "absolute",
        top: "100%",
        right: 0,
        marginTop: 4,
        zIndex: 9999,
        background: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
        borderRadius: 8,
        padding: "12px 14px",
        boxShadow: "0 12px 32px rgba(0,0,0,0.75)",
        width: 240,
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-secondary)", borderBottom: "1px solid var(--overlay-border)", paddingBottom: 6, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span>Ustaw daty zadania</span>
        <button
          type="button"
          onClick={onClose}
          style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", padding: 2 }}
        >
          <X size={14} />
        </button>
      </div>

      <div>
        <label style={{ fontSize: 10, color: "var(--text-muted)", display: "block", marginBottom: 3, fontWeight: 600 }}>Data rozpoczęcia</label>
        <input
          type="date"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          onClick={(e) => {
            e.stopPropagation();
            try { (e.currentTarget as any).showPicker?.(); } catch {}
          }}
          onFocus={(e) => {
            try { (e.currentTarget as any).showPicker?.(); } catch {}
          }}
          style={{
            width: "100%",
            background: "var(--bg-base)",
            border: "1px solid var(--border-subtle)",
            borderRadius: 6,
            color: "var(--text-primary)",
            fontSize: 11,
            padding: "5px 8px",
            outline: "none",
            cursor: "pointer",
          }}
        />
      </div>

      <div>
        <label style={{ fontSize: 10, color: "var(--text-muted)", display: "block", marginBottom: 3, fontWeight: 600 }}>Data zakończenia (Termin)</label>
        <input
          type="date"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
          onClick={(e) => {
            e.stopPropagation();
            try { (e.currentTarget as any).showPicker?.(); } catch {}
          }}
          onFocus={(e) => {
            try { (e.currentTarget as any).showPicker?.(); } catch {}
          }}
          style={{
            width: "100%",
            background: "var(--bg-base)",
            border: "1px solid var(--border-subtle)",
            borderRadius: 6,
            color: "var(--text-primary)",
            fontSize: 11,
            padding: "5px 8px",
            outline: "none",
            cursor: "pointer",
          }}
        />
      </div>

      {/* Szybki wybór okresu */}
      <div>
        <div style={{ fontSize: 9, color: "var(--text-muted)", marginBottom: 4, fontWeight: 600, textTransform: "uppercase" }}>Szybki wybór:</div>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => { setStart(todayStr); setEnd(todayStr); }}
            style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 4, color: "var(--text-secondary)", fontSize: 10, padding: "2px 6px", cursor: "pointer" }}
          >
            Dziś
          </button>
          <button
            type="button"
            onClick={() => applyPreset(3)}
            style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 4, color: "var(--text-secondary)", fontSize: 10, padding: "2px 6px", cursor: "pointer" }}
          >
            +3 dni
          </button>
          <button
            type="button"
            onClick={() => applyPreset(7)}
            style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 4, color: "var(--text-secondary)", fontSize: 10, padding: "2px 6px", cursor: "pointer" }}
          >
            +7 dni
          </button>
          <button
            type="button"
            onClick={() => applyPreset(14)}
            style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 4, color: "var(--text-secondary)", fontSize: 10, padding: "2px 6px", cursor: "pointer" }}
          >
            +14 dni
          </button>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginTop: 4, paddingTop: 6, borderTop: "1px solid var(--overlay-border)" }}>
        <button
          type="button"
          onClick={() => {
            setStart("");
            setEnd("");
            onSave("", "");
          }}
          style={{
            background: "none",
            border: "none",
            color: "var(--tone-danger)",
            fontSize: 10,
            fontWeight: 600,
            cursor: "pointer",
            padding: "2px 4px",
          }}
        >
          Wyczyść
        </button>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "var(--overlay-subtle)",
              border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: 4,
              color: "var(--text-secondary)",
              fontSize: 11,
              padding: "4px 8px",
              cursor: "pointer",
            }}
          >
            Anuluj
          </button>
          <button
            type="button"
            onClick={handleSave}
            style={{
              background: "#238636",
              border: "none",
              borderRadius: 4,
              color: "#ffffff",
              fontSize: 11,
              fontWeight: 600,
              padding: "4px 12px",
              cursor: "pointer",
            }}
          >
            Zapisz
          </button>
        </div>
      </div>
    </div>
  );
}

