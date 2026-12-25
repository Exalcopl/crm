"use client";

import Link from "next/link";
import React, { useEffect, useState } from "react";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Link2,
  Loader2,
  QrCode,
  ShieldCheck,
  X,
} from "lucide-react";

export interface FinanceDrawerRow {
  rowKey: string;
  financeInvoiceId: Id<"financeInvoices"> | null;
  fakturowniaId?: number;
  source?: string;
  number: string;
  kind: string;
  direction: string;
  invoiceCategory?: string;
  buyerName: string;
  buyerTaxNo?: string;
  issueDate: string;
  sellDate?: string;
  paymentTo?: string;
  paymentType?: string;
  description?: string;
  currency: string;
  priceNetto?: number;
  priceTax?: number;
  totalBrutto: number;
  paidAmount: number;
  ksefId?: string;
  ksefKind?: string;
  ksefStatus?: string;
  ksefLink?: string;
  ksefVerificationLink?: string;
  fakturowniaStatus: string;
  viewUrl?: string;
  sharepointWebUrl?: string;
  orderId?: Id<"orders"> | null;
  orderNumber?: string | null;
  orderCustomLabel?: string | null;
  customCategoryId?: Id<"financeInvoiceCategories"> | null;
  customCategoryName?: string | null;
  verificationStatus: string;
  isOverdue: boolean;
}

type InvoiceDetailPayload = {
  description?: string;
  sellDate?: string;
  paymentType?: string;
  priceNetto?: number;
  priceTax?: number;
  totalBrutto?: number;
  ksefId?: string;
  ksefKind?: string;
  ksefStatus?: string;
  ksefLink?: string;
  ksefVerificationLink?: string;
  sellerKsefTaxpayerStatus?: string;
  positions: Array<{
    name: string;
    description?: string;
    code?: string;
    gtuCode?: string;
    quantity: number;
    unit: string;
    vatRate: string;
    priceNetto?: number;
    priceGross?: number;
    totalNetto?: number;
    totalTax?: number;
    totalGross?: number;
  }>;
};

function formatMoney(value: number | undefined, currency = "PLN"): string {
  if (value === undefined || !Number.isFinite(value)) return "—";
  const formatted = value.toLocaleString("pl-PL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency === "PLN" ? `${formatted} zł` : `${formatted} ${currency}`;
}

function getPaymentTypeLabel(pt?: string): string {
  switch (pt?.toLowerCase()) {
    case "transfer":
      return "Przelew";
    case "cash":
      return "Gotówka";
    case "card":
      return "Karta";
    case "check":
      return "Czek";
    case "off":
      return "Nieokreślona";
    default:
      return pt || "—";
  }
}

export function InvoiceDetailDrawer({
  row: rowProp,
  onClose,
  onOpenLinkOrder,
  onOpenMatch,
  onMarkPaid,
  onMarkUnpaid,
  busyAction,
  canMatch,
}: {
  row: FinanceDrawerRow | null;
  onClose: () => void;
  onOpenLinkOrder: (row: FinanceDrawerRow) => void;
  onOpenMatch: (row: FinanceDrawerRow) => void;
  onMarkPaid: (invoiceId: Id<"financeInvoices">) => void;
  onMarkUnpaid?: (invoiceId: Id<"financeInvoices">) => void;
  busyAction: string | null;
  canMatch: boolean;
}) {
  const getDetails = useAction(api.finance.getFakturowniaInvoiceDetails);
  const getKsefDetails = useAction(api.ksef.getKsefInvoiceDetails);
  const getXml = useAction(api.finance.getKsefInvoiceXml);

  const [details, setDetails] = useState<InvoiceDetailPayload | null>(null);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [loadedForId, setLoadedForId] = useState<string | null>(null);
  const [downloadingXml, setDownloadingXml] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [renderedRow, setRenderedRow] = useState<FinanceDrawerRow | null>(rowProp);
  const [isVisible, setIsVisible] = useState(Boolean(rowProp));

  useEffect(() => {
    if (rowProp) {
      setRenderedRow(rowProp);
      const raf = requestAnimationFrame(() => setIsVisible(true));
      return () => cancelAnimationFrame(raf);
    }
    setIsVisible(false);
    const timer = window.setTimeout(() => setRenderedRow(null), 280);
    return () => window.clearTimeout(timer);
  }, [rowProp]);

  const row = rowProp ?? renderedRow;
  const invoiceId = rowProp?.financeInvoiceId ?? null;
  const hasFakturowniaId = rowProp?.fakturowniaId !== undefined;
  const hasDirectKsefId = !hasFakturowniaId && Boolean(rowProp?.ksefId);
  const canLoadDetails = Boolean(invoiceId && (hasFakturowniaId || hasDirectKsefId));
  const loadingDetails = canLoadDetails && loadedForId !== invoiceId;

  useEffect(() => {
    if (!rowProp) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [rowProp, onClose]);

  useEffect(() => {
    if (!invoiceId || !canLoadDetails) return;
    let cancelled = false;

    const req = hasFakturowniaId
      ? getDetails({ financeInvoiceId: invoiceId })
      : getKsefDetails({ financeInvoiceId: invoiceId });

    req
      .then((res) => {
        if (!cancelled) {
          setDetails(res);
          setDetailsError(null);
          setLoadedForId(invoiceId);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDetails(null);
          setDetailsError(
            err instanceof Error
              ? err.message
              : "Nie udało się pobrać szczegółów faktury."
          );
          setLoadedForId(invoiceId);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [invoiceId, canLoadDetails, hasFakturowniaId, getDetails, getKsefDetails]);

  if (!row) return null;

  const activeDetails = loadedForId === invoiceId ? details : null;
  const activeDetailsError = loadedForId === invoiceId ? detailsError : null;
  const ksefId = activeDetails?.ksefId ?? row.ksefId;
  const ksefStatus = activeDetails?.ksefStatus ?? row.ksefStatus;
  const ksefKind = activeDetails?.ksefKind ?? row.ksefKind;
  const ksefLink =
    activeDetails?.ksefLink ??
    row.ksefLink ??
    activeDetails?.ksefVerificationLink ??
    row.ksefVerificationLink;
  const priceNetto = activeDetails?.priceNetto ?? row.priceNetto;
  const priceTax = activeDetails?.priceTax ?? row.priceTax;
  const sellDate = activeDetails?.sellDate ?? row.sellDate;
  const paymentType = activeDetails?.paymentType ?? row.paymentType;
  const description = activeDetails?.description ?? row.description;

  const isInKsef =
    ksefStatus?.toLowerCase() === "ok" || (Boolean(ksefId) && !ksefStatus);
  const isProcessing = ksefStatus?.toLowerCase() === "processing";
  const isError = Boolean(ksefStatus) && !isInKsef && !isProcessing;

  async function copyValue(key: string, value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast.success(`Skopiowano ${label}`);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      toast.error("Nie udało się skopiować do schowka.");
    }
  }

  async function handleDownloadXml() {
    if (!row?.financeInvoiceId) return;
    try {
      setDownloadingXml(true);
      const res = await getXml({ financeInvoiceId: row.financeInvoiceId });
      const blob = new Blob([res.xml], { type: res.contentType || "text/xml" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Pobrano ${res.fileName}`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Błąd pobierania XML KSeF."
      );
    } finally {
      setDownloadingXml(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        display: "flex",
        justifyContent: "flex-end",
        background: isVisible ? "rgba(0, 0, 0, 0.35)" : "rgba(0, 0, 0, 0)",
        pointerEvents: isVisible ? "auto" : "none",
        transition: "background 260ms ease",
      }}
      onClick={onClose}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(620px, 100vw)",
          height: "100%",
          background: "var(--bg-surface)",
          borderLeft: "1px solid var(--border-default)",
          display: "flex",
          flexDirection: "column",
          boxShadow: "-8px 0 32px rgba(0,0,0,0.18)",
          transform: isVisible ? "translateX(0)" : "translateX(100%)",
          transition: "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
          willChange: "transform",
        }}
      >
        {/* Nagłówek */}
        <div
          style={{
            padding: "14px 18px",
            borderBottom: "1px solid var(--border-default)",
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 16,
                fontWeight: 700,
                color: "var(--text-primary)",
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <span>{row.number}</span>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  padding: "2px 7px",
                  borderRadius: 4,
                  background: "var(--bg-elevated)",
                  color: "var(--text-secondary)",
                  border: "1px solid var(--border-default)",
                }}
              >
                {row.direction === "expense"
                  ? row.invoiceCategory === "purchase"
                    ? "Zakupowa"
                    : "Kosztowa"
                  : "Sprzedażowa"}
              </span>
              {row.customCategoryName && (
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    padding: "2px 7px",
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
            <div style={{ fontSize: 12, color: "var(--text-dim)", marginTop: 2 }}>
              {row.buyerName}
              {row.buyerTaxNo ? ` · NIP ${row.buyerTaxNo}` : ""}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij panel szczegółów"
            style={{
              background: "var(--bg-nested)",
              border: "1px solid var(--border-default)",
              borderRadius: 6,
              padding: 6,
              cursor: "pointer",
              color: "var(--text-secondary)",
              display: "inline-flex",
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Treść przewijana */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            padding: "14px 18px 24px",
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          {/* Sekcja KSeF */}
          <section
            style={{
              flexShrink: 0,
              borderRadius: 9,
              border: isInKsef
                ? "1px solid rgba(37, 99, 235, 0.30)"
                : isError
                  ? "1px solid rgba(166, 20, 46, 0.35)"
                  : "1px solid var(--border-default)",
              background: isInKsef
                ? "rgba(37, 99, 235, 0.05)"
                : "var(--bg-nested)",
              padding: 12,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: "var(--text-primary)",
                }}
              >
                <ShieldCheck
                  size={15}
                  style={{
                    color: isInKsef
                      ? "#1d4ed8"
                      : isError
                        ? "var(--text-accent)"
                        : "var(--text-muted)",
                  }}
                />
                <span>
                  {isInKsef
                    ? "Przyjęta w KSeF"
                    : isProcessing
                      ? "Przetwarzanie w KSeF"
                      : isError
                        ? `Błąd KSeF (${ksefStatus})`
                        : "Poza KSeF"}
                </span>
                {ksefKind && (
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      textTransform: "uppercase",
                      padding: "1px 5px",
                      borderRadius: 4,
                      background: "var(--bg-surface)",
                      border: "1px solid var(--border-default)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    {ksefKind}
                  </span>
                )}
              </div>

              {row.financeInvoiceId && (isInKsef || Boolean(ksefId)) && (
                <button
                  type="button"
                  disabled={downloadingXml}
                  onClick={handleDownloadXml}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    padding: "4px 9px",
                    borderRadius: 6,
                    border: "1px solid rgba(37, 99, 235, 0.35)",
                    background: "var(--bg-surface)",
                    color: "#1d4ed8",
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: downloadingXml ? "wait" : "pointer",
                  }}
                >
                  {downloadingXml ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Download size={12} />
                  )}
                  Pobierz XML KSeF
                </button>
              )}
            </div>

            {ksefId ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "6px 8px",
                  borderRadius: 6,
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
                    Numer KSeF
                  </div>
                  <div
                    style={{
                      fontFamily: "var(--mono)",
                      fontSize: 11.5,
                      color: "var(--text-primary)",
                      wordBreak: "break-all",
                    }}
                  >
                    {ksefId}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue("ksefId", ksefId, "numer KSeF")}
                  title="Kopiuj numer KSeF"
                  style={{
                    background: "var(--bg-nested)",
                    border: "1px solid var(--border-default)",
                    borderRadius: 5,
                    padding: 5,
                    cursor: "pointer",
                    color: "var(--text-secondary)",
                    flexShrink: 0,
                  }}
                >
                  {copiedKey === "ksefId" ? (
                    <Check size={13} style={{ color: "var(--tone-success)" }} />
                  ) : (
                    <Copy size={13} />
                  )}
                </button>
              </div>
            ) : (
              <div style={{ fontSize: 11.5, color: "var(--text-dim)" }}>
                Ten dokument nie ma jeszcze nadanego numeru KSeF w Fakturowni.
              </div>
            )}

            {ksefLink && (
              <a
                href={ksefLink}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: "#1d4ed8",
                  textDecoration: "none",
                  width: "fit-content",
                }}
              >
                <QrCode size={13} />
                Zweryfikuj fakturę w KSeF (MF)
                <ExternalLink size={11} />
              </a>
            )}
          </section>

          {/* Podsumowanie finansowe */}
          <section
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: 8,
            }}
          >
            {[
              ["Kwota netto", formatMoney(priceNetto, row.currency)],
              ["Kwota VAT", formatMoney(priceTax, row.currency)],
              ["Kwota brutto", formatMoney(row.totalBrutto, row.currency)],
              ["Wpłacono", formatMoney(row.paidAmount, row.currency)],
              ["Data wystawienia", row.issueDate || "—"],
              ["Data sprzedaży", sellDate || "—"],
              ["Termin płatności", row.paymentTo || "—"],
              ["Forma płatności", getPaymentTypeLabel(paymentType)],
            ].map(([label, val]) => (
              <div
                key={label}
                style={{
                  padding: "8px 10px",
                  borderRadius: 7,
                  background: "var(--bg-nested)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div style={{ fontSize: 10.5, color: "var(--text-dim)" }}>
                  {label}
                </div>
                <div
                  style={{
                    fontFamily: "var(--mono)",
                    fontSize: 12.5,
                    fontWeight: label === "Kwota brutto" ? 700 : 600,
                    color:
                      label === "Termin płatności" && row.isOverdue
                        ? "var(--text-accent)"
                        : "var(--text-primary)",
                    marginTop: 2,
                  }}
                >
                  {val}
                </div>
              </div>
            ))}
          </section>

          {/* Kontrahent i zlecenie CRM */}
          <section
            style={{
              padding: 12,
              borderRadius: 9,
              border: "1px solid var(--border-default)",
              background: "var(--bg-nested)",
              display: "flex",
              flexDirection: "column",
              gap: 8,
              fontSize: 12,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span style={{ color: "var(--text-dim)" }}>Kontrahent</span>
              <span style={{ fontWeight: 600, color: "var(--text-primary)", textAlign: "right" }}>
                {row.buyerName}
              </span>
            </div>
            {row.buyerTaxNo && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <span style={{ color: "var(--text-dim)" }}>NIP</span>
                <button
                  type="button"
                  onClick={() => copyValue("nip", row.buyerTaxNo!, "NIP")}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    background: "none",
                    border: "none",
                    padding: 0,
                    cursor: "pointer",
                    fontFamily: "var(--mono)",
                    color: "var(--text-primary)",
                    fontWeight: 600,
                  }}
                >
                  {row.buyerTaxNo}
                  {copiedKey === "nip" ? (
                    <Check size={12} style={{ color: "var(--tone-success)" }} />
                  ) : (
                    <Copy size={12} style={{ color: "var(--text-muted)" }} />
                  )}
                </button>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span style={{ color: "var(--text-dim)" }}>Zlecenie CRM</span>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {row.orderId && row.orderNumber ? (
                  <Link
                    href={`/admin/zlecenia/${row.orderId}`}
                    style={{
                      fontFamily: "var(--mono)",
                      fontWeight: 700,
                      color: "var(--text-primary)",
                      textDecoration: "underline",
                    }}
                  >
                    {row.orderNumber}
                  </Link>
                ) : (
                  <span style={{ color: "var(--text-dim)" }}>Brak</span>
                )}
                {row.financeInvoiceId && (
                  <button
                    type="button"
                    onClick={() => onOpenLinkOrder(row)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 3,
                      padding: "2px 6px",
                      borderRadius: 4,
                      border: "1px solid var(--border-default)",
                      background: "var(--bg-surface)",
                      color: "var(--text-secondary)",
                      fontSize: 11,
                      cursor: "pointer",
                    }}
                  >
                    <Link2 size={11} />
                    {row.orderId ? "Zmień" : "Powiąż"}
                  </button>
                )}
              </div>
            </div>
            {description && (
              <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: 6 }}>
                <div style={{ fontSize: 10.5, color: "var(--text-dim)", marginBottom: 2 }}>
                  Uwagi / opis z faktury
                </div>
                <div style={{ color: "var(--text-secondary)", whiteSpace: "pre-wrap" }}>
                  {description}
                </div>
              </div>
            )}
          </section>

          {/* Pozycje z faktury */}
          <section
            style={{
              flexShrink: 0,
              borderRadius: 9,
              border: "1px solid var(--border-default)",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "9px 12px",
                background: "var(--bg-nested)",
                borderBottom: "1px solid var(--border-default)",
                fontSize: 12,
                fontWeight: 700,
                color: "var(--text-primary)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <span>Pozycje na fakturze</span>
              {activeDetails && (
                <span style={{ fontSize: 11, fontWeight: 500, color: "var(--text-dim)" }}>
                  {activeDetails.positions.length} poz.
                </span>
              )}
            </div>

            {!row.financeInvoiceId ? (
              <div style={{ padding: 14, fontSize: 12, color: "var(--text-dim)" }}>
                Zsynchronizuj faktury, aby pobrać szczegółowe pozycje z Fakturowni.
              </div>
            ) : !canLoadDetails ? (
              <div style={{ padding: 14, fontSize: 12, color: "var(--text-dim)" }}>
                Brak identyfikatora Fakturowni i numeru KSeF do pobrania pozycji.
              </div>
            ) : loadingDetails ? (
              <div
                style={{
                  padding: 18,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 12,
                  color: "var(--text-dim)",
                }}
              >
                <Loader2 size={14} className="animate-spin" />
                {hasFakturowniaId
                  ? "Pobieranie pozycji z Fakturowni…"
                  : "Pobieranie pozycji z KSeF…"}
              </div>
            ) : activeDetailsError ? (
              <div style={{ padding: 14, fontSize: 12, color: "var(--text-accent)" }}>
                {activeDetailsError}
              </div>
            ) : !activeDetails || activeDetails.positions.length === 0 ? (
              <div style={{ padding: 14, fontSize: 12, color: "var(--text-dim)" }}>
                Brak pozycji do wyświetlenia.
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
                  <thead>
                    <tr
                      style={{
                        borderBottom: "1px solid var(--border-subtle)",
                        textAlign: "left",
                        color: "var(--text-muted)",
                        fontSize: 10.5,
                      }}
                    >
                      <th style={{ padding: "7px 10px" }}>Nazwa</th>
                      <th style={{ padding: "7px 8px", textAlign: "right" }}>Ilość</th>
                      <th style={{ padding: "7px 8px", textAlign: "right" }}>VAT</th>
                      <th style={{ padding: "7px 10px", textAlign: "right" }}>Brutto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeDetails.positions.map((pos, idx) => (
                      <tr
                        key={`${pos.name}-${idx}`}
                        style={{ borderBottom: "1px solid var(--border-subtle)" }}
                      >
                        <td style={{ padding: "7px 10px", color: "var(--text-primary)" }}>
                          <div style={{ fontWeight: 600 }}>{pos.name}</div>
                          {(pos.code || pos.gtuCode) && (
                            <div style={{ fontSize: 10, color: "var(--text-dim)" }}>
                              {[pos.code, pos.gtuCode].filter(Boolean).join(" · ")}
                            </div>
                          )}
                        </td>
                        <td
                          style={{
                            padding: "7px 8px",
                            textAlign: "right",
                            fontFamily: "var(--mono)",
                            whiteSpace: "nowrap",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {pos.quantity} {pos.unit}
                        </td>
                        <td
                          style={{
                            padding: "7px 8px",
                            textAlign: "right",
                            fontFamily: "var(--mono)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {/^\d+$/.test(pos.vatRate) ? `${pos.vatRate}%` : pos.vatRate}
                        </td>
                        <td
                          style={{
                            padding: "7px 10px",
                            textAlign: "right",
                            fontFamily: "var(--mono)",
                            fontWeight: 700,
                            whiteSpace: "nowrap",
                            color: "var(--text-primary)",
                          }}
                        >
                          {formatMoney(pos.totalGross, row.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        {/* Stopka akcji */}
        <div
          style={{
            padding: "12px 18px",
            borderTop: "1px solid var(--border-default)",
            background: "var(--bg-nested)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {row.viewUrl && (
              <a
                href={row.viewUrl}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "6px 10px",
                  borderRadius: 6,
                  border: "1px solid var(--border-default)",
                  background: "var(--bg-surface)",
                  color: "var(--text-primary)",
                  fontSize: 12,
                  fontWeight: 600,
                  textDecoration: "none",
                }}
              >
                <ExternalLink size={13} /> Fakturownia
              </a>
            )}
            {row.sharepointWebUrl && (
              <a
                href={row.sharepointWebUrl}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "6px 10px",
                  borderRadius: 6,
                  border: "1px solid var(--border-default)",
                  background: "var(--bg-surface)",
                  color: "var(--text-primary)",
                  fontSize: 12,
                  fontWeight: 600,
                  textDecoration: "none",
                }}
              >
                <FolderOpen size={13} /> PDF (Dysk)
              </a>
            )}
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {row.financeInvoiceId && row.verificationStatus !== "verified" && canMatch && (
              <button
                type="button"
                onClick={() => onOpenMatch(row)}
                style={{
                  padding: "6px 10px",
                  borderRadius: 6,
                  border: "1px solid var(--border-default)",
                  background: "var(--bg-surface)",
                  color: "var(--text-primary)",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Dopasuj przelew
              </button>
            )}
            {row.financeInvoiceId &&
              row.fakturowniaStatus !== "paid" &&
              row.verificationStatus !== "verified" && (
              <button
                type="button"
                disabled={busyAction === `paid-${row.financeInvoiceId}`}
                onClick={() => onMarkPaid(row.financeInvoiceId!)}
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
                {busyAction === `paid-${row.financeInvoiceId}`
                  ? "Zapisywanie…"
                  : "Oznacz jako opłaconą"}
              </button>
            )}
            {row.financeInvoiceId &&
              onMarkUnpaid &&
              (row.fakturowniaStatus === "paid" ||
                row.verificationStatus === "verified") && (
              <button
                type="button"
                disabled={busyAction === `unpaid-${row.financeInvoiceId}`}
                onClick={() => onMarkUnpaid(row.financeInvoiceId!)}
                style={{
                  padding: "6px 12px",
                  borderRadius: 6,
                  border: "1px solid var(--border-default)",
                  background: "var(--bg-nested)",
                  color: "var(--text-secondary)",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {busyAction === `unpaid-${row.financeInvoiceId}`
                  ? "Zapisywanie…"
                  : "Cofnij opłacenie"}
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
