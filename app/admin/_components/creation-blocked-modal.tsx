"use client";

import { useEffect } from "react";
import { I } from "../_lib/icons";

export type CreationBlockedKind = "quote" | "order";

export function CreationBlockedModal({
  kind,
  onClose,
}: {
  kind: CreationBlockedKind;
  onClose: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const title =
    kind === "quote"
      ? "Tworzenie szansy sprzedaży zablokowane"
      : "Tworzenie zlecenia zablokowane";

  const message =
    kind === "quote"
      ? "Ręczne utworzenie nowej szansy sprzedaży (wyceny) w tym miejscu nie jest możliwe."
      : "Ręczne utworzenie zlecenia w tym miejscu nie jest możliwe.";

  return (
    <div
      className="fluent-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fluent-modal fluent-modal-sm">
        <header className="fluent-modal-head">
          <div className="fluent-modal-title">
            <span className="fluent-modal-title-icon fluent-modal-title-icon-danger">
              <I.alert s={16} sw={2.2} />
            </span>
            <span>{title}</span>
          </div>
          <button
            type="button"
            className="fluent-modal-close"
            onClick={onClose}
            aria-label="Zamknij"
          >
            ×
          </button>
        </header>
        <div className="fluent-modal-body">
          <p className="fluent-modal-text">{message}</p>
        </div>
        <footer className="fluent-modal-foot">
          <button
            type="button"
            className="fluent-btn fluent-btn-primary"
            onClick={onClose}
            autoFocus
          >
            Rozumiem
          </button>
        </footer>
      </div>
    </div>
  );
}
