"use client";

import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Trash2 } from "lucide-react";

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: React.ReactNode;
  mutedNote?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmModal({
  open,
  title,
  description,
  mutedNote = "Tej operacji nie można cofnąć.",
  confirmLabel = "Tak, usuń",
  cancelLabel = "Anuluj",
  variant = "danger",
  loading = false,
  onCancel,
  onConfirm,
}: ConfirmModalProps) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !loading) onCancel();
    }
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, loading, onCancel]);

  if (!open || typeof document === "undefined") return null;

  const isDanger = variant === "danger";
  const portalTarget = document.querySelector(".fluent-shell") ?? document.body;

  return createPortal(
    <div
      className="fluent-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onCancel();
      }}
    >
      <div className="fluent-modal fluent-modal-sm">
        <header className="fluent-modal-head">
          <div className="fluent-modal-title">
            <span
              className={
                isDanger
                  ? "fluent-modal-title-icon fluent-modal-title-icon-danger"
                  : "fluent-modal-title-icon"
              }
            >
              {isDanger ? <Trash2 size={15} strokeWidth={2.2} /> : <AlertTriangle size={15} strokeWidth={2.2} />}
            </span>
            <span>{title}</span>
          </div>
          <button
            type="button"
            className="fluent-modal-close"
            onClick={onCancel}
            disabled={loading}
            aria-label="Zamknij"
          >
            ×
          </button>
        </header>

        <div className="fluent-modal-body">
          <p className="fluent-modal-text">{description}</p>
          {mutedNote && (
            <p className="fluent-modal-text fluent-modal-text-muted">{mutedNote}</p>
          )}
        </div>

        <footer className="fluent-modal-foot">
          <button
            type="button"
            className="fluent-btn fluent-btn-ghost"
            onClick={onCancel}
            disabled={loading}
            autoFocus
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={isDanger ? "fluent-btn fluent-btn-danger" : "fluent-btn fluent-btn-primary"}
            onClick={() => void onConfirm()}
            disabled={loading}
          >
            {isDanger && <Trash2 size={14} strokeWidth={2.2} />}
            <span>{loading ? "Przetwarzanie..." : confirmLabel}</span>
          </button>
        </footer>
      </div>
    </div>,
    portalTarget
  );
}
