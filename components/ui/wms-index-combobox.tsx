"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Check, ExternalLink, Package, Plus, Search, X } from "lucide-react";

export interface WmsIndexSelection {
  materialId: Id<"materials">;
  sku: string;
  name: string;
  unit: string;
  priceUnit: number;
}

export interface WmsIndexComboboxProps {
  value: string;
  selectedMaterialId: Id<"materials"> | null;
  selectedMaterialSku?: string;
  onSelectIndex: (selection: WmsIndexSelection) => void;
  onChangeText: (text: string) => void;
  onCreateNew: (initialQuery: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  style?: React.CSSProperties;
}

export function WmsIndexCombobox({
  value,
  selectedMaterialId,
  selectedMaterialSku,
  onSelectIndex,
  onChangeText,
  onCreateNew,
  placeholder = "Wpisz nazwę pozycji lub wybierz z WMS...",
  autoFocus = false,
  disabled = false,
  style,
}: WmsIndexComboboxProps) {
  const indexes = useQuery(api.wms.listIndexes, {});
  const [open, setOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [dropdownRect, setDropdownRect] = useState<{
    top: number;
    left: number;
    width: number;
    openUpwards: boolean;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const query = value.trim().toLowerCase();

  const filtered = useMemo(() => {
    const list = indexes ?? [];
    if (!query) return list.slice(0, 40);
    return list
      .filter((row) => {
        const m = row.material;
        const attrsText =
          m.customAttributes && typeof m.customAttributes === "object"
            ? Object.values(m.customAttributes as Record<string, unknown>)
                .filter(Boolean)
                .join(" ")
                .toLowerCase()
            : "";
        return (
          m.name.toLowerCase().includes(query) ||
          (m.sku ?? "").toLowerCase().includes(query) ||
          (row.object?.name ?? "").toLowerCase().includes(query) ||
          (row.category?.name ?? "").toLowerCase().includes(query) ||
          (m.supplier ?? "").toLowerCase().includes(query) ||
          attrsText.includes(query)
        );
      })
      .slice(0, 40);
  }, [indexes, query]);

  const hasExactMatch = useMemo(() => {
    if (!query) return true;
    return (indexes ?? []).some(
      (r) =>
        r.material.name.trim().toLowerCase() === query ||
        (r.material.sku ?? "").trim().toLowerCase() === query
    );
  }, [indexes, query]);

  useEffect(() => {
    setHighlightedIdx(-1);
  }, [query, open]);

  const updatePosition = useCallback(() => {
    if (!inputRef.current) return;
    const rect = inputRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpwards = spaceBelow < 280 && rect.top > spaceBelow;
    setDropdownRect({
      top: openUpwards ? rect.top - 4 : rect.bottom + 4,
      left: Math.min(rect.left, Math.max(8, window.innerWidth - Math.max(rect.width, 460) - 8)),
      width: Math.max(rect.width, 460),
      openUpwards,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    function handleWindowChange() {
      updatePosition();
    }
    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!dropdownRef.current || !dropdownRef.current.contains(target))
      ) {
        setOpen(false);
      }
    }
    window.addEventListener("scroll", handleWindowChange, true);
    window.addEventListener("resize", handleWindowChange);
    document.addEventListener("mousedown", handleOutsideClick);
    return () => {
      window.removeEventListener("scroll", handleWindowChange, true);
      window.removeEventListener("resize", handleWindowChange);
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [open, updatePosition]);

  function pickRow(row: NonNullable<typeof indexes>[number]) {
    const m = row.material;
    onSelectIndex({
      materialId: m._id,
      sku: m.sku ?? "",
      name: m.name,
      unit: row.object?.defaultUnit || m.unit || "szt.",
      priceUnit: m.priceUnit ?? 0,
    });
    setOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(true);
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      return;
    }

    if (e.key === "Tab") {
      setOpen(false);
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      if (filtered.length > 0) {
        setHighlightedIdx((prev) => (prev < 0 ? 0 : (prev + 1) % filtered.length));
      }
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      if (filtered.length > 0) {
        setHighlightedIdx((prev) => (prev <= 0 ? filtered.length - 1 : prev - 1));
      }
      return;
    }

    if (e.key === "Enter") {
      if (highlightedIdx >= 0 && highlightedIdx < filtered.length) {
        e.preventDefault();
        e.stopPropagation();
        pickRow(filtered[highlightedIdx]!);
      } else {
        setOpen(false);
      }
    }
  }

  return (
    <div
      ref={containerRef}
      style={{
        position: "relative",
        minWidth: 0,
        width: "100%",
        ...style,
      }}
    >
      <div
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          gap: 6,
          background: "var(--bg-base)",
          border: open
            ? "1px solid rgba(56, 189, 248, 0.5)"
            : "1px solid rgba(255, 255, 255, 0.1)",
          borderRadius: 5,
          padding: "3px 6px 3px 8px",
          transition: "border-color 120ms ease",
        }}
      >
        {selectedMaterialId && selectedMaterialSku ? (
          <span
            title={`Powiązany indeks WMS: ${selectedMaterialSku}`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "1px 6px",
              borderRadius: 4,
              background: "rgba(56, 189, 248, 0.14)",
              border: "1px solid rgba(56, 189, 248, 0.3)",
              color: "var(--tone-info)",
              fontFamily: 'var(--mono, ui-monospace, "Cascadia Code", "SF Mono", Menlo, monospace)',
              fontSize: 10.5,
              fontWeight: 700,
              flexShrink: 0,
              whiteSpace: "nowrap",
            }}
          >
            {selectedMaterialSku}
          </span>
        ) : (
          <Search
            size={12}
            style={{
              color: "var(--text-dim)",
              flexShrink: 0,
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
          autoFocus={autoFocus}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            onChangeText(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          style={{
            width: "100%",
            minWidth: 160,
            background: "transparent",
            border: "none",
            color: "var(--text-primary)",
            fontSize: 12,
            fontFamily: "inherit",
            outline: "none",
            padding: "1px 0",
          }}
        />

        {value && !disabled && (
          <button
            type="button"
            tabIndex={-1}
            title="Wyczyść"
            aria-label="Wyczyść"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChangeText("");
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
              flexShrink: 0,
            }}
          >
            <X size={11} />
          </button>
        )}
      </div>

      {open &&
        dropdownRect &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={dropdownRef}
            role="listbox"
            style={{
              position: "fixed",
              top: dropdownRect.openUpwards ? undefined : dropdownRect.top,
              bottom: dropdownRect.openUpwards
                ? window.innerHeight - dropdownRect.top
                : undefined,
              left: dropdownRect.left,
              width: dropdownRect.width,
              maxWidth: "calc(100vw - 16px)",
              zIndex: 9995,
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              boxShadow: "0 16px 40px rgba(0, 0, 0, 0.72)",
              overflow: "hidden",
              fontFamily: 'var(--font, "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif)',
            }}
          >
            <div style={{ maxHeight: 260, overflowY: "auto", padding: "4px 0" }}>
              {value.trim() && !selectedMaterialId && !hasExactMatch && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setOpen(false);
                  }}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "8px 12px",
                    border: "none",
                    borderBottom: "1px solid var(--border-default)",
                    background: "rgba(56, 189, 248, 0.08)",
                    color: "var(--text-primary)",
                    fontFamily: "inherit",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: "var(--tone-info)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Użyj „{value.trim()}” bez dodawania do WMS
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--text-muted)", marginTop: 1 }}>
                      Dodaj jako zwykłą pozycję zamówienia (powiązanie z WMS jest opcjonalne)
                    </div>
                  </div>
                  <Check size={13} style={{ color: "var(--tone-info)", flexShrink: 0 }} />
                </button>
              )}

              {indexes === undefined ? (
                <div style={{ padding: "10px 12px", fontSize: 11.5, color: "var(--text-muted)" }}>
                  Ładowanie indeksów WMS…
                </div>
              ) : filtered.length === 0 ? (
                <div style={{ padding: "10px 12px", fontSize: 11.5, color: "var(--text-muted)" }}>
                  Brak pasującego indeksu w WMS — możesz zapisać pozycję bez WMS lub opcjonalnie utworzyć indeks poniżej.
                </div>
              ) : (
                filtered.map((row, idx) => {
                  const m = row.material;
                  const isSelected = selectedMaterialId === m._id;
                  const isHighlighted = idx === highlightedIdx;
                  const unit = row.object?.defaultUnit || m.unit || "szt.";
                  return (
                    <button
                      key={m._id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        pickRow(row);
                      }}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      style={{
                        width: "100%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        padding: "7px 12px",
                        border: "none",
                        background: isHighlighted
                          ? "rgba(56, 189, 248, 0.12)"
                          : isSelected
                            ? "rgba(255, 255, 255, 0.04)"
                            : "transparent",
                        color: "var(--text-primary)",
                        fontFamily: "inherit",
                        textAlign: "left",
                        cursor: "pointer",
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          {m.sku && (
                            <span
                              style={{
                                fontFamily:
                                  'var(--mono, ui-monospace, "Cascadia Code", "SF Mono", Menlo, monospace)',
                                fontSize: 11,
                                fontWeight: 700,
                                color: "var(--tone-info)",
                                background: "rgba(56, 189, 248, 0.12)",
                                border: "1px solid rgba(56, 189, 248, 0.25)",
                                borderRadius: 4,
                                padding: "0 5px",
                                flexShrink: 0,
                              }}
                            >
                              {m.sku}
                            </span>
                          )}
                          <span
                            style={{
                              fontSize: 12.5,
                              fontWeight: isSelected ? 700 : 500,
                              color: isSelected ? "var(--tone-info)" : "var(--text-primary)",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {m.name}
                          </span>
                        </div>
                        <div
                          style={{
                            fontSize: 10.5,
                            color: "var(--text-muted)",
                            marginTop: 2,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {[
                            row.category?.name,
                            row.object?.name,
                            m.supplier,
                            `stan: ${row.stockPieces} ${unit}`,
                            m.priceUnit > 0
                              ? `${m.priceUnit.toFixed(2)} zł/${unit}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </div>
                      {isSelected && (
                        <Check size={13} style={{ color: "var(--tone-info)", flexShrink: 0 }} />
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer: Quick-create new index in WMS */}
            <div
              style={{
                borderTop: "1px solid var(--border-default)",
                padding: "6px 10px",
                background: "var(--bg-base)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setOpen(false);
                  onCreateNew(value.trim());
                }}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "4px 9px",
                  borderRadius: 5,
                  border: "1px solid var(--overlay-border)",
                  background: "var(--overlay-subtle)",
                  color: "var(--text-secondary)",
                  fontFamily: "inherit",
                  fontSize: 11.5,
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                <Plus size={12} />
                {value.trim() && !hasExactMatch
                  ? `Dodaj „${value.trim()}” do WMS (opcjonalnie)`
                  : "Dodaj nowy indeks do WMS (opcjonalnie)"}
              </button>

              <a
                href="/admin/wms/indeksy"
                target="_blank"
                rel="noopener noreferrer"
                onMouseDown={(e) => e.stopPropagation()}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  color: "var(--text-muted)",
                  fontSize: 11,
                  textDecoration: "none",
                  whiteSpace: "nowrap",
                }}
              >
                <Package size={11} />
                Indeksy WMS
                <ExternalLink size={10} />
              </a>
            </div>
          </div>,
          (containerRef.current?.closest(".fluent-shell") as Element | null) ?? document.body
        )}
    </div>
  );
}
