"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Check, ChevronDown, ExternalLink, Tag, X } from "lucide-react";

export interface SelectedOrderCategory {
  id: Id<"orderCategories"> | null;
  name: string;
  color?: string;
  supplierIds?: Id<"suppliers">[];
}

export interface OrderCategoryComboboxProps {
  value: string;
  selectedCategoryId: Id<"orderCategories"> | null;
  onSelect: (selection: SelectedOrderCategory) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  style?: React.CSSProperties;
}

export function OrderCategoryCombobox({
  value,
  selectedCategoryId,
  onSelect,
  placeholder = "Wybierz kategorię zamówienia...",
  required = false,
  disabled = false,
  autoFocus = false,
  style,
}: OrderCategoryComboboxProps) {
  const categories = useQuery(api.orderCategories.list, {});
  const [open, setOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const query = value.trim().toLowerCase();

  const selectedCat = useMemo(
    () => (categories ?? []).find((c) => c._id === selectedCategoryId) ?? null,
    [categories, selectedCategoryId]
  );

  const filtered = useMemo(() => {
    const list = categories ?? [];
    if (!query) return list;
    return list.filter((c) => c.name.toLowerCase().includes(query));
  }, [categories, query]);

  const hasExactMatch = useMemo(() => {
    if (!query) return true;
    return (categories ?? []).some((c) => c.name.trim().toLowerCase() === query);
  }, [categories, query]);

  useEffect(() => {
    setHighlightedIdx(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open]);

  function pickCategory(cat: {
    _id: Id<"orderCategories">;
    name: string;
    color?: string;
    supplierIds: Id<"suppliers">[];
  }) {
    onSelect({
      id: cat._id,
      name: cat.name,
      color: cat.color,
      supplierIds: cat.supplierIds,
    });
    setOpen(false);
  }

  function handleInputChange(nextVal: string) {
    const trimmedLower = nextVal.trim().toLowerCase();
    const exact = (categories ?? []).find(
      (c) => c.name.trim().toLowerCase() === trimmedLower
    );
    if (exact) {
      onSelect({
        id: exact._id,
        name: nextVal,
        color: exact.color,
        supplierIds: exact.supplierIds,
      });
    } else {
      onSelect({
        id: null,
        name: nextVal,
      });
    }
    if (!open) setOpen(true);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filtered.length > 0) {
        setHighlightedIdx((prev) => (prev + 1) % filtered.length);
      }
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filtered.length > 0) {
        setHighlightedIdx((prev) => (prev - 1 + filtered.length) % filtered.length);
      }
      return;
    }

    if (e.key === "Enter" && filtered.length > 0 && highlightedIdx < filtered.length) {
      e.preventDefault();
      pickCategory(filtered[highlightedIdx]!);
    }
  }

  return (
    <div
      ref={containerRef}
      style={{
        position: "relative",
        minWidth: 0,
        ...style,
      }}
    >
      <div
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
        }}
      >
        {selectedCat ? (
          <span
            style={{
              position: "absolute",
              left: 10,
              width: 8,
              height: 8,
              borderRadius: "50%",
              background: selectedCat.color ?? "#38bdf8",
              pointerEvents: "none",
            }}
          />
        ) : (
          <Tag
            size={12}
            style={{
              position: "absolute",
              left: 9,
              color: "var(--text-dim)",
              pointerEvents: "none",
            }}
          />
        )}

        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          value={value}
          disabled={disabled}
          required={required}
          autoFocus={autoFocus}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => handleInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          style={{
            width: "100%",
            background: "var(--bg-base)",
            border: open
              ? "1px solid rgba(125, 211, 252, 0.45)"
              : "1px solid rgba(255, 255, 255, 0.1)",
            borderRadius: 5,
            padding: "5px 46px 5px 27px",
            color: "var(--text-primary)",
            fontSize: 12,
            fontFamily: "inherit",
            outline: "none",
            transition: "border-color 120ms ease",
          }}
        />

        <div
          style={{
            position: "absolute",
            right: 5,
            display: "inline-flex",
            alignItems: "center",
            gap: 2,
          }}
        >
          {value && !disabled && (
            <button
              type="button"
              tabIndex={-1}
              title="Wyczyść kategorię"
              aria-label="Wyczyść kategorię"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onSelect({ id: null, name: "" });
                setOpen(true);
                inputRef.current?.focus();
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 18,
                height: 18,
                borderRadius: 4,
                border: "none",
                background: "transparent",
                color: "var(--text-dim)",
                cursor: "pointer",
              }}
            >
              <X size={11} />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            aria-label="Rozwiń listę kategorii"
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setOpen((prev) => !prev);
              inputRef.current?.focus();
            }}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 18,
              height: 18,
              borderRadius: 4,
              border: "none",
              background: "transparent",
              color: "var(--text-dim)",
              cursor: disabled ? "not-allowed" : "pointer",
            }}
          >
            <ChevronDown
              size={12}
              style={{
                transform: open ? "rotate(180deg)" : "none",
                transition: "transform 120ms ease",
              }}
            />
          </button>
        </div>
      </div>

      {open && !disabled && (
        <div
          role="listbox"
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            left: 0,
            right: 0,
            minWidth: 260,
            zIndex: 60,
            background: "var(--bg-surface)",
            border: "1px solid var(--overlay-border)",
            borderRadius: 7,
            boxShadow: "0 12px 28px rgba(0, 0, 0, 0.55)",
            overflow: "hidden",
          }}
        >
          <div style={{ maxHeight: 230, overflowY: "auto", padding: 4 }}>
            {categories === undefined ? (
              <div style={{ padding: "8px 10px", fontSize: 11.5, color: "var(--text-dim)" }}>
                Ładowanie kategorii…
              </div>
            ) : filtered.length === 0 ? (
              <div style={{ padding: "8px 10px", fontSize: 11.5, color: "var(--text-dim)" }}>
                {query
                  ? "Brak pasujących kategorii w konfiguracji."
                  : "Brak zdefiniowanych kategorii zamówień."}
              </div>
            ) : (
              filtered.map((cat, idx) => {
                const isSelected = cat._id === selectedCategoryId;
                const isHighlighted = idx === highlightedIdx;
                const c = cat.color ?? "#38bdf8";

                return (
                  <button
                    key={cat._id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    onClick={() => pickCategory(cat)}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "6px 9px",
                      borderRadius: 5,
                      border: "none",
                      background: isHighlighted
                        ? "rgba(255, 255, 255, 0.08)"
                        : "transparent",
                      color: "var(--text-primary)",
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
                          width: 8,
                          height: 8,
                          borderRadius: "50%",
                          background: c,
                          flexShrink: 0,
                        }}
                      />
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: isSelected ? 600 : 500,
                          color: isSelected ? "var(--tone-info)" : "var(--text-primary)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {cat.name}
                      </span>
                    </div>

                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        flexShrink: 0,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 10.5,
                          color: "var(--text-dim)",
                          fontFamily: "var(--mono)",
                        }}
                      >
                        {cat.supplierCount}{" "}
                        {cat.supplierCount === 1 ? "dost." : "dost."}
                      </span>
                      {isSelected && <Check size={13} style={{ color: "var(--tone-info)" }} />}
                    </div>
                  </button>
                );
              })
            )}

            {query && !hasExactMatch && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onSelect({ id: null, name: value.trim() });
                  setOpen(false);
                }}
                style={{
                  width: "100%",
                  textAlign: "left",
                  padding: "6px 9px",
                  marginTop: filtered.length > 0 ? 3 : 0,
                  borderRadius: 5,
                  border: "none",
                  borderTop:
                    filtered.length > 0
                      ? "1px solid rgba(255, 255, 255, 0.06)"
                      : "none",
                  background: "transparent",
                  color: "var(--tone-info)",
                  fontSize: 11.5,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                Użyj własnej nazwy: „{value.trim()}”
              </button>
            )}
          </div>

          <div
            style={{
              borderTop: "1px solid var(--overlay-border)",
              padding: "5px 10px",
              background: "var(--overlay-subtle)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <span style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
              Kategorie zamówień
            </span>
            <a
              href="/admin/konfiguracje?tab=dostawcy"
              target="_blank"
              rel="noopener noreferrer"
              onMouseDown={(e) => e.preventDefault()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: 10.5,
                color: "var(--tone-info)",
                textDecoration: "none",
                fontWeight: 500,
              }}
            >
              Zarządzaj
              <ExternalLink size={10} />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
