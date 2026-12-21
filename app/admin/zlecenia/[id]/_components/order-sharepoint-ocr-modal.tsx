"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { OrderCategoryCombobox } from "@/components/ui/order-category-combobox";
import { SupplierCombobox } from "@/components/ui/supplier-combobox";
import { toast } from "sonner";
import {
  Check,
  CheckSquare,
  ChevronRight,
  FileText,
  Folder,
  Loader2,
  RefreshCw,
  Square,
  X,
} from "lucide-react";

type SharePointEntry = {
  id: string;
  name: string;
  isFolder: boolean;
  size: number;
  lastModifiedDateTime: string;
  mimeType: string;
  childCount: number;
};

type SelectedFile = {
  id: string;
  name: string;
  size: number;
  folderPath: string;
};

type FileOcrStatus = {
  file: SelectedFile;
  state: "pending" | "running" | "done" | "error";
  orderNumber?: string;
  supplierName?: string;
  positionsCount?: number;
  priceTotal?: number;
  error?: string;
};

type BreadcrumbNode = {
  id: string | undefined;
  name: string;
};

function isPdfEntry(entry: SharePointEntry): boolean {
  if (entry.isFolder) return false;
  const lower = entry.name.toLowerCase();
  return lower.endsWith(".pdf") || entry.mimeType.toLowerCase() === "application/pdf";
}

function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatPln(val: number): string {
  return `${val.toLocaleString("pl-PL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} zł`;
}

export function OrderSharePointOcrModal({
  order,
  quote,
  importedFileIds,
  onClose,
}: {
  order: Doc<"orders">;
  quote?: {
    _id: Doc<"quotes">["_id"];
    sharepoint?: { subfolderItemId?: string; driveId?: string };
  } | null;
  importedFileIds: Set<string>;
  onClose: () => void;
}) {
  const listQuoteFolder = useAction(api.sharepoint.listFolderContents);
  const listOrderFolder = useAction(api.sharepoint.listOrderFolderContents);
  const runMaterialOrderOcr = useAction(api.sharepoint.runMaterialOrderOcrForFile);
  const activeSuppliers = useQuery(api.suppliers.list, { onlyActive: true });

  const hasQuoteSp = Boolean(quote?.sharepoint?.subfolderItemId && quote?.sharepoint?.driveId);
  const hasOrderSp = Boolean(order.sharepoint?.subfolderItemId && order.sharepoint?.driveId);
  const sourceType: "quote" | "order" | null = hasQuoteSp
    ? "quote"
    : hasOrderSp
      ? "order"
      : null;

  const rootLabel = "Folder zlecenia";

  const [step, setStep] = useState<"select" | "results">("select");
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbNode[]>([
    { id: undefined, name: rootLabel },
  ]);
  const [entries, setEntries] = useState<SharePointEntry[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [folderError, setFolderError] = useState<string | null>(null);
  const didAutoEnterOrdersFolderRef = useRef(false);
  const [selectedMap, setSelectedMap] = useState<Map<string, SelectedFile>>(() => new Map());
  const [categoryId, setCategoryId] = useState<Id<"orderCategories"> | null>(null);
  const [materialName, setMaterialName] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [fileStatuses, setFileStatuses] = useState<FileOcrStatus[]>([]);
  const [processing, setProcessing] = useState(false);

  const currentFolder = breadcrumbs[breadcrumbs.length - 1];
  const currentPathLabel = breadcrumbs.map((b) => b.name).join(" / ");
  const currentRequestKey = `${sourceType ?? "none"}:${currentFolder.id ?? "root"}:${refreshNonce}`;
  const loadingFolder = Boolean(sourceType) && loadedKey !== currentRequestKey;

  useEffect(() => {
    if (!sourceType) return;
    let cancelled = false;
    const targetKey = `${sourceType}:${currentFolder.id ?? "root"}:${refreshNonce}`;

    const promise =
      sourceType === "quote" && quote
        ? listQuoteFolder({ quoteId: quote._id, folderId: currentFolder.id })
        : listOrderFolder({ orderId: order._id, folderId: currentFolder.id });

    promise
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res) ? (res as SharePointEntry[]) : [];
        setFolderError(null);

        if (!didAutoEnterOrdersFolderRef.current && currentFolder.id === undefined) {
          didAutoEnterOrdersFolderRef.current = true;
          const ordersFolder = list.find((item) => {
            if (!item.isFolder) return false;
            const norm = item.name
              .trim()
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "");
            return norm === "zamowienia";
          });
          if (ordersFolder) {
            setBreadcrumbs([
              { id: undefined, name: rootLabel },
              { id: ordersFolder.id, name: ordersFolder.name },
            ]);
            return;
          }
        }

        setEntries(list);
        setLoadedKey(targetKey);
      })
      .catch((err) => {
        if (cancelled) return;
        setFolderError(
          err instanceof Error ? err.message : "Nie udało się pobrać plików z SharePointa."
        );
        setEntries([]);
        setLoadedKey(targetKey);
      });

    return () => {
      cancelled = true;
    };
  }, [sourceType, currentFolder.id, refreshNonce, listQuoteFolder, listOrderFolder, order._id, quote]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !processing) onClose();
    }
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose, processing]);

  const selectedFiles = useMemo(() => Array.from(selectedMap.values()), [selectedMap]);

  function toggleFileSelection(entry: SharePointEntry) {
    if (!isPdfEntry(entry)) return;
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(entry.id)) {
        next.delete(entry.id);
      } else {
        next.set(entry.id, {
          id: entry.id,
          name: entry.name,
          size: entry.size,
          folderPath: currentPathLabel,
        });
      }
      return next;
    });
  }

  function removeSelected(fileId: string) {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      next.delete(fileId);
      return next;
    });
  }

  function enterFolder(entry: SharePointEntry) {
    setBreadcrumbs((prev) => [...prev, { id: entry.id, name: entry.name }]);
  }

  function navigateBreadcrumb(idx: number) {
    setBreadcrumbs((prev) => prev.slice(0, idx + 1));
  }

  const canStartOcr =
    selectedFiles.length > 0 &&
    Boolean(sourceType) &&
    Boolean(materialName.trim()) &&
    Boolean(supplierName.trim());

  async function handleStartOcr() {
    if (selectedFiles.length === 0 || !sourceType) return;
    if (!materialName.trim() || !supplierName.trim()) {
      toast.error("Wybierz kategorię zamówienia i dostawcę.");
      return;
    }

    setStep("results");
    setProcessing(true);
    setFileStatuses(selectedFiles.map((file) => ({ file, state: "pending" })));

    let successCount = 0;

    for (let i = 0; i < selectedFiles.length; i++) {
      const file = selectedFiles[i];
      setFileStatuses((prev) =>
        prev.map((s, idx) => (idx === i ? { ...s, state: "running" } : s))
      );

      try {
        const res = await runMaterialOrderOcr({
          orderId: order._id,
          fileItemId: file.id,
          fileName: file.name,
          sourceType,
          ...(materialName.trim() ? { materialName: materialName.trim() } : {}),
          ...(supplierName.trim() ? { supplierName: supplierName.trim() } : {}),
        });
        successCount += 1;
        setFileStatuses((prev) =>
          prev.map((s, idx) =>
            idx === i
              ? {
                  ...s,
                  state: "done",
                  orderNumber: res.orderNumber,
                  supplierName: res.supplierName,
                  positionsCount: res.positionsCount,
                  priceTotal: res.priceTotal,
                }
              : s
          )
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : "Błąd podczas analizy OCR";
        setFileStatuses((prev) =>
          prev.map((s, idx) => (idx === i ? { ...s, state: "error", error: message } : s))
        );
      }
    }

    setProcessing(false);
    if (successCount > 0) {
      toast.success(
        successCount === 1
          ? "Wczytano 1 zamówienie przez OCR"
          : `Wczytano ${successCount} zamówień przez OCR`
      );
    } else {
      toast.error("Nie udało się odczytać żadnego z wybranych plików.");
    }
  }

  return (
    <div
      onClick={() => {
        if (!processing) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "rgba(0, 0, 0, 0.72)",
        backdropFilter: "blur(3px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 760,
          maxHeight: "85vh",
          background: "var(--bg-surface)",
          border: "1px solid rgba(255, 255, 255, 0.1)",
          borderRadius: 12,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "0 24px 60px rgba(0, 0, 0, 0.6)",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "14px 18px",
            borderBottom: "1px solid var(--overlay-border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>
              Odczytaj zamówienia z SharePoint (OCR)
            </div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
              {step === "select"
                ? "Wybierz jeden lub więcej plików PDF z zestawieniami zamówień."
                : "Trwa odczyt wybranych plików PDF i zapis do zlecenia."}
            </div>
          </div>
          <button
            type="button"
            disabled={processing}
            onClick={onClose}
            style={{
              width: 28,
              height: 28,
              borderRadius: 6,
              border: "none",
              background: "transparent",
              color: "var(--text-muted)",
              cursor: processing ? "not-allowed" : "pointer",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        {step === "select" ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              minHeight: 0,
              overflow: "hidden",
            }}
          >
            {!sourceType ? (
              <div style={{ padding: "36px 20px", textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
                To zlecenie nie ma jeszcze skonfigurowanego folderu SharePoint.
              </div>
            ) : (
              <>
                {/* Category & Supplier Selection (same as manual order creation) */}
                <div
                  style={{
                    padding: "10px 18px",
                    borderBottom: "1px solid var(--overlay-border)",
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                    background: "rgba(255, 255, 255, 0.02)",
                  }}
                >
                  <OrderCategoryCombobox
                    value={materialName}
                    selectedCategoryId={categoryId}
                    onSelect={(sel) => {
                      const prevCategoryId = categoryId;
                      setMaterialName(sel.name);
                      setCategoryId(sel.id);

                      if (sel.id && sel.id !== prevCategoryId) {
                        const matching = (activeSuppliers ?? []).filter((s) =>
                          (s.orderCategoryIds ?? []).includes(sel.id!)
                        );
                        const currentStillValid = matching.some(
                          (s) => s.name.trim().toLowerCase() === supplierName.trim().toLowerCase()
                        );
                        if (!currentStillValid) {
                          setSupplierName(matching.length === 1 ? matching[0]!.name : "");
                        }
                      }
                    }}
                    placeholder="Wybierz kategorię zamówienia..."
                    required
                    style={{ flex: "1 1 220px" }}
                  />
                  <SupplierCombobox
                    value={supplierName}
                    onChange={setSupplierName}
                    orderCategoryId={categoryId}
                    orderCategoryName={materialName}
                    placeholder={
                      categoryId
                        ? "Wybierz dostawcę z tej kategorii..."
                        : "Szukaj lub wybierz dostawcę..."
                    }
                    required
                    style={{ flex: "1 1 220px" }}
                  />
                </div>

                {/* Breadcrumbs & Refresh */}
                <div
                  style={{
                    padding: "10px 18px",
                    borderBottom: "1px solid var(--overlay-border)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    background: "rgba(255, 255, 255, 0.015)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      flexWrap: "wrap",
                      fontSize: 12,
                    }}
                  >
                    {breadcrumbs.map((bc, idx) => {
                      const isLast = idx === breadcrumbs.length - 1;
                      return (
                        <React.Fragment key={`${bc.id ?? "root"}-${idx}`}>
                          {idx > 0 && <ChevronRight size={13} style={{ color: "var(--text-faint)" }} />}
                          <button
                            type="button"
                            onClick={() => navigateBreadcrumb(idx)}
                            style={{
                              padding: "2px 6px",
                              borderRadius: 4,
                              border: "none",
                              background: "transparent",
                              color: isLast ? "var(--text-primary)" : "var(--text-muted)",
                              fontWeight: isLast ? 600 : 500,
                              cursor: "pointer",
                              fontSize: 12,
                            }}
                          >
                            {bc.name}
                          </button>
                        </React.Fragment>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => setRefreshNonce((n) => n + 1)}
                    title="Odśwież folder"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "3px 8px",
                      borderRadius: 5,
                      border: "1px solid var(--overlay-border)",
                      background: "transparent",
                      color: "var(--text-muted)",
                      fontSize: 11.5,
                      cursor: "pointer",
                    }}
                  >
                    <RefreshCw size={11} />
                    Odśwież
                  </button>
                </div>

                {/* Folder Entries */}
                <div style={{ flex: 1, minHeight: 280, overflowY: "auto", padding: "8px 12px" }}>
                  {loadingFolder ? (
                    <div
                      style={{
                        padding: "36px 16px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 8,
                        color: "var(--text-muted)",
                        fontSize: 12.5,
                      }}
                    >
                      <Loader2 size={15} className="animate-spin" />
                      Ładowanie zawartości folderu…
                    </div>
                  ) : folderError ? (
                    <div style={{ padding: "24px 16px", textAlign: "center", color: "var(--tone-danger)", fontSize: 12.5 }}>
                      {folderError}
                    </div>
                  ) : entries.length === 0 ? (
                    <div style={{ padding: "32px 16px", textAlign: "center", color: "var(--text-dim)", fontSize: 12.5 }}>
                      Folder jest pusty.
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      {entries.map((entry) => {
                        const pdf = isPdfEntry(entry);
                        const selected = selectedMap.has(entry.id);
                        const alreadyImported = importedFileIds.has(entry.id);

                        return (
                          <div
                            key={entry.id}
                            onClick={() => {
                              if (entry.isFolder) enterFolder(entry);
                              else if (pdf) toggleFileSelection(entry);
                            }}
                            style={{
                              padding: "8px 10px",
                              borderRadius: 7,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 10,
                              cursor: entry.isFolder || pdf ? "pointer" : "default",
                              background: selected ? "rgba(56, 189, 248, 0.1)" : "transparent",
                              opacity: !entry.isFolder && !pdf ? 0.45 : 1,
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}>
                              {entry.isFolder ? (
                                <Folder size={15} style={{ color: "var(--tone-warning)", flexShrink: 0 }} />
                              ) : pdf ? (
                                selected ? (
                                  <CheckSquare size={15} style={{ color: "var(--tone-info)", flexShrink: 0 }} />
                                ) : (
                                  <Square size={15} style={{ color: "var(--text-dim)", flexShrink: 0 }} />
                                )
                              ) : (
                                <FileText size={15} style={{ color: "var(--text-dim)", flexShrink: 0 }} />
                              )}

                              <span
                                style={{
                                  fontSize: 13,
                                  color: entry.isFolder || pdf ? "var(--text-primary)" : "var(--text-muted)",
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {entry.name}
                              </span>

                              {alreadyImported && (
                                <span
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: 3,
                                    fontSize: 10.5,
                                    padding: "1px 6px",
                                    borderRadius: 4,
                                    background: "rgba(16, 185, 129, 0.12)",
                                    color: "var(--tone-success)",
                                    flexShrink: 0,
                                  }}
                                >
                                  <Check size={10} />
                                  Wczytano
                                </span>
                              )}
                            </div>

                            <div
                              style={{
                                fontSize: 11.5,
                                color: "var(--text-dim)",
                                fontFamily: "var(--mono)",
                                flexShrink: 0,
                              }}
                            >
                              {entry.isFolder ? `${entry.childCount} elem.` : formatSize(entry.size)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Selected Files Chips */}
                {selectedFiles.length > 0 && (
                  <div
                    style={{
                      padding: "10px 18px",
                      borderTop: "1px solid var(--overlay-border)",
                      background: "var(--overlay-subtle)",
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 6,
                    }}
                  >
                    {selectedFiles.map((f) => (
                      <span
                        key={f.id}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "3px 8px",
                          borderRadius: 5,
                          background: "rgba(56, 189, 248, 0.12)",
                          border: "1px solid rgba(56, 189, 248, 0.25)",
                          color: "var(--tone-info)",
                          fontSize: 11.5,
                        }}
                      >
                        <span>{f.name}</span>
                        <button
                          type="button"
                          onClick={() => removeSelected(f.id)}
                          style={{
                            border: "none",
                            background: "transparent",
                            color: "var(--tone-info)",
                            cursor: "pointer",
                            padding: 0,
                            display: "inline-flex",
                          }}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          /* Step 2: Sequential OCR Progress */
          <div style={{ flex: 1, overflowY: "auto", padding: "14px 18px", display: "flex", flexDirection: "column", gap: 8 }}>
            {fileStatuses.map((st) => (
              <div
                key={st.file.id}
                style={{
                  padding: "10px 12px",
                  borderRadius: 8,
                  border: "1px solid var(--overlay-border)",
                  background: "var(--overlay-subtle)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 500, color: "var(--text-primary)" }}>
                    {st.file.name}
                  </div>
                  {st.state === "done" && (
                    <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                      {st.supplierName} · {st.orderNumber} · {st.positionsCount} poz. ·{" "}
                      <span style={{ color: "var(--tone-success)", fontFamily: "var(--mono)" }}>
                        {formatPln(st.priceTotal ?? 0)}
                      </span>
                    </div>
                  )}
                  {st.state === "error" && (
                    <div style={{ fontSize: 11.5, color: "var(--tone-danger)", marginTop: 2 }}>
                      {st.error}
                    </div>
                  )}
                </div>

                <div style={{ flexShrink: 0, fontSize: 11.5 }}>
                  {st.state === "pending" && <span style={{ color: "var(--text-dim)" }}>Oczekuje</span>}
                  {st.state === "running" && (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "var(--tone-info)" }}>
                      <Loader2 size={13} className="animate-spin" />
                      Analizuję OCR…
                    </span>
                  )}
                  {st.state === "done" && (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--tone-success)", fontWeight: 600 }}>
                      <Check size={13} />
                      Zapisano
                    </span>
                  )}
                  {st.state === "error" && <span style={{ color: "var(--tone-danger)", fontWeight: 600 }}>Błąd</span>}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Footer */}
        <div
          style={{
            padding: "12px 18px",
            borderTop: "1px solid var(--overlay-border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 8,
          }}
        >
          {step === "select" ? (
            <>
              {selectedFiles.length > 0 && (!materialName.trim() || !supplierName.trim()) && (
                <span style={{ fontSize: 11.5, color: "var(--text-muted)", marginRight: "auto" }}>
                  Wybierz kategorię i dostawcę, aby uruchomić OCR.
                </span>
              )}
              <button
                type="button"
                onClick={onClose}
                style={{
                  padding: "6px 12px",
                  borderRadius: 6,
                  border: "1px solid rgba(255, 255, 255, 0.1)",
                  background: "transparent",
                  color: "var(--text-muted)",
                  fontSize: 12.5,
                  cursor: "pointer",
                }}
              >
                Anuluj
              </button>
              <button
                type="button"
                disabled={!canStartOcr}
                onClick={() => void handleStartOcr()}
                style={{
                  padding: "6px 14px",
                  borderRadius: 6,
                  border: "none",
                  background: canStartOcr ? "var(--text-primary)" : "var(--overlay-hover)",
                  color: canStartOcr ? "var(--bg-base)" : "var(--text-dim)",
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: canStartOcr ? "pointer" : "not-allowed",
                }}
              >
                Odczytaj wybrane ({selectedFiles.length})
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={processing}
              onClick={onClose}
              style={{
                padding: "6px 14px",
                borderRadius: 6,
                border: "none",
                background: processing ? "var(--overlay-hover)" : "var(--text-primary)",
                color: processing ? "var(--text-dim)" : "var(--bg-base)",
                fontSize: 12.5,
                fontWeight: 600,
                cursor: processing ? "not-allowed" : "pointer",
              }}
            >
              {processing ? "Przetwarzanie…" : "Gotowe"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
