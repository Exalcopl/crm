"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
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
import { FinansePinGate } from "./_components/FinansePinGate";
import {
  InvoiceDetailDrawer,
  type FinanceDrawerRow,
} from "./_components/InvoiceDetailDrawer";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  FolderOpen,
  Landmark,
  Layers,
  Link2,
  List,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";

type ViewTab = "invoices" | "bank";
type CategoryFilter = "all" | "sales" | "purchase" | "cost";
type FilterStatus = "all" | "unassigned" | "unpaid" | "overdue" | "verified";

function shortenKsefId(id: string): string {
  if (id.length <= 16) return id;
  return `${id.slice(0, 8)}…${id.slice(-6)}`;
}

function getCategoryMeta(category?: string): {
  label: string;
  bg: string;
  color: string;
  border: string;
} {
  switch (category) {
    case "purchase":
      return {
        label: "Zakupowa",
        bg: "rgba(37, 99, 235, 0.10)",
        color: "#1d4ed8",
        border: "rgba(37, 99, 235, 0.28)",
      };
    case "cost":
      return {
        label: "Kosztowa",
        bg: "rgba(217, 119, 6, 0.10)",
        color: "#b45309",
        border: "rgba(217, 119, 6, 0.28)",
      };
    default:
      return {
        label: "Sprzedażowa",
        bg: "var(--tone-success-bg)",
        color: "var(--tone-success)",
        border: "var(--tone-success-border)",
      };
  }
}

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

function FinanseContent() {
  const dashboard = useQuery(api.finance.getFinanceDashboardData);
  const connections = useQuery(api.enableBankingDb.listConnections);

  const getConfigStatus = useAction(api.enableBanking.getConfigStatus);
  const getKsefConfigStatus = useAction(api.ksef.getKsefConfigStatus);
  const syncBankTransactions = useAction(api.enableBanking.syncBankTransactions);
  const syncFakturowniaInvoices = useAction(api.finance.syncFakturowniaInvoices);
  const syncKsefInvoices = useAction(api.ksef.syncKsefInvoices);
  const markInvoicePaidInFakturownia = useAction(api.finance.markInvoicePaidInFakturownia);
  const runVerification = useMutation(api.finance.runVerification);
  const confirmVerification = useMutation(api.finance.confirmVerification);
  const linkInvoiceToOrder = useMutation(api.finance.linkInvoiceToOrder);
  const createInvoiceCategory = useMutation(api.finance.createInvoiceCategory);
  const updateInvoiceCategory = useMutation(api.finance.updateInvoiceCategory);
  const revokeConnection = useMutation(api.enableBankingDb.revokeConnection);

  const [configStatus, setConfigStatus] = useState<{
    configured: boolean;
    hasAppId: boolean;
    hasPrivateKey: boolean;
    redirectUrl: string | null;
  } | null>(null);
  const [ksefConfigStatus, setKsefConfigStatus] = useState<{
    configured: boolean;
    hasNip: boolean;
    hasToken: boolean;
    env: "prod" | "test";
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
    currentCategoryId?: Id<"financeInvoiceCategories"> | null;
  } | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [statusFilter, setStatusFilter] = useState<FilterStatus>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [search, setSearch] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [groupByOrder, setGroupByOrder] = useState(true);
  const [amountSort, setAmountSort] = useState<"none" | "desc" | "asc">("none");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  function toggleAmountSort() {
    setAmountSort((prev) =>
      prev === "none" ? "desc" : prev === "desc" ? "asc" : "none"
    );
  }
  const searchParams = useSearchParams();
  const deepLinkInvoiceId = searchParams.get("invoice");
  const handledDeepLinkRef = useRef<string | null>(null);

  useEffect(() => {
    if (!deepLinkInvoiceId || !dashboard?.rows) return;
    if (handledDeepLinkRef.current === deepLinkInvoiceId) return;

    const target = dashboard.rows.find(
      (r) =>
        r.financeInvoiceId === deepLinkInvoiceId ||
        r.rowKey === `inv-${deepLinkInvoiceId}`
    );
    if (target) {
      handledDeepLinkRef.current = deepLinkInvoiceId;
      setViewTab("invoices");
      setCategoryFilter("all");
      setStatusFilter(target.orderId ? "all" : "unassigned");
      setDateFrom("");
      setDateTo("");
      setSearch("");
      setSelectedRowKey(target.rowKey);
      if (target.orderId) {
        setCollapsedGroups((prev) => ({ ...prev, [String(target.orderId)]: false }));
      } else {
        setCollapsedGroups((prev) => ({ ...prev, __unassigned__: false }));
      }
    }
  }, [deepLinkInvoiceId, dashboard?.rows]);

  function toggleGroup(groupKey: string) {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupKey]: !prev[groupKey],
    }));
  }

  useEffect(() => {
    getConfigStatus()
      .then(setConfigStatus)
      .catch(() => {
        /* ignore */
      });
    getKsefConfigStatus()
      .then(setKsefConfigStatus)
      .catch(() => {
        /* ignore */
      });
  }, [getConfigStatus, getKsefConfigStatus]);

  const activeConnections = useMemo(
    () => (connections ?? []).filter((c) => c.status === "active"),
    [connections]
  );

  const hasActiveFilters =
    categoryFilter !== "all" ||
    statusFilter !== "all" ||
    dateFrom !== "" ||
    dateTo !== "" ||
    search.trim() !== "";

  function resetFilters() {
    setCategoryFilter("all");
    setStatusFilter("all");
    setDateFrom("");
    setDateTo("");
    setSearch("");
  }

  const categoryCounts = useMemo(() => {
    const rows = dashboard?.rows ?? [];
    let sales = 0;
    let purchase = 0;
    let cost = 0;
    for (const r of rows) {
      if (r.invoiceCategory === "purchase") purchase += 1;
      else if (r.invoiceCategory === "cost") cost += 1;
      else sales += 1;
    }
    return { all: rows.length, sales, purchase, cost };
  }, [dashboard?.rows]);

  const { assignedCount, unassignedCount } = useMemo(() => {
    const rows = dashboard?.rows ?? [];
    let assigned = 0;
    let unassigned = 0;
    for (const r of rows) {
      const rowCategory = r.invoiceCategory ?? "sales";
      if (categoryFilter !== "all" && rowCategory !== categoryFilter) continue;
      if (r.orderId) assigned += 1;
      else unassigned += 1;
    }
    return { assignedCount: assigned, unassignedCount: unassigned };
  }, [dashboard?.rows, categoryFilter]);

  const filteredRows = useMemo(() => {
    const rows = dashboard?.rows ?? [];
    const q = search.trim().toLowerCase();

    return rows.filter((r) => {
      const rowCategory = r.invoiceCategory ?? "sales";
      if (categoryFilter !== "all" && rowCategory !== categoryFilter) return false;

      if (statusFilter === "all" && !r.orderId) return false;
      if (statusFilter === "unassigned" && Boolean(r.orderId)) return false;
      if (statusFilter === "verified" && r.verificationStatus !== "verified") return false;
      if (statusFilter === "unpaid" && r.verificationStatus !== "unpaid") return false;
      if (statusFilter === "overdue" && !r.isOverdue) return false;

      if (dateFrom && (!r.issueDate || r.issueDate < dateFrom)) return false;
      if (dateTo && (!r.issueDate || r.issueDate > dateTo)) return false;

      if (q) {
        const hay = `${r.number} ${r.buyerName} ${r.buyerTaxNo ?? ""} ${r.orderNumber ?? ""} ${r.orderCustomLabel ?? ""} ${r.ksefId ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dashboard?.rows, categoryFilter, statusFilter, dateFrom, dateTo, search]);

  const sortedListRows = useMemo(() => {
    if (amountSort === "none") return filteredRows;
    return [...filteredRows].sort((a, b) =>
      amountSort === "desc"
        ? (b.totalBrutto || 0) - (a.totalBrutto || 0)
        : (a.totalBrutto || 0) - (b.totalBrutto || 0)
    );
  }, [filteredRows, amountSort]);

  const groupedOrders = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        orderId: Id<"orders"> | null;
        orderNumber: string | null;
        orderCustomLabel: string | null;
        rows: typeof filteredRows;
        latestIssueDate: string;
        totalByCurrency: Record<string, { brutto: number; netto: number; paid: number }>;
        verifiedCount: number;
        unpaidCount: number;
        reviewCount: number;
        overdueCount: number;
        buyerNames: Set<string>;
        buyerTaxNos: Set<string>;
      }
    >();

    for (const row of filteredRows) {
      const key = row.orderId ? String(row.orderId) : "__unassigned__";
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          orderId: row.orderId ?? null,
          orderNumber: row.orderNumber ?? null,
          orderCustomLabel: row.orderCustomLabel ?? null,
          rows: [],
          latestIssueDate: row.issueDate ?? "",
          totalByCurrency: {},
          verifiedCount: 0,
          unpaidCount: 0,
          reviewCount: 0,
          overdueCount: 0,
          buyerNames: new Set<string>(),
          buyerTaxNos: new Set<string>(),
        };
        groups.set(key, group);
      }
      group.rows.push(row);
      if (row.issueDate && row.issueDate > group.latestIssueDate) {
        group.latestIssueDate = row.issueDate;
      }
      const cur = row.currency || "PLN";
      if (!group.totalByCurrency[cur]) {
        group.totalByCurrency[cur] = { brutto: 0, netto: 0, paid: 0 };
      }
      group.totalByCurrency[cur].brutto += row.totalBrutto || 0;
      group.totalByCurrency[cur].netto += row.priceNetto || 0;
      group.totalByCurrency[cur].paid += row.paidAmount || 0;

      if (row.verificationStatus === "verified") group.verifiedCount += 1;
      else if (row.verificationStatus === "suggested" || row.verificationStatus === "discrepancy") {
        group.reviewCount += 1;
      } else {
        group.unpaidCount += 1;
      }
      if (row.isOverdue) group.overdueCount += 1;
      if (row.buyerName) group.buyerNames.add(row.buyerName);
      if (row.buyerTaxNo) group.buyerTaxNos.add(row.buyerTaxNo);
    }

    return Array.from(groups.values()).sort((a, b) => {
      if (a.orderId && !b.orderId) return -1;
      if (!a.orderId && b.orderId) return 1;
      return b.latestIssueDate.localeCompare(a.latestIssueDate);
    });
  }, [filteredRows]);

  const selectedRow = useMemo(
    () =>
      selectedRowKey
        ? (dashboard?.rows.find((r) => r.rowKey === selectedRowKey) ?? null)
        : null,
    [dashboard?.rows, selectedRowKey]
  );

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
      toast.success(
        res.deleted > 0
          ? `Zsynchronizowano ${res.fetched} faktur z Fakturowni (usunięto ${res.deleted} nieistniejących).`
          : `Zsynchronizowano ${res.fetched} faktur z Fakturowni.`
      );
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

  async function handleSyncKsef() {
    if (ksefConfigStatus && !ksefConfigStatus.configured) {
      toast.error(
        "Ustaw zmienne środowiskowe KSEF_NIP oraz KSEF_TOKEN w Convex, aby pobierać faktury bezpośrednio z KSeF."
      );
      return;
    }
    try {
      setBusyAction("sync-ksef");
      const res = await syncKsefInvoices({ daysBack: 90, includeExpenses: true });
      toast.success(
        `KSeF: pobrano ${res.salesFetched} sprzedażowych i ${res.expensesFetched} zakupowych (nowych: ${res.inserted}, zaktualizowanych: ${res.updated}).`
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Błąd synchronizacji bezpośrednio z KSeF."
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

  async function handleToggleExpenseCategory(
    financeInvoiceId: Id<"financeInvoices">,
    currentCategory: string
  ) {
    const nextCategory = currentCategory === "purchase" ? "cost" : "purchase";
    try {
      setBusyAction(`cat-${financeInvoiceId}`);
      await updateInvoiceCategory({
        financeInvoiceId,
        invoiceCategory: nextCategory,
      });
      toast.success(
        nextCategory === "purchase"
          ? "Oznaczono jako fakturę zakupową."
          : "Oznaczono jako fakturę kosztową."
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Nie udało się zmienić kategorii faktury."
      );
    } finally {
      setBusyAction(null);
    }
  }

  function renderInvoiceRow(row: (typeof filteredRows)[number], indented = false) {
    const overdueDays = row.isOverdue ? daysOverdue(row.paymentTo) : 0;
    const ks = row.ksefStatus?.toLowerCase();
    const inKsef = ks === "ok" || (Boolean(row.ksefId) && !ks);
    const isKsefProcessing = ks === "processing";
    const isKsefError = Boolean(ks) && ks !== "ok" && ks !== "processing";
    const isSelected = selectedRowKey === row.rowKey;
    return (
      <tr
        key={row.rowKey}
        onClick={() => setSelectedRowKey(row.rowKey)}
        style={{
          borderBottom: "1px solid var(--border-subtle)",
          cursor: "pointer",
          background: isSelected ? "rgba(37, 99, 235, 0.05)" : undefined,
        }}
      >
        <td
          style={{
            padding: indented ? "10px 12px 10px 28px" : "10px 12px",
            borderLeft: indented ? "3px solid transparent" : undefined,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            {row.viewUrl ? (
              <a
                href={row.viewUrl}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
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
            {(() => {
              const catMeta = getCategoryMeta(row.invoiceCategory);
              const isExpense = row.direction === "expense" && row.financeInvoiceId;
              if (isExpense && row.financeInvoiceId) {
                return (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleExpenseCategory(
                        row.financeInvoiceId!,
                        row.invoiceCategory ?? "cost"
                      );
                    }}
                    title="Kliknij, aby przełączyć między Zakupowa a Kosztowa"
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      padding: "1px 6px",
                      borderRadius: 4,
                      background: catMeta.bg,
                      color: catMeta.color,
                      border: `1px solid ${catMeta.border}`,
                      cursor: "pointer",
                    }}
                  >
                    {catMeta.label} ⇄
                  </button>
                );
              }
              return (
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: "1px 6px",
                    borderRadius: 4,
                    background: catMeta.bg,
                    color: catMeta.color,
                    border: `1px solid ${catMeta.border}`,
                  }}
                >
                  {catMeta.label}
                </span>
              );
            })()}
            {row.customCategoryName && (
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  padding: "1px 6px",
                  borderRadius: 4,
                  background: "rgba(37, 99, 235, 0.10)",
                  color: "#1d4ed8",
                  border: "1px solid rgba(37, 99, 235, 0.28)",
                }}
              >
                {row.customCategoryName}
              </span>
            )}
          </div>
          {row.sharepointWebUrl && (
            <a
              href={row.sharepointWebUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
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

        <td
          style={{ padding: "10px 8px", textAlign: "center", width: 52 }}
          onClick={(e) => e.stopPropagation()}
        >
          {inKsef ? (
            <button
              type="button"
              title={
                row.ksefId
                  ? `KSeF: ${row.ksefId} (kliknij, aby skopiować)`
                  : "W KSeF"
              }
              onClick={() => {
                if (!row.ksefId) return;
                navigator.clipboard
                  .writeText(row.ksefId)
                  .then(() => toast.success("Skopiowano numer KSeF"))
                  .catch(() => toast.error("Nie udało się skopiować."));
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 26,
                height: 26,
                borderRadius: 6,
                background: "rgba(37, 99, 235, 0.10)",
                color: "#1d4ed8",
                border: "1px solid rgba(37, 99, 235, 0.28)",
                cursor: row.ksefId ? "pointer" : "default",
                padding: 0,
              }}
            >
              <ShieldCheck size={14} />
            </button>
          ) : isKsefProcessing ? (
            <span
              title="Przetwarzanie w KSeF"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 26,
                height: 26,
                borderRadius: 6,
                fontSize: 10,
                fontWeight: 700,
                background: "rgba(217, 119, 6, 0.12)",
                color: "#b45309",
                border: "1px solid rgba(217, 119, 6, 0.35)",
              }}
            >
              …
            </span>
          ) : isKsefError ? (
            <span
              title={`Błąd KSeF: ${row.ksefStatus ?? ""}`}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 26,
                height: 26,
                borderRadius: 6,
                fontSize: 11,
                fontWeight: 700,
                background: "rgba(166, 20, 46, 0.12)",
                color: "var(--text-accent)",
                border: "1px solid rgba(166, 20, 46, 0.35)",
              }}
            >
              !
            </span>
          ) : (
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>—</span>
          )}
        </td>

        <td
          style={{ padding: "10px 12px" }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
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
                    whiteSpace: "nowrap",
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
                      currentCategoryId: row.customCategoryId,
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
            {row.orderCustomLabel && (
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: "var(--text-secondary)",
                }}
              >
                {row.orderCustomLabel}
              </div>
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

        <td style={{ padding: "10px 12px", textAlign: "right", fontFamily: "var(--mono)", whiteSpace: "nowrap" }}>
          <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>
            {formatPLN(row.totalBrutto, row.currency)}
          </div>
          {row.priceNetto !== undefined && (
            <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
              Netto: {formatPLN(row.priceNetto, row.currency)}
            </div>
          )}
          {row.paidAmount > 0 && row.paidAmount < row.totalBrutto && (
            <div style={{ fontSize: 10.5, color: "var(--tone-success)" }}>
              Wpłacono: {formatPLN(row.paidAmount, row.currency)}
            </div>
          )}
        </td>

        <td style={{ padding: "10px 12px" }}>
          <StatusPill status={row.verificationStatus} isOverdue={row.isOverdue} />
        </td>

        <td
          style={{ padding: "10px 12px", textAlign: "right" }}
          onClick={(e) => e.stopPropagation()}
        >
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

            {row.financeInvoiceId &&
              row.fakturowniaId !== undefined &&
              row.fakturowniaStatus !== "paid" && (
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

        <RibbonGroup label="KSeF">
          <RibbonBtn
            icon={<ShieldCheck size={20} className={busyAction === "sync-ksef" ? "animate-spin" : ""} />}
            label={busyAction === "sync-ksef" ? "Pobieranie KSeF..." : "Pobierz z KSeF"}
            disabled={busyAction !== null}
            onClick={handleSyncKsef}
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
                <span>Finanse — Faktury i płatności</span>
              </h1>
              <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 2 }}>
                Wszystkie faktury z Fakturowni i zleceń CRM.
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
              {/* Jednoklikowy pasek filtrów */}
              <div
                style={{
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border-default)",
                  borderRadius: 9,
                  padding: "8px 10px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  {/* One-click: Kategoria (Sprzedażowe / Zakupowe / Kosztowe) */}
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 2,
                      padding: 2,
                      borderRadius: 7,
                      background: "var(--bg-nested)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    {(
                      [
                        ["all", `Wszystkie (${categoryCounts.all})`],
                        ["sales", `Sprzedażowe (${categoryCounts.sales})`],
                        ["cost", `Kosztowe (${categoryCounts.cost})`],
                      ] as const
                    ).map(([key, label]) => {
                      const active = categoryFilter === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setCategoryFilter(key)}
                          style={{
                            padding: "4px 9px",
                            borderRadius: 5,
                            border: "none",
                            fontSize: 11.5,
                            fontWeight: active ? 700 : 500,
                            cursor: "pointer",
                            background: active ? "var(--accent-primary)" : "transparent",
                            color: active ? "var(--text-on-primary)" : "var(--text-secondary)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  {/* One-click: Status */}
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 2,
                      padding: 2,
                      borderRadius: 7,
                      background: "var(--bg-nested)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    {(
                      [
                        ["all", `Przypisane (${assignedCount})`],
                        ["unpaid", "Nieopłacone"],
                        ["overdue", "Po terminie"],
                        ["unassigned", `Do przypisania (${unassignedCount})`],
                        ["verified", "Opłacone"],
                      ] as const
                    ).map(([key, label]) => {
                      const active = statusFilter === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setStatusFilter(key)}
                          style={{
                            padding: "4px 9px",
                            borderRadius: 5,
                            border: "none",
                            fontSize: 11.5,
                            fontWeight: active ? 700 : 500,
                            cursor: "pointer",
                            background: active ? "var(--accent-primary)" : "transparent",
                            color: active ? "var(--text-on-primary)" : "var(--text-secondary)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 11, color: "var(--text-dim)" }}>Od:</span>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    onClick={(e) => {
                      try {
                        e.currentTarget.showPicker?.();
                      } catch {
                        /* ignore */
                      }
                    }}
                    className="fluent-input"
                    style={{ padding: "4px 7px", fontSize: 11.5, width: 128, cursor: "pointer" }}
                  />
                  <span style={{ fontSize: 11, color: "var(--text-dim)" }}>Do:</span>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    onClick={(e) => {
                      try {
                        e.currentTarget.showPicker?.();
                      } catch {
                        /* ignore */
                      }
                    }}
                    className="fluent-input"
                    style={{ padding: "4px 7px", fontSize: 11.5, width: 128, cursor: "pointer" }}
                  />

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "4px 9px",
                      borderRadius: 6,
                      background: "var(--bg-input)",
                      border: "1px solid var(--border-default)",
                      width: 230,
                    }}
                  >
                    <Search size={13} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Szukaj faktury, klienta, NIP, nr KSeF..."
                      style={{
                        width: "100%",
                        border: "none",
                        outline: "none",
                        background: "transparent",
                        color: "var(--text-primary)",
                        fontSize: 11.5,
                      }}
                    />
                  </div>

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "4px 8px",
                        borderRadius: 6,
                        border: "1px solid var(--border-default)",
                        background: "var(--bg-nested)",
                        color: "var(--text-secondary)",
                        fontSize: 11.5,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <X size={12} /> Wyczyść
                    </button>
                  )}

                  {/* Przełącznik grupowania po zleceniu */}
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 2,
                      padding: 2,
                      borderRadius: 7,
                      background: "var(--bg-nested)",
                      border: "1px solid var(--border-subtle)",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setGroupByOrder(true)}
                      title="Grupuj faktury po zleceniu"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "4px 8px",
                        borderRadius: 5,
                        border: "none",
                        fontSize: 11.5,
                        fontWeight: groupByOrder ? 700 : 500,
                        cursor: "pointer",
                        background: groupByOrder ? "var(--accent-primary)" : "transparent",
                        color: groupByOrder ? "var(--text-on-primary)" : "var(--text-secondary)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <Layers size={12} /> Po zleceniu
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroupByOrder(false)}
                      title="Płaska lista faktur"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        padding: "4px 8px",
                        borderRadius: 5,
                        border: "none",
                        fontSize: 11.5,
                        fontWeight: !groupByOrder ? 700 : 500,
                        cursor: "pointer",
                        background: !groupByOrder ? "var(--accent-primary)" : "transparent",
                        color: !groupByOrder ? "var(--text-on-primary)" : "var(--text-secondary)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      <List size={12} /> Lista
                    </button>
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
                  flexShrink: 0,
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
                        <th style={{ padding: "10px 8px", fontWeight: 700, textAlign: "center", width: 52 }}>KSeF</th>
                        <th style={{ padding: "10px 12px", fontWeight: 700 }}>Powiązane zlecenie</th>
                        <th style={{ padding: "10px 12px", fontWeight: 700 }}>
                          {categoryFilter === "cost" || categoryFilter === "purchase"
                            ? "Dostawca (od kogo)"
                            : "Kontrahent"}
                        </th>
                        <th style={{ padding: "10px 12px", fontWeight: 700 }}>Wystawiono</th>
                        <th style={{ padding: "10px 12px", fontWeight: 700 }}>Termin płatności</th>
                        <th
                          style={{
                            padding: "10px 12px",
                            fontWeight: 700,
                            textAlign: "right",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {!groupByOrder ? (
                            <button
                              type="button"
                              onClick={toggleAmountSort}
                              title="Sortuj po kwocie brutto"
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                background: "none",
                                border: "none",
                                padding: 0,
                                font: "inherit",
                                fontWeight: 700,
                                textTransform: "uppercase",
                                letterSpacing: "0.03em",
                                color:
                                  amountSort !== "none"
                                    ? "var(--text-primary)"
                                    : "var(--text-muted)",
                                cursor: "pointer",
                              }}
                            >
                              Kwota
                              {amountSort === "desc" ? (
                                <ArrowDown size={13} />
                              ) : amountSort === "asc" ? (
                                <ArrowUp size={13} />
                              ) : (
                                <ArrowUpDown size={13} style={{ opacity: 0.6 }} />
                              )}
                            </button>
                          ) : (
                            "Kwota"
                          )}
                        </th>
                        <th style={{ padding: "10px 12px", fontWeight: 700 }}>Status</th>
                        <th style={{ padding: "10px 12px", fontWeight: 700, textAlign: "right" }}>Akcje</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!dashboard ? (
                        <tr>
                          <td colSpan={9} style={{ padding: 28, textAlign: "center", color: "var(--text-dim)" }}>
                            Ładowanie zestawienia faktur…
                          </td>
                        </tr>
                      ) : filteredRows.length === 0 ? (
                        <tr>
                          <td colSpan={9} style={{ padding: 32, textAlign: "center", color: "var(--text-dim)" }}>
                            {statusFilter === "all" && unassignedCount > 0 ? (
                              <div style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                                <span>
                                  Brak faktur przypisanych do zlecenia w tej kategorii ({unassignedCount} czeka na przypisanie).
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setStatusFilter("unassigned")}
                                  style={{
                                    padding: "6px 12px",
                                    borderRadius: 6,
                                    border: "none",
                                    background: "var(--accent-primary)",
                                    color: "var(--text-on-primary)",
                                    fontSize: 12,
                                    fontWeight: 600,
                                    cursor: "pointer",
                                  }}
                                >
                                  Pokaż Do przypisania ({unassignedCount})
                                </button>
                              </div>
                            ) : (
                              <>
                                Brak faktur spełniających wybrane kryteria. Użyj przycisku <strong>Synchronizuj faktury</strong> w wstążce, aby pobrać dokumenty z Fakturowni.
                              </>
                            )}
                          </td>
                        </tr>
                      ) : groupByOrder ? (
                        groupedOrders.map((group) => {
                          const isCollapsed = Boolean(collapsedGroups[group.key]);
                          const currencyEntries = Object.entries(group.totalByCurrency);
                          const singleBuyer =
                            group.buyerNames.size === 1 ? Array.from(group.buyerNames)[0] : null;
                          const singleTaxNo =
                            group.buyerTaxNos.size === 1 ? Array.from(group.buyerTaxNos)[0] : null;
                          const totalDocs = group.rows.length;
                          const allPaid = group.verifiedCount === totalDocs;
                          const settlement = group.orderId
                            ? dashboard?.orderSettlementByOrderId?.[String(group.orderId)] ?? null
                            : null;
                          const hasOrderProgress = Boolean(settlement && settlement.orderNetto > 0);

                          return (
                            <React.Fragment key={group.key}>
                              <tr
                                onClick={() => toggleGroup(group.key)}
                                style={{
                                  background: "var(--bg-nested)",
                                  borderTop: "1px solid var(--border-default)",
                                  borderBottom: "1px solid var(--border-default)",
                                  cursor: "pointer",
                                }}
                              >
                                <td
                                  colSpan={3}
                                  style={{
                                    padding: "9px 12px",
                                    borderLeft: group.orderId
                                      ? "3px solid var(--accent-primary)"
                                      : "3px solid var(--border-default)",
                                  }}
                                >
                                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                    <span
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        color: "var(--text-muted)",
                                      }}
                                    >
                                      {isCollapsed ? (
                                        <ChevronRight size={15} />
                                      ) : (
                                        <ChevronDown size={15} />
                                      )}
                                    </span>

                                    {group.orderId && group.orderNumber ? (
                                      <Link
                                        href={`/admin/zlecenia/${group.orderId}`}
                                        onClick={(e) => e.stopPropagation()}
                                        style={{
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: 5,
                                          padding: "2px 9px",
                                          borderRadius: 5,
                                          background: "var(--bg-surface)",
                                          border: "1px solid var(--border-default)",
                                          color: "var(--text-primary)",
                                          fontFamily: "var(--mono)",
                                          fontSize: 12,
                                          fontWeight: 700,
                                          textDecoration: "none",
                                          whiteSpace: "nowrap",
                                        }}
                                      >
                                        {group.orderNumber}
                                      </Link>
                                    ) : (
                                      <span
                                        style={{
                                          fontSize: 12,
                                          fontWeight: 700,
                                          color: "var(--text-secondary)",
                                        }}
                                      >
                                        Bez powiązanego zlecenia
                                      </span>
                                    )}

                                    {group.orderCustomLabel && (
                                      <span
                                        style={{
                                          fontSize: 12.5,
                                          fontWeight: 700,
                                          color: "var(--text-primary)",
                                        }}
                                      >
                                        {group.orderCustomLabel}
                                      </span>
                                    )}

                                    <span
                                      style={{
                                        fontSize: 11,
                                        fontWeight: 600,
                                        padding: "1px 7px",
                                        borderRadius: 999,
                                        background: "var(--bg-surface)",
                                        color: "var(--text-secondary)",
                                        border: "1px solid var(--border-subtle)",
                                      }}
                                    >
                                      {totalDocs} dok.
                                    </span>
                                  </div>
                                </td>

                                <td style={{ padding: "9px 12px" }}>
                                  {singleBuyer ? (
                                    <div>
                                      <div style={{ fontWeight: 600, fontSize: 12, color: "var(--text-primary)" }}>
                                        {singleBuyer}
                                      </div>
                                      {singleTaxNo && (
                                        <div
                                          style={{
                                            fontSize: 10.5,
                                            color: "var(--text-dim)",
                                            fontFamily: "var(--mono)",
                                          }}
                                        >
                                          NIP: {singleTaxNo}
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <span style={{ fontSize: 11.5, color: "var(--text-dim)" }}>
                                      {group.buyerNames.size} kontrahentów
                                    </span>
                                  )}
                                </td>

                                <td
                                  colSpan={2}
                                  style={{
                                    padding: "9px 12px",
                                    minWidth: 230,
                                  }}
                                >
                                  {hasOrderProgress && settlement ? (
                                    <div
                                      title={`Wartość netto (${
                                        settlement.orderValueSource === "fakturownia"
                                          ? settlement.fakturowniaOrderNumber
                                            ? `Fakturownia ${settlement.fakturowniaOrderNumber}`
                                            : "Fakturownia"
                                          : settlement.orderValueSource === "invoiced"
                                            ? "brak wartości zlecenia — wg faktur"
                                            : "zlecenie CRM"
                                      }): ${formatPLN(settlement.orderNetto, settlement.currency)} | Zafakturowano netto: ${formatPLN(settlement.invoicedNetto, settlement.currency)} (${settlement.invoicedPct}%) | Opłacono netto: ${formatPLN(settlement.paidNetto, settlement.currency)} (${settlement.paidPct}%, ${settlement.paidInvoicesCount}/${settlement.totalSalesInvoicesCount} faktur)`}
                                      style={{ display: "flex", flexDirection: "column", gap: 4, maxWidth: 320 }}
                                    >
                                      <div
                                        style={{
                                          display: "flex",
                                          alignItems: "baseline",
                                          justifyContent: "space-between",
                                          gap: 8,
                                          fontSize: 11,
                                        }}
                                      >
                                        <span
                                          style={{
                                            fontWeight: 700,
                                            color: settlement.isOverpaid
                                              ? "var(--text-accent)"
                                              : settlement.paidPct >= 100
                                                ? "var(--tone-success)"
                                                : "var(--text-primary)",
                                            whiteSpace: "nowrap",
                                          }}
                                        >
                                          Opłacono netto: {settlement.paidPct}%
                                          <span
                                            style={{
                                              marginLeft: 5,
                                              fontWeight: 500,
                                              fontSize: 10.5,
                                              color: "var(--text-dim)",
                                            }}
                                          >
                                            ({settlement.paidInvoicesCount}/{settlement.totalSalesInvoicesCount} fakt.)
                                          </span>
                                        </span>
                                        <span
                                          style={{
                                            fontFamily: "var(--mono)",
                                            fontSize: 10.5,
                                            fontWeight: 600,
                                            color: "var(--text-secondary)",
                                            whiteSpace: "nowrap",
                                          }}
                                        >
                                          {formatPLN(settlement.paidNetto, settlement.currency)} /{" "}
                                          {formatPLN(settlement.orderNetto, settlement.currency)}
                                        </span>
                                      </div>

                                      <div
                                        style={{
                                          position: "relative",
                                          height: 7,
                                          borderRadius: 999,
                                          background: "var(--bg-progress-track)",
                                          overflow: "hidden",
                                        }}
                                      >
                                        {settlement.invoicedPct > 0 && (
                                          <div
                                            style={{
                                              position: "absolute",
                                              top: 0,
                                              left: 0,
                                              bottom: 0,
                                              width: `${Math.min(100, Math.max(0, settlement.invoicedPct))}%`,
                                              background: "rgba(100, 116, 139, 0.28)",
                                              borderRadius: 999,
                                              transition: "width 200ms ease",
                                            }}
                                          />
                                        )}
                                        <div
                                          style={{
                                            position: "relative",
                                            height: "100%",
                                            width: `${Math.min(100, Math.max(0, settlement.paidPct))}%`,
                                            background: settlement.isOverpaid
                                              ? "var(--text-accent)"
                                              : settlement.paidPct >= 100
                                                ? "var(--tone-success)"
                                                : "var(--accent-primary)",
                                            borderRadius: 999,
                                            transition: "width 200ms ease",
                                          }}
                                        />
                                      </div>

                                      <div
                                        style={{
                                          display: "flex",
                                          alignItems: "center",
                                          justifyContent: "space-between",
                                          gap: 8,
                                          fontSize: 10,
                                          fontFamily: "var(--mono)",
                                          color: "var(--text-dim)",
                                        }}
                                      >
                                        <span>
                                          {settlement.orderValueSource === "fakturownia"
                                            ? settlement.fakturowniaOrderNumber
                                              ? `Zam. ${settlement.fakturowniaOrderNumber}`
                                              : "Zamówienie Fakturownia"
                                            : settlement.orderValueSource === "invoiced"
                                              ? "Brak wartości zlecenia (wg faktur)"
                                              : "Zlecenie CRM"}
                                          {settlement.orderValueSource !== "invoiced" &&
                                          settlement.invoicedNetto > 0 &&
                                          Math.abs(settlement.invoicedNetto - settlement.orderNetto) > 0.01
                                            ? ` · Zafakt.: ${settlement.invoicedPct}%`
                                            : ""}
                                        </span>
                                        {group.latestIssueDate && (
                                          <span>Ostatni: {group.latestIssueDate}</span>
                                        )}
                                      </div>
                                    </div>
                                  ) : (
                                    <span
                                      style={{
                                        fontFamily: "var(--mono)",
                                        fontSize: 11,
                                        color: "var(--text-dim)",
                                      }}
                                    >
                                      {group.latestIssueDate ? `Ostatni: ${group.latestIssueDate}` : ""}
                                    </span>
                                  )}
                                </td>

                                <td style={{ padding: "9px 12px", textAlign: "right", fontFamily: "var(--mono)" }}>
                                  {currencyEntries.map(([cur, totals]) => (
                                    <div key={cur}>
                                      <div style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 12.5 }}>
                                        {formatPLN(totals.brutto, cur)}
                                      </div>
                                      {totals.paid > 0 && totals.paid < totals.brutto && (
                                        <div style={{ fontSize: 10.5, color: "var(--tone-success)" }}>
                                          Opłacono: {formatPLN(totals.paid, cur)}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </td>

                                <td colSpan={2} style={{ padding: "9px 12px" }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                    {allPaid ? (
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
                                        <CheckCircle2 size={11} /> Wszystkie opłacone
                                      </span>
                                    ) : (
                                      <span
                                        style={{
                                          padding: "2px 8px",
                                          borderRadius: 5,
                                          fontSize: 11,
                                          fontWeight: 700,
                                          background: "var(--bg-surface)",
                                          color: "var(--text-secondary)",
                                          border: "1px solid var(--border-default)",
                                        }}
                                      >
                                        {group.verifiedCount}/{totalDocs} opłaconych
                                      </span>
                                    )}
                                    {group.overdueCount > 0 && (
                                      <span
                                        style={{
                                          padding: "2px 7px",
                                          borderRadius: 5,
                                          fontSize: 10.5,
                                          fontWeight: 700,
                                          background: "rgba(166, 20, 46, 0.12)",
                                          color: "var(--text-accent)",
                                          border: "1px solid rgba(166, 20, 46, 0.35)",
                                        }}
                                      >
                                        {group.overdueCount} po terminie
                                      </span>
                                    )}
                                  </div>
                                </td>
                              </tr>

                              {!isCollapsed &&
                                group.rows.map((row) => renderInvoiceRow(row, true))}
                            </React.Fragment>
                          );
                        })
                      ) : (
                        sortedListRows.map((row) => renderInvoiceRow(row, false))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            /* Widok Wpływy bankowe i połączenia Enable Banking */
            <div style={{ display: "flex", flexDirection: "column", gap: 12, flexShrink: 0 }}>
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

      <InvoiceDetailDrawer
        row={selectedRow as FinanceDrawerRow | null}
        onClose={() => setSelectedRowKey(null)}
        onOpenLinkOrder={(r) => {
          if (!r.financeInvoiceId) return;
          setLinkingInvoice({
            financeInvoiceId: r.financeInvoiceId,
            number: r.number,
            currentOrderId: r.orderId,
            currentCategoryId: r.customCategoryId,
          });
        }}
        onOpenMatch={(r) => {
          if (!r.financeInvoiceId) return;
          setManualInvoice({
            _id: r.financeInvoiceId,
            number: r.number,
            buyerName: r.buyerName,
            totalBrutto: r.totalBrutto,
            currency: r.currency,
          });
        }}
        onMarkPaid={handleMarkPaidInFakturownia}
        busyAction={busyAction}
        canMatch={(dashboard?.unmatchedCredits.length ?? 0) > 0}
      />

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
          currentCategoryId={linkingInvoice.currentCategoryId}
          orders={dashboard?.orderOptions ?? []}
          categories={dashboard?.categories ?? []}
          onCreateCategory={async (name) => {
            return await createInvoiceCategory({ name });
          }}
          onSave={async ({ orderId, customCategoryId }) => {
            await linkInvoiceToOrder({
              financeInvoiceId: linkingInvoice.financeInvoiceId,
              orderId,
              customCategoryId,
            });
            toast.success(
              orderId
                ? `Zapisano powiązanie faktury ${linkingInvoice.number}`
                : `Zaktualizowano fakturę ${linkingInvoice.number}`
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
      <FinansePinGate>
        <Suspense fallback={null}>
          <FinanseContent />
        </Suspense>
      </FinansePinGate>
    </PermissionGate>
  );
}
