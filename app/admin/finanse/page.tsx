"use client";

import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { PermissionGate } from "../_lib/permissions";
import { RibbonBtn, RibbonGroup } from "../_components/ribbon";
import { ConnectBankModal } from "./_components/ConnectBankModal";
import {
  ManualMatchModal,
  type UnmatchedCreditTx,
} from "./_components/ManualMatchModal";
import { LinkOrderModal } from "./_components/LinkOrderModal";
import {
  Building2,
  Calendar,
  CheckCircle2,
  ExternalLink,
  FileText,
  FolderOpen,
  Landmark,
  Link2,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";

type ViewTab = "invoices" | "bank";
type FilterStatus = "all" | "needs_review" | "unpaid" | "overdue" | "verified";
type KindFilter = "all" | "vat" | "advance" | "final" | "proforma";
type DateField = "issueDate" | "paymentTo";
type DatePreset = "all" | "this_month" | "prev_month" | "last_30" | "this_year" | "custom";

function formatPLN(value: number, currency = "PLN"): string {
  const formatted = value.toLocaleString("pl-PL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency === "PLN" ? `${formatted} zł` : `${formatted} ${currency}`;
}

function getKindLabel(kind: string): string {
  switch (kind.toLowerCase()) {
    case "vat":
      return "Faktura VAT";
    case "advance":
      return "Zaliczka";
    case "final":
      return "Końcowa";
    case "proforma":
      return "Proforma";
    case "correction":
      return "Korekta";
    default:
      return kind.toUpperCase();
  }
}

function getPresetDates(preset: DatePreset): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();

  if (preset === "this_month") {
    const from = `${y}-${String(m + 1).padStart(2, "0")}-01`;
    const lastDay = new Date(y, m + 1, 0).getDate();
    const to = `${y}-${String(m + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    return { from, to };
  }
  if (preset === "prev_month") {
    const prev = new Date(y, m - 1, 1);
    const py = prev.getFullYear();
    const pm = prev.getMonth();
    const from = `${py}-${String(pm + 1).padStart(2, "0")}-01`;
    const lastDay = new Date(py, pm + 1, 0).getDate();
    const to = `${py}-${String(pm + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
    return { from, to };
  }
  if (preset === "last_30") {
    const fromDate = new Date(now);
    fromDate.setDate(fromDate.getDate() - 30);
    return {
      from: fromDate.toISOString().slice(0, 10),
      to: now.toISOString().slice(0, 10),
    };
  }
  if (preset === "this_year") {
    return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
  return { from: "", to: "" };
}

function daysOverdue(paymentTo?: string): number {
  if (!paymentTo) return 0;
  const today = new Date().toISOString().slice(0, 10);
  if (paymentTo >= today) return 0;
  const diff = new Date(today).getTime() - new Date(paymentTo).getTime();
  return Math.max(1, Math.round(diff / (1000 * 60 * 60 * 24)));
}

function StatusPill({ status, isOverdue }: { status: string; isOverdue: boolean }) {
  if (status === "verified") {
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          padding: "2px 8px",
          borderRadius: 5,
          fontSize: 11,
          fontWeight: 700,
          background: "var(--tone-success-bg)",
          color: "var(--tone-success)",
          border: "1px solid var(--tone-success-border)",
        }}
      >
        <CheckCircle2 size={11} /> Opłacona
      </span>
    );
  }
  if (status === "suggested") {
    return (
      <span
        style={{
          padding: "2px 8px",
          borderRadius: 5,
          fontSize: 11,
          fontWeight: 700,
          background: "rgba(217, 119, 6, 0.12)",
          color: "#b45309",
          border: "1px solid rgba(217, 119, 6, 0.35)",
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
          borderRadius: 5,
          fontSize: 11,
          fontWeight: 700,
          background: "rgba(194, 65, 12, 0.12)",
          color: "#c2410c",
          border: "1px solid rgba(194, 65, 12, 0.35)",
        }}
      >
        Rozbieżność
      </span>
    );
  }
  return (
    <span
      style={{
        padding: "2px 8px",
        borderRadius: 5,
        fontSize: 11,
        fontWeight: 700,
        background: isOverdue ? "rgba(166, 20, 46, 0.12)" : "var(--bg-elevated)",
        color: isOverdue ? "var(--text-accent)" : "var(--text-secondary)",
        border: isOverdue
          ? "1px solid rgba(166, 20, 46, 0.35)"
          : "1px solid var(--border-default)",
      }}
    >
      {isOverdue ? "Po terminie" : "Nieopłacona"}
    </span>
  );
}

const pillBtn = (active: boolean): React.CSSProperties => ({
  padding: "4px 10px",
  borderRadius: 6,
  fontSize: 11.5,
  fontWeight: active ? 700 : 600,
  cursor: "pointer",
  border: active ? "1px solid var(--accent-primary)" : "1px solid var(--border-default)",
  background: active ? "var(--accent-primary)" : "var(--bg-input)",
  color: active ? "var(--text-on-primary)" : "var(--text-secondary)",
  whiteSpace: "nowrap",
});

function FinanseContent() {
  const dashboard = useQuery(api.finance.getFinanceDashboardData);
  const connections = useQuery(api.enableBankingDb.listConnections);

  const getConfigStatus = useAction(api.enableBanking.getConfigStatus);
  const syncBankTransactions = useAction(api.enableBanking.syncBankTransactions);
  const syncFakturowniaInvoices = useAction(api.finance.syncFakturowniaInvoices);
  const markInvoicePaidInFakturownia = useAction(api.finance.markInvoicePaidInFakturownia);
  const runVerification = useMutation(api.finance.runVerification);
  const confirmVerification = useMutation(api.finance.confirmVerification);
  const linkInvoiceToOrder = useMutation(api.finance.linkInvoiceToOrder);
  const revokeConnection = useMutation(api.enableBankingDb.revokeConnection);

  const [configStatus, setConfigStatus] = useState<{
    configured: boolean;
    hasAppId: boolean;
    hasPrivateKey: boolean;
    redirectUrl: string | null;
  } | null>(null);

  const [viewTab, setViewTab] = useState<ViewTab>("invoices");
  const [connectOpen, setConnectOpen] = useState(false);
  const [manualInvoice, setManualInvoice] = useState<{
    _id: Id<"financeInvoices">;
    number: string;
    buyerName: string;
    totalBrutto: number;
    currency: string;
  } | null>(null);
  const [linkingInvoice, setLinkingInvoice] = useState<{
    financeInvoiceId: Id<"financeInvoices">;
    number: string;
    currentOrderId?: Id<"orders"> | null;
  } | null>(null);

  const [statusFilter, setStatusFilter] = useState<FilterStatus>("all");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [dateField, setDateField] = useState<DateField>("issueDate");
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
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

  function applyDatePreset(preset: DatePreset) {
    setDatePreset(preset);
    if (preset === "custom") return;
    const { from, to } = getPresetDates(preset);
    setDateFrom(from);
    setDateTo(to);
  }

  const filteredRows = useMemo(() => {
    const rows = dashboard?.rows ?? [];
    const q = search.trim().toLowerCase();

    return rows.filter((r) => {
      if (statusFilter === "verified" && r.verificationStatus !== "verified") return false;
      if (
        statusFilter === "needs_review" &&
        r.verificationStatus !== "suggested" &&
        r.verificationStatus !== "discrepancy"
      ) {
        return false;
      }
      if (statusFilter === "unpaid" && r.verificationStatus !== "unpaid") return false;
      if (statusFilter === "overdue" && !r.isOverdue) return false;

      if (kindFilter !== "all" && r.kind.toLowerCase() !== kindFilter) return false;

      const targetDate = dateField === "issueDate" ? r.issueDate : r.paymentTo;
      if (dateFrom && (!targetDate || targetDate < dateFrom)) return false;
      if (dateTo && (!targetDate || targetDate > dateTo)) return false;

      if (q) {
        const hay = `${r.number} ${r.buyerName} ${r.buyerTaxNo ?? ""} ${r.orderNumber ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dashboard?.rows, statusFilter, kindFilter, dateField, dateFrom, dateTo, search]);

  const filteredKpi = useMemo(() => {
    let totalAmount = 0;
    let paidAmount = 0;
    let paidCount = 0;
    let unpaidAmount = 0;
    let unpaidCount = 0;
    let overdueAmount = 0;
    let overdueCount = 0;

    for (const r of filteredRows) {
      totalAmount += r.totalBrutto;
      if (r.verificationStatus === "verified") {
        paidAmount += r.totalBrutto;
        paidCount += 1;
      } else {
        unpaidAmount += r.totalBrutto;
        unpaidCount += 1;
        if (r.isOverdue) {
          overdueAmount += r.totalBrutto;
          overdueCount += 1;
        }
      }
    }

    return {
      count: filteredRows.length,
      totalAmount: Math.round(totalAmount * 100) / 100,
      paidAmount: Math.round(paidAmount * 100) / 100,
      paidCount,
      unpaidAmount: Math.round(unpaidAmount * 100) / 100,
      unpaidCount,
      overdueAmount: Math.round(overdueAmount * 100) / 100,
      overdueCount,
    };
  }, [filteredRows]);

  async function handleSyncBank() {
    try {
      setBusyAction("sync-bank");
      const res = await syncBankTransactions({});
      toast.success(`Pobrano ${res.fetchedCount} transakcji bankowych (nowych: ${res.inserted}).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd synchronizacji z bankiem.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSyncFakturownia() {
    try {
      setBusyAction("sync-fk");
      const res = await syncFakturowniaInvoices({ period: "last_90_days" });
      toast.success(`Zsynchronizowano ${res.fetched} faktur z Fakturowni.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd synchronizacji z Fakturownią.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunVerification() {
    try {
      setBusyAction("verify");
      const ver = await runVerification({});
      toast.success(
        `Zweryfikowano: ${ver.verified}, do potwierdzenia: ${ver.suggested}, rozbieżności: ${ver.discrepancy}.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd weryfikacji płatności.");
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
      await syncFakturowniaInvoices({ period: "last_90_days" });
      const ver = await runVerification({});
      toast.success(
        `Zaktualizowano i zweryfikowano (${ver.verified} opłaconych, ${ver.suggested} do potwierdzenia).`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd podczas synchronizacji.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleMarkPaidInFakturownia(invoiceId: Id<"financeInvoices">) {
    try {
      setBusyAction(`paid-${invoiceId}`);
      await markInvoicePaidInFakturownia({ financeInvoiceId: invoiceId });
      toast.success("Faktura została oznaczona jako opłacona w Fakturowni.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się oznaczyć faktury jako opłaconej.");
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <>
      {/* Fluent Ribbon */}
      <div className="fluent-ribbon">
        <RibbonGroup label="Widok">
          <RibbonBtn
            icon={<FileText size={20} />}
            label={`Faktury (${dashboard?.rows.length ?? 0})`}
            active={viewTab === "invoices"}
            onClick={() => setViewTab("invoices")}
          />
          <RibbonBtn
            icon={<Landmark size={20} />}
            label={`Wpływy bankowe (${dashboard?.summary.unmatchedCreditsCount ?? 0})`}
            active={viewTab === "bank"}
            onClick={() => setViewTab("bank")}
          />
        </RibbonGroup>

        <RibbonGroup label="Fakturownia">
          <RibbonBtn
            icon={<RefreshCw size={20} className={busyAction === "sync-fk" ? "animate-spin" : ""} />}
            label={busyAction === "sync-fk" ? "Pobieranie..." : "Synchronizuj faktury"}
            disabled={busyAction !== null}
            onClick={handleSyncFakturownia}
          />
        </RibbonGroup>

        <RibbonGroup label="Bank i weryfikacja">
          <RibbonBtn
            icon={<Building2 size={20} />}
            label="Połącz bank"
            disabled={configStatus !== null && !configStatus.configured}
            onClick={() => setConnectOpen(true)}
          />
          <RibbonBtn
            icon={<RefreshCw size={20} className={busyAction === "sync-bank" ? "animate-spin" : ""} />}
            label={busyAction === "sync-bank" ? "Pobieranie..." : "Synchronizuj bank"}
            disabled={busyAction !== null || activeConnections.length === 0}
            onClick={handleSyncBank}
          />
          <RibbonBtn
            icon={<ShieldCheck size={20} />}
            label={busyAction === "sync-all" || busyAction === "verify" ? "Weryfikacja..." : "Odśwież i zweryfikuj"}
            primary
            disabled={busyAction !== null}
            onClick={activeConnections.length > 0 ? handleSyncAll : handleRunVerification}
          />
        </RibbonGroup>
      </div>

      <main
        className="fluent-content"
        style={{
          width: "100%",
          padding: "12px 14px 80px",
          display: "flex",
          flexDirection: "column",
          gap: 12,
        }}
      >
          {/* Nagłówek sekcji */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: "var(--text-primary)", display: "flex", alignItems: "center", gap: 8 }}>
                <FileText size={19} style={{ color: "var(--text-accent)" }} />
                <span>Finanse — Zestawienie faktur i płatności</span>
              </h1>
              <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 2 }}>
                Wszystkie faktury z Fakturowni i zleceń CRM z powiązaniem ze zleceniami oraz filtracją po datach.
              </div>
            </div>

            {activeConnections.length > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                {activeConnections.map((conn) => (
                  <span
                    key={conn._id}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "4px 9px",
                      borderRadius: 6,
                      fontSize: 11.5,
                      fontWeight: 600,
                      background: "var(--tone-success-bg)",
                      color: "var(--tone-success)",
                      border: "1px solid var(--tone-success-border)",
                    }}
                  >
                    ● {conn.aspspName} ({conn.accounts.length})
                    <button
                      type="button"
                      onClick={() => revokeConnection({ connectionId: conn._id })}
                      title="Rozłącz bank"
                      style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-accent)", fontWeight: 700, padding: 0, marginLeft: 2 }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {viewTab === "invoices" ? (
            <>
              {/* Karty KPI dla przefiltrowanego zakresu */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(195px, 1fr))",
                  gap: 10,
                }}
              >
                <div
                  style={{
                    background: "var(--bg-surface)",
                    border: "1px solid var(--border-default)",
                    borderRadius: 8,
                    padding: "12px 14px",
                  }}
                >
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-muted)" }}>
                    Wartość faktur ({filteredKpi.count})
                  </div>
                  <div style={{ fontFamily: "var(--mono)", fontSize: 20, fontWeight: 700, color: "var(--text-primary)", marginTop: 4 }}>
                    {formatPLN(filteredKpi.totalAmount)}
                  </div>
                </div>

                <div
                  style={{
                    background: "var(--bg-surface)",
                    border: "1px solid var(--border-default)",
                    borderRadius: 8,
                    padding: "12px 14px",
                  }}
                >
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--tone-success)" }}>
                    Opłacone ({filteredKpi.paidCount})
                  </div>
                  <div style={{ fontFamily: "var(--mono)", fontSize: 20, fontWeight: 700, color: "var(--tone-success)", marginTop: 4 }}>
                    {formatPLN(filteredKpi.paidAmount)}
                  </div>
                </div>

                <div
                  style={{
                    background: "var(--bg-surface)",
                    border: "1px solid var(--border-default)",
                    borderRadius: 8,
                    padding: "12px 14px",
                  }}
                >
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-muted)" }}>
                    Do zapłaty / weryfikacji ({filteredKpi.unpaidCount})
                  </div>
                  <div style={{ fontFamily: "var(--mono)", fontSize: 20, fontWeight: 700, color: "var(--text-primary)", marginTop: 4 }}>
                    {formatPLN(filteredKpi.unpaidAmount)}
                  </div>
                </div>

                <div
                  style={{
                    background: "var(--bg-surface)",
                    border: "1px solid var(--border-default)",
                    borderRadius: 8,
                    padding: "12px 14px",
                  }}
                >
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-accent)" }}>
                    Po terminie ({filteredKpi.overdueCount})
                  </div>
                  <div style={{ fontFamily: "var(--mono)", fontSize: 20, fontWeight: 700, color: "var(--text-accent)", marginTop: 4 }}>
                    {formatPLN(filteredKpi.overdueAmount)}
                  </div>
                </div>
              </div>

              {/* Panel filtrów dat, typu, statusu i wyszukiwania */}
              <div
                style={{
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border-default)",
                  borderRadius: 9,
                  padding: "12px 14px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                {/* Rząd 1: Filtry po datach */}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11.5, fontWeight: 700, color: "var(--text-secondary)" }}>
                      <Calendar size={13} style={{ color: "var(--text-accent)" }} />
                      Zakres dat:
                    </span>

                    <div style={{ display: "inline-flex", padding: 2, borderRadius: 6, background: "var(--bg-nested)", border: "1px solid var(--border-subtle)", gap: 2 }}>
                      {(
                        [
                          ["issueDate", "Wystawienie"],
                          ["paymentTo", "Termin płatności"],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setDateField(key)}
                          style={{
                            padding: "3px 8px",
                            borderRadius: 4,
                            border: "none",
                            fontSize: 11,
                            fontWeight: 600,
                            cursor: "pointer",
                            background: dateField === key ? "var(--accent-primary)" : "transparent",
                            color: dateField === key ? "var(--text-on-primary)" : "var(--text-dim)",
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
                      {(
                        [
                          ["all", "Wszystkie"],
                          ["this_month", "Ten miesiąc"],
                          ["prev_month", "Poprzedni"],
                          ["last_30", "30 dni"],
                          ["this_year", "Ten rok"],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => applyDatePreset(key)}
                          style={pillBtn(datePreset === key)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 11, color: "var(--text-dim)" }}>Od:</span>
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => {
                        setDatePreset("custom");
                        setDateFrom(e.target.value);
                      }}
                      className="fluent-input"
                      style={{ padding: "4px 8px", fontSize: 12, width: 135 }}
                    />
                    <span style={{ fontSize: 11, color: "var(--text-dim)" }}>Do:</span>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => {
                        setDatePreset("custom");
                        setDateTo(e.target.value);
                      }}
                      className="fluent-input"
                      style={{ padding: "4px 8px", fontSize: 12, width: 135 }}
                    />
                    {(dateFrom || dateTo) && (
                      <button
                        type="button"
                        onClick={() => applyDatePreset("all")}
                        title="Wyczyść daty"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                          padding: "4px 8px",
                          borderRadius: 6,
                          border: "1px solid var(--border-default)",
                          background: "var(--bg-nested)",
                          color: "var(--text-secondary)",
                          fontSize: 11,
                          cursor: "pointer",
                        }}
                      >
                        <X size={11} /> Wyczyść
                      </button>
                    )}
                  </div>
                </div>

                {/* Rząd 2: Typ dokumentu, Status i Wyszukiwarka */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    flexWrap: "wrap",
                    paddingTop: 8,
                    borderTop: "1px solid var(--border-subtle)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <div style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
                      {(
                        [
                          ["all", "Wszystkie statusy"],
                          ["unpaid", "Nieopłacone"],
                          ["overdue", "Po terminie"],
                          ["needs_review", "Do potwierdzenia"],
                          ["verified", "Opłacone"],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setStatusFilter(key)}
                          style={pillBtn(statusFilter === key)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <select
                      value={kindFilter}
                      onChange={(e) => setKindFilter(e.target.value as KindFilter)}
                      className="fluent-input"
                      style={{ padding: "4px 8px", fontSize: 11.5 }}
                    >
                      <option value="all">Wszystkie typy faktur</option>
                      <option value="vat">Faktura VAT</option>
                      <option value="advance">Zaliczka</option>
                      <option value="final">Faktura końcowa</option>
                      <option value="proforma">Proforma</option>
                    </select>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 7,
                      padding: "5px 10px",
                      borderRadius: 6,
                      background: "var(--bg-input)",
                      border: "1px solid var(--border-default)",
                      minWidth: 250,
                      flex: "0 1 320px",
                    }}
                  >
                    <Search size={13.5} style={{ color: "var(--text-muted)" }} />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Szukaj faktury, klienta, NIP, zlecenia..."
                      style={{
                        width: "100%",
                        border: "none",
                        outline: "none",
                        background: "transparent",
                        color: "var(--text-primary)",
                        fontSize: 12,
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Tabela faktur */}
              <div
                style={{
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border-default)",
                  borderRadius: 9,
                  overflow: "hidden",
                }}
              >
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                    <thead>
                      <tr
                        style={{
                          background: "var(--bg-nested)",
                          borderBottom: "1px solid var(--border-default)",
                          textAlign: "left",
                          fontSize: 11,
                          color: "var(--text-muted)",
                          textTransform: "uppercase",
                          letterSpacing: "0.03em",
                        }}
                      >
                        <th style={{ padding: "10px 12px", fontWeight: 700 }}>Dokument</th>
                        <th style={{ padding: "10px 12px", fontWeight: 700 }}>Powiązane zlecenie</th>
                        <th style={{ padding: "10px 12px", fontWeight: 700 }}>Klient</th>
                        <th style={{ padding: "10px 12px", fontWeight: 700 }}>Wystawiono</th>
                        <th style={{ padding: "10px 12px", fontWeight: 700 }}>Termin płatności</th>
                        <th style={{ padding: "10px 12px", fontWeight: 700, textAlign: "right" }}>Kwota brutto</th>
                        <th style={{ padding: "10px 12px", fontWeight: 700 }}>Status</th>
                        <th style={{ padding: "10px 12px", fontWeight: 700, textAlign: "right" }}>Akcje</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!dashboard ? (
                        <tr>
                          <td colSpan={8} style={{ padding: 28, textAlign: "center", color: "var(--text-dim)" }}>
                            Ładowanie zestawienia faktur…
                          </td>
                        </tr>
                      ) : filteredRows.length === 0 ? (
                        <tr>
                          <td colSpan={8} style={{ padding: 32, textAlign: "center", color: "var(--text-dim)" }}>
                            Brak faktur spełniających wybrane kryteria. Użyj przycisku <strong>Synchronizuj faktury</strong> w wstążce, aby pobrać dokumenty z Fakturowni.
                          </td>
                        </tr>
                      ) : (
                        filteredRows.map((row) => {
                          const overdueDays = row.isOverdue ? daysOverdue(row.paymentTo) : 0;
                          return (
                            <tr
                              key={row.rowKey}
                              style={{ borderBottom: "1px solid var(--border-subtle)" }}
                            >
                              <td style={{ padding: "10px 12px" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                  {row.viewUrl ? (
                                    <a
                                      href={row.viewUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      style={{
                                        fontWeight: 700,
                                        color: "var(--text-primary)",
                                        textDecoration: "none",
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 4,
                                      }}
                                    >
                                      {row.number}
                                      <ExternalLink size={11} style={{ color: "var(--text-muted)" }} />
                                    </a>
                                  ) : (
                                    <span style={{ fontWeight: 700, color: "var(--text-primary)" }}>
                                      {row.number}
                                    </span>
                                  )}
                                  <span
                                    style={{
                                      fontSize: 10,
                                      fontWeight: 700,
                                      padding: "1px 6px",
                                      borderRadius: 4,
                                      background: "var(--bg-elevated)",
                                      color: "var(--text-secondary)",
                                      border: "1px solid var(--border-default)",
                                    }}
                                  >
                                    {getKindLabel(row.kind)}
                                  </span>
                                </div>
                                {row.sharepointWebUrl && (
                                  <a
                                    href={row.sharepointWebUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 4,
                                      fontSize: 10.5,
                                      fontWeight: 600,
                                      color: "var(--tone-info-strong)",
                                      textDecoration: "none",
                                      marginTop: 2,
                                    }}
                                  >
                                    <FolderOpen size={10.5} />
                                    PDF (Dysk)
                                  </a>
                                )}
                              </td>

                              <td style={{ padding: "10px 12px" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                  {row.orderId && row.orderNumber ? (
                                    <Link
                                      href={`/admin/zlecenia/${row.orderId}`}
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 4,
                                        padding: "2px 8px",
                                        borderRadius: 5,
                                        background: "var(--bg-nested)",
                                        border: "1px solid var(--border-default)",
                                        color: "var(--text-primary)",
                                        fontFamily: "var(--mono)",
                                        fontSize: 11.5,
                                        fontWeight: 700,
                                        textDecoration: "none",
                                      }}
                                    >
                                      {row.orderNumber}
                                    </Link>
                                  ) : (
                                    <span style={{ fontSize: 11.5, color: "var(--text-dim)" }}>Brak</span>
                                  )}

                                  {row.financeInvoiceId && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setLinkingInvoice({
                                          financeInvoiceId: row.financeInvoiceId!,
                                          number: row.number,
                                          currentOrderId: row.orderId,
                                        })
                                      }
                                      title={row.orderId ? "Zmień powiązane zlecenie" : "Powiąż ze zleceniem"}
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: 3,
                                        padding: "2px 6px",
                                        borderRadius: 4,
                                        border: "1px solid var(--border-default)",
                                        background: "var(--bg-input)",
                                        color: "var(--text-secondary)",
                                        fontSize: 10.5,
                                        fontWeight: 600,
                                        cursor: "pointer",
                                      }}
                                    >
                                      <Link2 size={10.5} />
                                      {!row.orderId && "Powiąż"}
                                    </button>
                                  )}
                                </div>
                              </td>

                              <td style={{ padding: "10px 12px" }}>
                                <div style={{ fontWeight: 600, color: "var(--text-primary)" }}>{row.buyerName}</div>
                                {row.buyerTaxNo && (
                                  <div style={{ fontSize: 10.5, color: "var(--text-dim)", fontFamily: "var(--mono)" }}>
                                    NIP: {row.buyerTaxNo}
                                  </div>
                                )}
                              </td>

                              <td style={{ padding: "10px 12px", fontFamily: "var(--mono)", fontSize: 12, color: "var(--text-secondary)" }}>
                                {row.issueDate || "—"}
                              </td>

                              <td style={{ padding: "10px 12px", fontFamily: "var(--mono)", fontSize: 12 }}>
                                <div style={{ color: row.isOverdue ? "var(--text-accent)" : "var(--text-secondary)", fontWeight: row.isOverdue ? 700 : 400 }}>
                                  {row.paymentTo || "—"}
                                </div>
                                {overdueDays > 0 && (
                                  <div style={{ fontSize: 10, color: "var(--text-accent)" }}>
                                    +{overdueDays} dni po terminie
                                  </div>
                                )}
                              </td>

                              <td style={{ padding: "10px 12px", textAlign: "right", fontFamily: "var(--mono)" }}>
                                <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>
                                  {formatPLN(row.totalBrutto, row.currency)}
                                </div>
                                {row.paidAmount > 0 && row.paidAmount < row.totalBrutto && (
                                  <div style={{ fontSize: 10.5, color: "var(--tone-success)" }}>
                                    Wpłacono: {formatPLN(row.paidAmount, row.currency)}
                                  </div>
                                )}
                              </td>

                              <td style={{ padding: "10px 12px" }}>
                                <StatusPill status={row.verificationStatus} isOverdue={row.isOverdue} />
                              </td>

                              <td style={{ padding: "10px 12px", textAlign: "right" }}>
                                <div style={{ display: "inline-flex", gap: 5, flexWrap: "wrap", justifyContent: "flex-end" }}>
                                  {row.financeInvoiceId && row.verificationStatus === "suggested" && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        confirmVerification({ financeInvoiceId: row.financeInvoiceId! }).then(() =>
                                          toast.success(`Potwierdzono opłacenie ${row.number}`)
                                        )
                                      }
                                      style={{
                                        padding: "4px 8px",
                                        borderRadius: 5,
                                        border: "none",
                                        background: "var(--accent-primary)",
                                        color: "var(--text-on-primary)",
                                        fontSize: 11,
                                        fontWeight: 600,
                                        cursor: "pointer",
                                      }}
                                    >
                                      Potwierdź
                                    </button>
                                  )}

                                  {row.financeInvoiceId &&
                                    row.verificationStatus !== "verified" &&
                                    (dashboard?.unmatchedCredits.length ?? 0) > 0 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setManualInvoice({
                                            _id: row.financeInvoiceId!,
                                            number: row.number,
                                            buyerName: row.buyerName,
                                            totalBrutto: row.totalBrutto,
                                            currency: row.currency,
                                          })
                                        }
                                        style={{
                                          padding: "4px 8px",
                                          borderRadius: 5,
                                          border: "1px solid var(--border-default)",
                                          background: "var(--bg-nested)",
                                          color: "var(--text-primary)",
                                          fontSize: 11,
                                          fontWeight: 600,
                                          cursor: "pointer",
                                        }}
                                      >
                                        Dopasuj
                                      </button>
                                    )}

                                  {row.financeInvoiceId && row.fakturowniaStatus !== "paid" && (
                                    <button
                                      type="button"
                                      disabled={busyAction === `paid-${row.financeInvoiceId}`}
                                      onClick={() => handleMarkPaidInFakturownia(row.financeInvoiceId!)}
                                      style={{
                                        padding: "4px 8px",
                                        borderRadius: 5,
                                        border: "1px solid var(--border-default)",
                                        background: "var(--bg-input)",
                                        color: "var(--text-secondary)",
                                        fontSize: 11,
                                        fontWeight: 600,
                                        cursor: "pointer",
                                      }}
                                    >
                                      {busyAction === `paid-${row.financeInvoiceId}` ? "..." : "Opłacona"}
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            /* Widok Wpływy bankowe i połączenia Enable Banking */
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {configStatus && !configStatus.configured && (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 8,
                    border: "1px solid var(--border-default)",
                    borderLeft: "4px solid var(--text-accent)",
                    background: "var(--bg-surface)",
                    fontSize: 12.5,
                    color: "var(--text-secondary)",
                  }}
                >
                  <strong>Konfiguracja Enable Banking:</strong> Ustaw w Convex zmienne{" "}
                  <code>ENABLE_BANKING_APP_ID</code> oraz <code>ENABLE_BANKING_PRIVATE_KEY</code>, aby pobierać transakcje bezpośrednio z banku.
                </div>
              )}

              <div
                style={{
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border-default)",
                  borderRadius: 9,
                  padding: 14,
                }}
              >
                <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--text-primary)", marginBottom: 10 }}>
                  Nierozliczone wpływy bankowe ({dashboard?.unmatchedCredits.length ?? 0})
                </div>

                {(dashboard?.unmatchedCredits.length ?? 0) === 0 ? (
                  <div style={{ fontSize: 12.5, color: "var(--text-dim)", padding: "12px 0" }}>
                    Brak nierozliczonych wpływów bankowych.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {dashboard?.unmatchedCredits.map((tx) => (
                      <div
                        key={tx._id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 12,
                          padding: "9px 11px",
                          borderRadius: 7,
                          background: "var(--bg-nested)",
                          border: "1px solid var(--border-subtle)",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--text-primary)" }}>
                            {tx.debtorName || "Nieznany nadawca"}{" "}
                            <span style={{ fontWeight: 400, color: "var(--text-dim)", fontSize: 11.5 }}>
                              · {tx.bookingDate}
                            </span>
                          </div>
                          <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 2 }}>
                            {tx.remittanceInformation || "Brak tytułu przelewu"}
                          </div>
                        </div>
                        <div style={{ fontFamily: "var(--mono)", fontSize: 13, fontWeight: 700, color: "var(--tone-success)", flexShrink: 0 }}>
                          +{formatPLN(tx.amount, tx.currency)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
      </main>

      <ConnectBankModal isOpen={connectOpen} onClose={() => setConnectOpen(false)} />

      {manualInvoice && (
        <ManualMatchModal
          invoice={manualInvoice}
          transactions={(dashboard?.unmatchedCredits ?? []) as UnmatchedCreditTx[]}
          onClose={() => setManualInvoice(null)}
        />
      )}

      {linkingInvoice && (
        <LinkOrderModal
          invoiceNumber={linkingInvoice.number}
          currentOrderId={linkingInvoice.currentOrderId}
          orders={dashboard?.orderOptions ?? []}
          onSelect={async (orderId) => {
            await linkInvoiceToOrder({
              financeInvoiceId: linkingInvoice.financeInvoiceId,
              orderId,
            });
            toast.success(
              orderId
                ? `Powiązano fakturę ${linkingInvoice.number} ze zleceniem`
                : `Odpięto zlecenie od faktury ${linkingInvoice.number}`
            );
          }}
          onClose={() => setLinkingInvoice(null)}
        />
      )}
    </>
  );
}

export default function FinansePage() {
  return (
    <PermissionGate resource="finanse" action="read">
      <FinanseContent />
    </PermissionGate>
  );
}
