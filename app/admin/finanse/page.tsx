"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { PermissionGate } from "../_lib/permissions";
import { ConnectBankModal } from "./_components/ConnectBankModal";
import {
  ManualMatchModal,
  type UnmatchedCreditTx,
} from "./_components/ManualMatchModal";

type FilterTab = "all" | "needs_review" | "unpaid" | "overdue" | "verified";

function VerificationBadge({ status, isOverdue }: { status: string; isOverdue: boolean }) {
  if (status === "verified") {
    return (
      <span
        style={{
          padding: "2px 8px",
          borderRadius: 999,
          fontSize: 11,
          fontWeight: 600,
          background: "#dcfce7",
          color: "#166534",
        }}
      >
        Opłacona
      </span>
    );
  }
  if (status === "suggested") {
    return (
      <span
        style={{
          padding: "2px 8px",
          borderRadius: 999,
          fontSize: 11,
          fontWeight: 600,
          background: "#fef3c7",
          color: "#92400e",
        }}
      >
        Do potwierdzenia
      </span>
    );
  }
  if (status === "discrepancy") {
    return (
      <span
        style={{
          padding: "2px 8px",
          borderRadius: 999,
          fontSize: 11,
          fontWeight: 600,
          background: "#ffedd5",
          color: "#9a3412",
        }}
      >
        Rozbieżność kwoty
      </span>
    );
  }
  return (
    <span
      style={{
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 600,
        background: isOverdue ? "#fee2e2" : "#f3f4f6",
        color: isOverdue ? "#991b1b" : "#374151",
      }}
    >
      {isOverdue ? "Po terminie" : "Nieopłacona"}
    </span>
  );
}

function FinanseContent() {
  const dashboard = useQuery(api.finance.getFinanceDashboardData);
  const connections = useQuery(api.enableBankingDb.listConnections);

  const getConfigStatus = useAction(api.enableBanking.getConfigStatus);
  const syncBankTransactions = useAction(api.enableBanking.syncBankTransactions);
  const syncFakturowniaInvoices = useAction(api.finance.syncFakturowniaInvoices);
  const markInvoicePaidInFakturownia = useAction(
    api.finance.markInvoicePaidInFakturownia
  );
  const runVerification = useMutation(api.finance.runVerification);
  const confirmVerification = useMutation(api.finance.confirmVerification);
  const revokeConnection = useMutation(api.enableBankingDb.revokeConnection);

  const [configStatus, setConfigStatus] = useState<{
    configured: boolean;
    hasAppId: boolean;
    hasPrivateKey: boolean;
    redirectUrl: string | null;
  } | null>(null);

  const [connectOpen, setConnectOpen] = useState(false);
  const [manualInvoice, setManualInvoice] = useState<{
    _id: Id<"financeInvoices">;
    number: string;
    buyerName: string;
    totalBrutto: number;
    currency: string;
  } | null>(null);

  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [search, setSearch] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    getConfigStatus()
      .then(setConfigStatus)
      .catch(() => {
        /* ignore */
      });
  }, [getConfigStatus]);

  const activeConnections = useMemo(
    () => (connections ?? []).filter((c) => c.status === "active"),
    [connections]
  );

  const filteredRows = useMemo(() => {
    const rows = dashboard?.rows ?? [];
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filterTab === "verified" && r.verificationStatus !== "verified") {
        return false;
      }
      if (
        filterTab === "needs_review" &&
        r.verificationStatus !== "suggested" &&
        r.verificationStatus !== "discrepancy"
      ) {
        return false;
      }
      if (filterTab === "unpaid" && r.verificationStatus !== "unpaid") {
        return false;
      }
      if (filterTab === "overdue" && !r.isOverdue) {
        return false;
      }
      if (q) {
        const hay = `${r.number} ${r.buyerName} ${r.orderNumber ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dashboard?.rows, filterTab, search]);

  async function handleSyncBank() {
    try {
      setBusyAction("sync-bank");
      const res = await syncBankTransactions({});
      const ver = await runVerification();
      toast.success(
        `Zsynchronizowano ${res.fetchedCount} transakcji (nowe: ${res.inserted}). Dopasowano faktur: ${ver.verified}.`
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Błąd synchronizacji z bankiem."
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSyncFakturownia() {
    try {
      setBusyAction("sync-fk");
      const res = await syncFakturowniaInvoices({});
      toast.success(
        `Pobrano ${res.fetched} faktur z Fakturowni (nowe: ${res.inserted}, zaktualizowane: ${res.updated}).`
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Błąd synchronizacji Fakturowni."
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSyncAll() {
    try {
      setBusyAction("sync-all");
      if (activeConnections.length > 0) {
        await syncBankTransactions({});
      }
      await syncFakturowniaInvoices({});
      toast.success("Zaktualizowano faktury i zweryfikowano płatności.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Błąd podczas pełnej synchronizacji."
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApproveSuggestion(
    financeInvoiceId: Id<"financeInvoices">,
    bankTransactionId?: Id<"bankTransactions">
  ) {
    try {
      setBusyAction(`approve-${financeInvoiceId}`);
      await confirmVerification({ financeInvoiceId, bankTransactionId });
      toast.success("Potwierdzono opłacenie faktury.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się zatwierdzić.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleMarkPaidInFakturownia(
    financeInvoiceId: Id<"financeInvoices">,
    matchedAmount: number
  ) {
    try {
      setBusyAction(`fk-paid-${financeInvoiceId}`);
      await markInvoicePaidInFakturownia({
        financeInvoiceId,
        paidAmount: matchedAmount > 0 ? matchedAmount : undefined,
      });
      toast.success("Oznaczono fakturę jako opłaconą w Fakturowni.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Nie udało się zaktualizować Fakturowni."
      );
    } finally {
      setBusyAction(null);
    }
  }

  const summary = dashboard?.summary;

  return (
    <div style={{ padding: "20px 24px", maxWidth: 1440, margin: "0 auto" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 16,
          flexWrap: "wrap",
          marginBottom: 16,
        }}
      >
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 700 }}>
            Finanse — weryfikacja opłaconych faktur
          </h1>
          <p style={{ fontSize: 13, color: "var(--text-muted, #605e5c)" }}>
            Porównanie faktur z Fakturowni z wpływami na rachunek bankowy przez Enable Banking.
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setConnectOpen(true)}
            disabled={configStatus !== null && !configStatus.configured}
          >
            + Połącz bank (Enable Banking)
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={busyAction !== null || activeConnections.length === 0}
            onClick={handleSyncBank}
          >
            {busyAction === "sync-bank" ? "Pobieranie z banku..." : "Synchronizuj bank"}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={busyAction !== null}
            onClick={handleSyncFakturownia}
          >
            {busyAction === "sync-fk" ? "Pobieranie faktur..." : "Synchronizuj Fakturownię"}
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={busyAction !== null}
            onClick={handleSyncAll}
          >
            {busyAction === "sync-all" ? "Weryfikacja..." : "Odśwież i zweryfikuj"}
          </button>
        </div>
      </div>

      {configStatus && !configStatus.configured && (
        <div
          className="fluent-card"
          style={{
            padding: 14,
            marginBottom: 16,
            borderLeft: "4px solid #d97706",
            background: "rgba(251, 191, 36, 0.1)",
            fontSize: 13,
          }}
        >
          <strong>Wymagana konfiguracja Enable Banking w Convex:</strong> Ustaw zmienne środowiskowe{" "}
          <code>ENABLE_BANKING_APP_ID</code> oraz <code>ENABLE_BANKING_PRIVATE_KEY</code> (zawartość pliku <code>.pem</code>) w Convex Dashboard lub przez{" "}
          <code>npx convex env set</code>. Synchronizacja faktur z Fakturowni działa niezależnie.
        </div>
      )}

      {activeConnections.length > 0 && (
        <div
          className="fluent-card"
          style={{
            padding: "10px 14px",
            marginBottom: 16,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            fontSize: 12,
          }}
        >
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontWeight: 600 }}>Połączone banki:</span>
            {activeConnections.map((conn) => (
              <span
                key={conn._id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "3px 8px",
                  borderRadius: 6,
                  background: "rgba(16, 124, 16, 0.1)",
                  color: "#107c10",
                }}
              >
                ● {conn.aspspName} ({conn.accounts.length} kont)
                {conn.lastSyncedAt && (
                  <span style={{ opacity: 0.75 }}>
                    • sync: {new Date(conn.lastSyncedAt).toLocaleString("pl-PL")}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => revokeConnection({ connectionId: conn._id })}
                  title="Rozłącz bank"
                  style={{
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    color: "#991b1b",
                    fontWeight: 700,
                    marginLeft: 4,
                  }}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* KPI */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: 12,
          marginBottom: 16,
        }}
      >
        <div className="fluent-card" style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: "var(--text-muted, #605e5c)" }}>Wszystkie faktury</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{summary?.totalInvoices ?? 0}</div>
        </div>
        <div className="fluent-card" style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: "#166534" }}>Opłacone (zweryfikowane)</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: "#166534" }}>
            {summary?.verifiedCount ?? 0}
          </div>
        </div>
        <div className="fluent-card" style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: "#92400e" }}>Do potwierdzenia / rozbieżne</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: "#92400e" }}>
            {summary?.suggestedCount ?? 0}
          </div>
        </div>
        <div className="fluent-card" style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: "#991b1b" }}>Nieopłacone (po terminie)</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: "#991b1b" }}>
            {summary?.unpaidCount ?? 0}{" "}
            <span style={{ fontSize: 13, fontWeight: 500 }}>
              ({summary?.overdueCount ?? 0})
            </span>
          </div>
        </div>
        <div className="fluent-card" style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: "var(--text-muted, #605e5c)" }}>
            Nierozliczone wpływy bankowe
          </div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>
            {summary?.unmatchedCreditsCount ?? 0}
          </div>
        </div>
      </div>

      {/* Filtry + Szukaj */}
      <div
        className="fluent-card"
        style={{
          padding: 12,
          marginBottom: 16,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {(
            [
              ["all", "Wszystkie"],
              ["needs_review", "Do potwierdzenia"],
              ["unpaid", "Nieopłacone"],
              ["overdue", "Po terminie"],
              ["verified", "Opłacone"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterTab(key)}
              className={filterTab === key ? "btn-primary" : "btn-secondary"}
            >
              {label}
            </button>
          ))}
        </div>

        <input
          type="text"
          className="fluent-input"
          placeholder="Szukaj po numerze faktury, kontrahencie, zleceniu..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ width: 320, maxWidth: "100%" }}
        />
      </div>

      {/* Tabela weryfikacji faktur */}
      <div className="fluent-card" style={{ overflowX: "auto", marginBottom: 24 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr
              style={{
                textAlign: "left",
                borderBottom: "1px solid var(--border, #e5e7eb)",
                fontSize: 12,
                color: "var(--text-muted, #605e5c)",
              }}
            >
              <th style={{ padding: "10px 12px" }}>Faktura</th>
              <th style={{ padding: "10px 12px" }}>Kontrahent</th>
              <th style={{ padding: "10px 12px" }}>Zlecenie</th>
              <th style={{ padding: "10px 12px" }}>Kwota brutto</th>
              <th style={{ padding: "10px 12px" }}>Termin</th>
              <th style={{ padding: "10px 12px" }}>Fakturownia</th>
              <th style={{ padding: "10px 12px" }}>Przelew z banku</th>
              <th style={{ padding: "10px 12px" }}>Weryfikacja</th>
              <th style={{ padding: "10px 12px", textAlign: "right" }}>Akcje</th>
            </tr>
          </thead>
          <tbody>
            {!dashboard ? (
              <tr>
                <td colSpan={9} style={{ padding: 24, textAlign: "center" }}>
                  Ładowanie danych finansowych...
                </td>
              </tr>
            ) : filteredRows.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ padding: 28, textAlign: "center" }}>
                  Brak faktur dla wybranego filtra. Kliknij{" "}
                  <strong>„Synchronizuj Fakturownię”</strong>, aby pobrać wystawione faktury.
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => (
                <tr
                  key={row._id}
                  style={{ borderBottom: "1px solid var(--border, #e5e7eb)" }}
                >
                  <td style={{ padding: "10px 12px", fontWeight: 600 }}>
                    <div>{row.number}</div>
                    <div style={{ fontSize: 11, fontWeight: 400, opacity: 0.7 }}>
                      {row.issueDate} • {row.kind.toUpperCase()}
                    </div>
                  </td>
                  <td style={{ padding: "10px 12px" }}>
                    <div>{row.buyerName}</div>
                    {row.buyerTaxNo && (
                      <div style={{ fontSize: 11, opacity: 0.7 }}>NIP: {row.buyerTaxNo}</div>
                    )}
                  </td>
                  <td style={{ padding: "10px 12px" }}>
                    {row.orderId ? (
                      <Link
                        href={`/admin/zlecenia/${row.orderId}`}
                        style={{ color: "#0078d4", textDecoration: "underline" }}
                      >
                        {row.orderNumber || "Zlecenie"}
                      </Link>
                    ) : (
                      <span style={{ opacity: 0.5 }}>—</span>
                    )}
                  </td>
                  <td style={{ padding: "10px 12px", fontWeight: 600 }}>
                    {row.totalBrutto.toFixed(2)} {row.currency}
                  </td>
                  <td style={{ padding: "10px 12px" }}>
                    {row.paymentTo || "—"}
                  </td>
                  <td style={{ padding: "10px 12px" }}>
                    <span style={{ fontSize: 12 }}>
                      {row.fakturowniaStatus === "paid"
                        ? "Opłacona"
                        : row.fakturowniaStatus === "partial"
                          ? `Częściowo (${row.paidAmount.toFixed(2)})`
                          : row.fakturowniaStatus}
                    </span>
                  </td>
                  <td style={{ padding: "10px 12px", maxWidth: 280 }}>
                    {row.matchedTransaction ? (
                      <div style={{ fontSize: 12 }}>
                        <div style={{ fontWeight: 600 }}>
                          {row.matchedTransaction.amount.toFixed(2)}{" "}
                          {row.matchedTransaction.currency} •{" "}
                          {row.matchedTransaction.bookingDate}
                        </div>
                        <div style={{ opacity: 0.8 }}>
                          {row.matchedTransaction.debtorName || "Nadawca nieznany"}
                        </div>
                        <div
                          style={{
                            opacity: 0.65,
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                          title={row.matchedTransaction.remittanceInformation}
                        >
                          {row.matchedTransaction.remittanceInformation}
                        </div>
                      </div>
                    ) : (
                      <span style={{ opacity: 0.5, fontSize: 12 }}>Brak dopasowania</span>
                    )}
                  </td>
                  <td style={{ padding: "10px 12px" }}>
                    <VerificationBadge
                      status={row.verificationStatus}
                      isOverdue={row.isOverdue}
                    />
                  </td>
                  <td style={{ padding: "10px 12px", textAlign: "right" }}>
                    <div
                      style={{
                        display: "inline-flex",
                        gap: 6,
                        justifyContent: "flex-end",
                        flexWrap: "wrap",
                      }}
                    >
                      {(row.verificationStatus === "suggested" ||
                        row.verificationStatus === "discrepancy") && (
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={busyAction !== null}
                          onClick={() =>
                            handleApproveSuggestion(
                              row._id,
                              row.matchedTransaction?._id
                            )
                          }
                        >
                          Zatwierdź
                        </button>
                      )}

                      {row.verificationStatus === "verified" &&
                        row.fakturowniaStatus !== "paid" && (
                          <button
                            type="button"
                            className="btn-primary"
                            disabled={busyAction !== null}
                            onClick={() =>
                              handleMarkPaidInFakturownia(row._id, row.matchedAmount)
                            }
                          >
                            {busyAction === `fk-paid-${row._id}`
                              ? "Zapisywanie..."
                              : "Oznacz w Fakturowni"}
                          </button>
                        )}

                      {row.verificationStatus !== "verified" && (
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() =>
                            setManualInvoice({
                              _id: row._id,
                              number: row.number,
                              buyerName: row.buyerName,
                              totalBrutto: row.totalBrutto,
                              currency: row.currency,
                            })
                          }
                        >
                          Dopasuj
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Nierozliczone wpływy bankowe */}
      {dashboard && dashboard.unmatchedCredits.length > 0 && (
        <div className="fluent-card" style={{ padding: 16 }}>
          <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: 10 }}>
            Nierozliczone wpływy bankowe ({dashboard.unmatchedCredits.length})
          </h2>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr
                  style={{
                    textAlign: "left",
                    borderBottom: "1px solid var(--border, #e5e7eb)",
                    color: "var(--text-muted, #605e5c)",
                  }}
                >
                  <th style={{ padding: "8px 10px" }}>Data</th>
                  <th style={{ padding: "8px 10px" }}>Nadawca</th>
                  <th style={{ padding: "8px 10px" }}>Tytuł przelewu</th>
                  <th style={{ padding: "8px 10px", textAlign: "right" }}>Kwota</th>
                </tr>
              </thead>
              <tbody>
                {dashboard.unmatchedCredits.slice(0, 25).map((tx) => (
                  <tr
                    key={tx._id}
                    style={{ borderBottom: "1px solid var(--border, #e5e7eb)" }}
                  >
                    <td style={{ padding: "8px 10px" }}>{tx.bookingDate}</td>
                    <td style={{ padding: "8px 10px" }}>{tx.debtorName || "—"}</td>
                    <td style={{ padding: "8px 10px" }}>
                      {tx.remittanceInformation || "—"}
                    </td>
                    <td style={{ padding: "8px 10px", textAlign: "right", fontWeight: 600 }}>
                      +{tx.amount.toFixed(2)} {tx.currency}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConnectBankModal
        isOpen={connectOpen}
        onClose={() => setConnectOpen(false)}
      />

      <ManualMatchModal
        invoice={manualInvoice}
        transactions={(dashboard?.unmatchedCredits ?? []) as UnmatchedCreditTx[]}
        onClose={() => setManualInvoice(null)}
      />
    </div>
  );
}

export default function FinansePage() {
  return (
    <PermissionGate
      resource="finanse"
      action="read"
      fallback={
        <div style={{ padding: 32, textAlign: "center" }}>
          Brak uprawnień do modułu Finanse.
        </div>
      }
    >
      <FinanseContent />
    </PermissionGate>
  );
}
