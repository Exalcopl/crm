"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";

export type UnmatchedCreditTx = {
  _id: Id<"bankTransactions">;
  bookingDate: string;
  amount: number;
  currency: string;
  debtorName?: string;
  remittanceInformation: string;
  status: string;
};

export function ManualMatchModal({
  invoice,
  transactions,
  onClose,
}: {
  invoice: {
    _id: Id<"financeInvoices">;
    number: string;
    buyerName: string;
    totalBrutto: number;
    currency: string;
  } | null;
  transactions: UnmatchedCreditTx[];
  onClose: () => void;
}) {
  const confirmVerification = useMutation(api.finance.confirmVerification);
  const [selectedTxId, setSelectedTxId] = useState<string>("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  if (!invoice) return null;

  async function handleConfirm(withoutTx = false) {
    if (!invoice) return;
    try {
      setSaving(true);
      await confirmVerification({
        financeInvoiceId: invoice._id,
        bankTransactionId:
          !withoutTx && selectedTxId
            ? (selectedTxId as Id<"bankTransactions">)
            : undefined,
        note: note.trim() || undefined,
      });
      toast.success(`Zweryfikowano płatność dla faktury ${invoice.number}.`);
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Nie udało się zapisać weryfikacji."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        className="fluent-card"
        style={{
          width: "100%",
          maxWidth: 640,
          maxHeight: "85vh",
          display: "flex",
          flexDirection: "column",
          padding: 20,
          background: "var(--surface, #fff)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 12,
          }}
        >
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 600 }}>
              Ręczna weryfikacja faktury {invoice.number}
            </h3>
            <p style={{ fontSize: 12, color: "var(--text-muted, #605e5c)" }}>
              {invoice.buyerName} • Do zapłaty: {invoice.totalBrutto.toFixed(2)}{" "}
              {invoice.currency}
            </p>
          </div>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Zamknij
          </button>
        </div>

        <div style={{ marginBottom: 10, fontSize: 12, fontWeight: 600 }}>
          Wybierz wpływ z banku (nierozliczone przelewy przychodzące):
        </div>

        <div
          style={{
            overflowY: "auto",
            maxHeight: 280,
            border: "1px solid var(--border, #e5e7eb)",
            borderRadius: 6,
            marginBottom: 12,
          }}
        >
          {transactions.length === 0 ? (
            <div style={{ padding: 16, fontSize: 13, textAlign: "center" }}>
              Brak nierozliczonych wpływów bankowych. Możesz potwierdzić opłacenie bez powiązania z przelewem.
            </div>
          ) : (
            transactions.map((tx) => {
              const checked = selectedTxId === tx._id;
              return (
                <label
                  key={tx._id}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 10,
                    padding: "10px 12px",
                    borderBottom: "1px solid var(--border, #e5e7eb)",
                    cursor: "pointer",
                    background: checked ? "rgba(0, 120, 212, 0.08)" : "transparent",
                  }}
                >
                  <input
                    type="radio"
                    name="tx"
                    checked={checked}
                    onChange={() => setSelectedTxId(tx._id)}
                    style={{ marginTop: 3 }}
                  />
                  <div style={{ flex: 1, fontSize: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 600 }}>
                      <span>{tx.debtorName || "Nieznany nadawca"}</span>
                      <span>
                        {tx.amount.toFixed(2)} {tx.currency}
                      </span>
                    </div>
                    <div style={{ color: "var(--text-muted, #605e5c)", marginTop: 2 }}>
                      {tx.bookingDate} • {tx.remittanceInformation || "(brak tytułu)"}
                    </div>
                  </div>
                </label>
              );
            })
          )}
        </div>

        <input
          type="text"
          className="fluent-input"
          placeholder="Notatka (opcjonalnie, np. zapłacono gotówką / kompensata)..."
          value={note}
          onChange={(e) => setNote(e.target.value)}
          style={{ marginBottom: 14 }}
        />

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button
            type="button"
            className="btn-secondary"
            disabled={saving}
            onClick={() => handleConfirm(true)}
          >
            Potwierdź bez przelewu
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={saving || !selectedTxId}
            onClick={() => handleConfirm(false)}
          >
            {saving ? "Zapisywanie..." : "Powiąż przelew i potwierdź"}
          </button>
        </div>
      </div>
    </div>
  );
}
