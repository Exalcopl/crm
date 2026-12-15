"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type {
  MaterialOrderEditableStatus,
  MaterialOrderPickupStatus,
} from "@/convex/orderMaterialOrders";
import { Check, ChevronDown } from "lucide-react";

export const MATERIAL_ORDER_PICKUP_STATUS_META: Record<
  MaterialOrderPickupStatus,
  {
    label: string;
    color: string;
    bg: string;
    border: string;
  }
> = {
  oczekuje: {
    label: "Oczekuje",
    color: "var(--text-muted)",
    bg: "var(--overlay-subtle)",
    border: "var(--border-default)",
  },
  zamowione: {
    label: "Zamówione",
    color: "var(--tone-info)",
    bg: "var(--tone-info-bg)",
    border: "var(--tone-info-border)",
  },
  potwierdzone: {
    label: "Potwierdzone",
    color: "var(--tone-violet)",
    bg: "var(--tone-violet-bg)",
    border: "var(--tone-violet-border)",
  },
  czesciowo: {
    label: "Częściowo",
    color: "var(--tone-warning)",
    bg: "var(--tone-warning-bg)",
    border: "var(--tone-warning-border)",
  },
  odebrane: {
    label: "Odebrane",
    color: "var(--tone-success)",
    bg: "var(--tone-success-bg)",
    border: "var(--tone-success-border)",
  },
};

const SELECTABLE_STATUSES: MaterialOrderEditableStatus[] = [
  "oczekuje",
  "zamowione",
  "potwierdzone",
  "odebrane",
];

export interface MaterialOrderStatusSelectProps {
  status: MaterialOrderPickupStatus;
  labelOverride?: string;
  title?: string;
  disabled?: boolean;
  onChange: (nextStatus: MaterialOrderEditableStatus) => void;
}

export function MaterialOrderStatusSelect({
  status,
  labelOverride,
  title = "Zmień status zamówienia",
  disabled = false,
  onChange,
}: MaterialOrderStatusSelectProps) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; openUp: boolean } | null>(
    null
  );
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const meta = MATERIAL_ORDER_PICKUP_STATUS_META[status];

  const updatePos = useCallback(() => {
    if (!buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const menuWidth = 168;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 180 && rect.top > spaceBelow;
    setMenuPos({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left: Math.min(Math.max(8, rect.right - menuWidth), window.innerWidth - menuWidth - 8),
      openUp,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePos();
    function onWinChange() {
      updatePos();
    }
    function onOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        buttonRef.current &&
        !buttonRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("scroll", onWinChange, true);
    window.addEventListener("resize", onWinChange);
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", onWinChange, true);
      window.removeEventListener("resize", onWinChange);
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, updatePos]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        title={title}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((v) => !v);
        }}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 5,
          padding: "3px 9px",
          borderRadius: 5,
          border: `1px solid ${meta.border}`,
          background: meta.bg,
          color: meta.color,
          fontFamily: "inherit",
          fontSize: 11.5,
          fontWeight: 600,
          cursor: disabled ? "not-allowed" : "pointer",
          whiteSpace: "nowrap",
          opacity: disabled ? 0.65 : 1,
        }}
      >
        {status === "odebrane" ? (
          <Check size={12} />
        ) : (
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: meta.color,
              flexShrink: 0,
            }}
          />
        )}
        <span>{labelOverride ?? meta.label}</span>
        <ChevronDown size={11} style={{ opacity: 0.7 }} />
      </button>

      {open &&
        menuPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: menuPos.openUp ? undefined : menuPos.top,
              bottom: menuPos.openUp ? window.innerHeight - menuPos.top : undefined,
              left: menuPos.left,
              width: 168,
              zIndex: 9996,
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 7,
              padding: 4,
              boxShadow: "0 14px 36px rgba(0, 0, 0, 0.72)",
              fontFamily: 'var(--font, "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif)',
            }}
          >
            {SELECTABLE_STATUSES.map((opt) => {
              const optMeta = MATERIAL_ORDER_PICKUP_STATUS_META[opt];
              const isCurrent = status === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen(false);
                    if (opt !== status) {
                      onChange(opt);
                    }
                  }}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "6px 8px",
                    borderRadius: 5,
                    border: "none",
                    background: isCurrent ? "var(--overlay-subtle)" : "transparent",
                    color: isCurrent ? optMeta.color : "var(--text-primary)",
                    fontFamily: "inherit",
                    fontSize: 12,
                    fontWeight: isCurrent ? 600 : 500,
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: "50%",
                        background: optMeta.color,
                        flexShrink: 0,
                      }}
                    />
                    {optMeta.label}
                  </span>
                  {isCurrent && <Check size={12} style={{ color: optMeta.color }} />}
                </button>
              );
            })}
          </div>,
          (buttonRef.current?.closest(".fluent-shell") as Element | null) ?? document.body
        )}
    </>
  );
}
