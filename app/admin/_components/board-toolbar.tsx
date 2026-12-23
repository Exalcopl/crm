"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Archive,
  Check,
  ChevronDown,
  Columns3,
  List,
  Plus,
  Tag,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { getProjectTypeStyle } from "../_lib/quotes";
import { getInitials, getUserColor } from "../_lib/users";
import type { ProjectTypeFilter } from "./project-type-filter";

export type BoardViewMode = "kanban" | "lista";

export type BoardToolbarUser = {
  _id: string;
  name?: string | null;
  email?: string | null;
};

export interface BoardToolbarProps {
  projectTypes: Array<{ name: string; color: string }>;
  selectedCategory: ProjectTypeFilter;
  categoryCounts: Record<string, number>;
  onCategoryChange: (value: ProjectTypeFilter) => void;

  users: BoardToolbarUser[];
  selectedUserIds: string[];
  currentUserId?: string;
  onToggleUser: (userId: string) => void;
  onClearUsers: () => void;
  maxUserSelection?: number;

  filteredCount: number;
  totalCount: number;
  itemLabelSingular: string;
  itemLabelPluralFew: string;
  itemLabelPluralMany: string;

  view: BoardViewMode;
  onViewChange: (view: BoardViewMode) => void;
  extraActions?: ReactNode;
  newActionLabel: string;
  onNewAction: () => void;
  onArchive: () => void;
}

function formatPolishCount(
  count: number,
  singular: string,
  pluralFew: string,
  pluralMany: string,
): string {
  if (count === 1) return `${count} ${singular}`;
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) {
    return `${count} ${pluralFew}`;
  }
  return `${count} ${pluralMany}`;
}

export function BoardToolbar({
  projectTypes,
  selectedCategory,
  categoryCounts,
  onCategoryChange,
  users,
  selectedUserIds,
  currentUserId,
  onToggleUser,
  onClearUsers,
  maxUserSelection = 4,
  filteredCount,
  totalCount,
  itemLabelSingular,
  itemLabelPluralFew,
  itemLabelPluralMany,
  view,
  onViewChange,
  extraActions,
  newActionLabel,
  onNewAction,
  onArchive,
}: BoardToolbarProps) {
  const [openPopover, setOpenPopover] = useState<"category" | "users" | null>(null);
  const filtersRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openPopover) return;

    function handlePointerDown(e: PointerEvent) {
      if (filtersRef.current && !filtersRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpenPopover(null);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openPopover]);

  const isCategoryFiltered = selectedCategory !== "Wszystkie";
  const selectedCategoryStyle = isCategoryFiltered
    ? getProjectTypeStyle(projectTypes, selectedCategory)
    : null;

  const selectedUsersCount = selectedUserIds.length;
  const isUserFiltered = selectedUsersCount > 0;
  const hasAnyFilter = isCategoryFiltered || isUserFiltered;

  const singleSelectedUser =
    selectedUsersCount === 1
      ? users.find((u) => u._id === selectedUserIds[0])
      : undefined;
  const singleSelectedUserIsMe =
    singleSelectedUser !== undefined && singleSelectedUser._id === currentUserId;
  const singleSelectedUserLabel = singleSelectedUser
    ? singleSelectedUserIsMe
      ? "Moje"
      : singleSelectedUser.name || singleSelectedUser.email || "Użytkownik"
    : null;
  const singleSelectedUserColor =
    selectedUsersCount === 1 ? getUserColor(selectedUserIds[0]) : undefined;

  const handleClearAll = () => {
    onCategoryChange("Wszystkie");
    onClearUsers();
    setOpenPopover(null);
  };

  return (
    <div className="board-toolbar" role="toolbar" aria-label="Filtry i akcje tablicy">
      <div className="board-toolbar-left" ref={filtersRef}>
        {/* Category filter dropdown */}
        <div className="board-filter-anchor">
          <button
            type="button"
            className={`board-filter-trigger${isCategoryFiltered ? " is-active" : ""}${
              openPopover === "category" ? " is-open" : ""
            }`}
            style={
              isCategoryFiltered && selectedCategoryStyle
                ? {
                    background: selectedCategoryStyle.bg,
                    borderColor: selectedCategoryStyle.border,
                  }
                : undefined
            }
            aria-haspopup="listbox"
            aria-expanded={openPopover === "category"}
            onClick={() =>
              setOpenPopover((prev) => (prev === "category" ? null : "category"))
            }
          >
            {isCategoryFiltered ? (
              <>
                <span
                  className="board-filter-dot"
                  style={{
                    backgroundColor:
                      selectedCategoryStyle?.fg ?? "var(--accent-primary)",
                  }}
                />
                <span className="board-filter-value">{selectedCategory}</span>
                <span className="board-filter-count-pill">
                  {categoryCounts[selectedCategory] ?? 0}
                </span>
              </>
            ) : (
              <>
                <Tag size={13} className="board-filter-icon" />
                <span>Kategoria</span>
              </>
            )}
            <ChevronDown
              size={13}
              className={`board-filter-chevron${
                openPopover === "category" ? " is-open" : ""
              }`}
            />
          </button>

          {openPopover === "category" && (
            <div
              className="board-filter-popover"
              role="listbox"
              aria-label="Filtruj według kategorii"
            >
              <div className="board-filter-popover-header">
                <span>Kategoria</span>
                {isCategoryFiltered && (
                  <button
                    type="button"
                    className="board-filter-popover-reset"
                    onClick={() => {
                      onCategoryChange("Wszystkie");
                      setOpenPopover(null);
                    }}
                  >
                    Wszystkie
                  </button>
                )}
              </div>

              <div className="board-filter-popover-list">
                <button
                  type="button"
                  role="option"
                  aria-selected={!isCategoryFiltered}
                  className={`board-filter-option${!isCategoryFiltered ? " is-selected" : ""}`}
                  onClick={() => {
                    onCategoryChange("Wszystkie");
                    setOpenPopover(null);
                  }}
                >
                  <span
                    className="board-filter-dot"
                    style={{ backgroundColor: "var(--text-primary)" }}
                  />
                  <span className="board-filter-option-label">Wszystkie</span>
                  <span className="board-filter-option-count">
                    {categoryCounts["Wszystkie"] ?? totalCount}
                  </span>
                  <span className="board-filter-option-check" aria-hidden>
                    {!isCategoryFiltered && <Check size={13} />}
                  </span>
                </button>

                {projectTypes.length > 0 && (
                  <div className="board-filter-popover-divider" />
                )}

                {projectTypes.map((type) => {
                  const active = selectedCategory === type.name;
                  const typeStyle = getProjectTypeStyle(projectTypes, type.name);
                  const count = categoryCounts[type.name] ?? 0;

                  return (
                    <button
                      key={type.name}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`board-filter-option${active ? " is-selected" : ""}${
                        count === 0 && !active ? " is-empty" : ""
                      }`}
                      onClick={() => {
                        onCategoryChange(type.name);
                        setOpenPopover(null);
                      }}
                    >
                      <span
                        className="board-filter-dot"
                        style={{ backgroundColor: typeStyle.fg }}
                      />
                      <span className="board-filter-option-label">{type.name}</span>
                      <span className="board-filter-option-count">{count}</span>
                      <span className="board-filter-option-check" aria-hidden>
                        {active && <Check size={13} />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Assignee filter dropdown */}
        {users.length > 0 && (
          <div className="board-filter-anchor">
            <button
              type="button"
              className={`board-filter-trigger${isUserFiltered ? " is-active" : ""}${
                openPopover === "users" ? " is-open" : ""
              }`}
              style={
                selectedUsersCount === 1 && singleSelectedUserColor
                  ? {
                      borderColor: `${singleSelectedUserColor}88`,
                      background: `${singleSelectedUserColor}1a`,
                    }
                  : undefined
              }
              aria-haspopup="listbox"
              aria-expanded={openPopover === "users"}
              onClick={() =>
                setOpenPopover((prev) => (prev === "users" ? null : "users"))
              }
            >
              {selectedUsersCount === 0 ? (
                <>
                  <Users size={13} className="board-filter-icon" />
                  <span>Osoby</span>
                </>
              ) : selectedUsersCount === 1 && singleSelectedUserLabel ? (
                <>
                  <span
                    className="board-filter-dot"
                    style={{ backgroundColor: singleSelectedUserColor }}
                  />
                  <span className="board-filter-value">
                    {singleSelectedUserLabel}
                  </span>
                </>
              ) : (
                <>
                  <span className="board-filter-dots-stack" aria-hidden>
                    {selectedUserIds.slice(0, 3).map((uid) => (
                      <span
                        key={uid}
                        className="board-filter-dot"
                        style={{ backgroundColor: getUserColor(uid) }}
                      />
                    ))}
                  </span>
                  <span>Osoby</span>
                  <span className="board-filter-count-pill">
                    {selectedUsersCount}
                  </span>
                </>
              )}
              <ChevronDown
                size={13}
                className={`board-filter-chevron${
                  openPopover === "users" ? " is-open" : ""
                }`}
              />
            </button>

            {openPopover === "users" && (
              <div
                className="board-filter-popover"
                role="listbox"
                aria-multiselectable="true"
                aria-label="Filtruj przypisane osoby"
              >
                <div className="board-filter-popover-header">
                  <span>Przypisane osoby</span>
                  {isUserFiltered && (
                    <button
                      type="button"
                      className="board-filter-popover-reset"
                      onClick={onClearUsers}
                    >
                      Wyczyść
                    </button>
                  )}
                </div>

                <div className="board-filter-popover-list">
                  <button
                    type="button"
                    role="option"
                    aria-selected={!isUserFiltered}
                    className={`board-filter-option${!isUserFiltered ? " is-selected" : ""}`}
                    onClick={() => {
                      onClearUsers();
                      setOpenPopover(null);
                    }}
                  >
                    <span
                      className="board-filter-dot"
                      style={{ backgroundColor: "var(--text-primary)" }}
                    />
                    <span className="board-filter-option-label">Wszystkie</span>
                    <span className="board-filter-option-check" aria-hidden>
                      {!isUserFiltered && <Check size={13} />}
                    </span>
                  </button>

                  <div className="board-filter-popover-divider" />

                  {users.map((u) => {
                    const isSelected = selectedUserIds.includes(u._id);
                    const color = getUserColor(u._id);
                    const isMe = u._id === currentUserId;
                    const displayName = isMe
                      ? "Moje"
                      : u.name || u.email || "Użytkownik";
                    const initials = getInitials(u.name, u.email);

                    return (
                      <button
                        key={u._id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        className={`board-filter-option${isSelected ? " is-selected" : ""}`}
                        onClick={() => {
                          if (
                            !isSelected &&
                            selectedUserIds.length >= maxUserSelection &&
                            !isMe
                          ) {
                            toast.warning(
                              `Możesz wybrać maksymalnie ${maxUserSelection} elementów`,
                            );
                            return;
                          }
                          onToggleUser(u._id);
                        }}
                      >
                        <span
                          className="board-filter-user-avatar"
                          style={{
                            borderColor: color,
                            backgroundColor: `${color}22`,
                            color: "var(--text-primary)",
                          }}
                        >
                          {initials}
                        </span>
                        <span className="board-filter-option-label">
                          {displayName}
                          {isMe && u.name && (
                            <span className="board-filter-option-sub">
                              ({u.name})
                            </span>
                          )}
                        </span>
                        <span className="board-filter-option-check" aria-hidden>
                          {isSelected && <Check size={13} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Active filter summary & quick reset */}
        {hasAnyFilter ? (
          <div className="board-toolbar-filter-meta">
            <span className="board-toolbar-summary">
              <strong>{filteredCount}</strong> z {totalCount}
            </span>
            <button
              type="button"
              className="board-toolbar-clear-btn"
              onClick={handleClearAll}
              title="Wyczyść wszystkie filtry"
            >
              <X size={12} />
              <span>Wyczyść</span>
            </button>
          </div>
        ) : (
          <span className="board-toolbar-summary">
            {formatPolishCount(
              totalCount,
              itemLabelSingular,
              itemLabelPluralFew,
              itemLabelPluralMany,
            )}
          </span>
        )}
      </div>

      <div className="board-toolbar-right">
        {extraActions}

        <div className="board-view-toggle" role="group" aria-label="Tryb widoku">
          <button
            type="button"
            className={view === "kanban" ? "active" : ""}
            aria-pressed={view === "kanban"}
            onClick={() => onViewChange("kanban")}
          >
            <Columns3 size={13} />
            <span>Kanban</span>
          </button>
          <button
            type="button"
            className={view === "lista" ? "active" : ""}
            aria-pressed={view === "lista"}
            onClick={() => onViewChange("lista")}
          >
            <List size={13} />
            <span>Lista</span>
          </button>
        </div>

        <div className="board-toolbar-divider" aria-hidden />

        <button
          type="button"
          className="board-action-btn"
          onClick={onArchive}
          title="Otwórz archiwum"
        >
          <Archive size={14} />
          <span>Archiwum</span>
        </button>

        <button
          type="button"
          className="board-cta-btn"
          onClick={onNewAction}
        >
          <Plus size={14} strokeWidth={2.3} />
          <span>{newActionLabel}</span>
        </button>
      </div>
    </div>
  );
}
