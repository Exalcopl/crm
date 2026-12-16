"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Check, ChevronDown, ExternalLink, Search, X } from "lucide-react";

export interface SupplierComboboxProps {
  value: string;
  onChange: (value: string) => void;
  orderCategoryId?: Id<"orderCategories"> | null;
  orderCategoryName?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  style?: React.CSSProperties;
}

export function SupplierCombobox({
  value,
  onChange,
  orderCategoryId = null,
  orderCategoryName,
  placeholder = "Szukaj lub wybierz dostawcę...",
  required = false,
  disabled = false,
  style,
}: SupplierComboboxProps) {
  const suppliers = useQuery(api.suppliers.list, { onlyActive: true });
  const [open, setOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [showAllOverride, setShowAllOverride] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setShowAllOverride(false);
  }, [orderCategoryId]);

  const query = value.trim().toLowerCase();
  const isFilteredByCategory = Boolean(orderCategoryId && !showAllOverride);

  const scopedSuppliers = useMemo(() => {
    const list = suppliers ?? [];
    if (!isFilteredByCategory || !orderCategoryId) return list;
    return list.filter((s) => (s.orderCategoryIds ?? []).includes(orderCategoryId));
  }, [suppliers, isFilteredByCategory, orderCategoryId]);

  const filtered = useMemo(() => {
    if (!query) return scopedSuppliers;
    return scopedSuppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(query) ||
        (s.category ?? "").toLowerCase().includes(query) ||
        (s.orderCategories ?? []).some((c) => c.name.toLowerCase().includes(query)) ||
        (s.city ?? "").toLowerCase().includes(query) ||
        (s.nip ?? "").toLowerCase().includes(query)
    );
  }, [scopedSuppliers, query]);

  const hasExactMatch = useMemo(() => {
    if (!query) return true;
    return (suppliers ?? []).some((s) => s.name.trim().toLowerCase() === query);
  }, [suppliers, query]);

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

  function selectSupplier(name: string) {
    onChange(name);
    setOpen(false);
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
      selectSupplier(filtered[highlightedIdx]!.name);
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
        <Search
          size={12}
          style={{
            position: "absolute",
            left: 9,
            color: "var(--text-dim)",
            pointerEvents: "none",
          }}
        />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          value={value}
          disabled={disabled}
          required={required}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            if (!open) setOpen(true);
          }}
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
              title="Wyczyść"
              aria-label="Wyczyść dostawcę"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange("");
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
            aria-label="Rozwiń listę dostawców"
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
            {suppliers === undefined ? (
              <div style={{ padding: "8px 10px", fontSize: 11.5, color: "var(--text-dim)" }}>
                Ładowanie dostawców…
              </div>
            ) : filtered.length === 0 ? (
              <div style={{ padding: "8px 10px", fontSize: 11.5, color: "var(--text-dim)" }}>
                {isFilteredByCategory ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <span>
                      {query
                        ? `Brak pasujących dostawców w kategorii „${orderCategoryName || "wybranej"}”.`
                        : `Brak przypisanych dostawców w kategorii „${orderCategoryName || "wybranej"}”.`}
                    </span>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setShowAllOverride(true)}
                      style={{
                        alignSelf: "flex-start",
                        background: "rgba(125, 211, 252, 0.1)",
                        border: "1px solid rgba(125, 211, 252, 0.25)",
                        borderRadius: 4,
                        padding: "3px 8px",
                        color: "var(--tone-info)",
                        fontSize: 11,
                        fontWeight: 500,
                        cursor: "pointer",
                      }}
                    >
                      Pokaż wszystkich dostawców
                    </button>
                  </div>
                ) : query ? (
                  "Brak pasujących dostawców w bazie."
                ) : (
                  "Brak aktywnych dostawców w konfiguracji."
                )}
              </div>
            ) : (
              filtered.map((s, idx) => {
                const isSelected = s.name.trim().toLowerCase() === query;
                const isHighlighted = idx === highlightedIdx;
                const catNames =
                  s.orderCategories && s.orderCategories.length > 0
                    ? s.orderCategories.map((c) => c.name).join(", ")
                    : s.category;
                const meta = [catNames, s.city, s.nip ? `NIP ${s.nip}` : null]
                  .filter(Boolean)
                  .join(" · ");

                return (
                  <button
                    key={s._id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    onClick={() => selectSupplier(s.name)}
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
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: isSelected ? 600 : 500,
                          color: isSelected ? "var(--tone-info)" : "var(--text-primary)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {s.name}
                      </div>
                      {meta && (
                        <div
                          style={{
                            fontSize: 10.5,
                            color: "var(--text-dim)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            marginTop: 1,
                          }}
                        >
                          {meta}
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <Check size={13} style={{ color: "var(--tone-info)", flexShrink: 0 }} />
                    )}
                  </button>
                );
              })
            )}

            {query && !hasExactMatch && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => selectSupplier(value.trim())}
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
              gap: 8,
            }}
          >
            <span
              style={{
                fontSize: 10.5,
                color: "var(--text-dim)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {isFilteredByCategory
                ? `Kategoria: ${orderCategoryName || "wybrana"} (${scopedSuppliers.length})`
                : "Wszyscy aktywni dostawcy"}
            </span>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
              {orderCategoryId && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShowAllOverride((prev) => !prev)}
                  style={{
                    background: "transparent",
                    border: "none",
                    padding: 0,
                    color: "var(--tone-info)",
                    fontSize: 10.5,
                    fontWeight: 500,
                    cursor: "pointer",
                  }}
                >
                  {showAllOverride ? "Tylko z kategorii" : "Pokaż wszystkich"}
                </button>
              )}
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
                  color: "var(--text-muted)",
                  textDecoration: "none",
                  fontWeight: 500,
                }}
              >
                Zarządzaj
                <ExternalLink size={10} />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
