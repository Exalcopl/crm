"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { CheckSquare, FileText, Folder, Loader2, Square } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { I } from "../../../_lib/icons";
import type { Quote, QuoteItem } from "../../../_lib/quotes";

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
  itemsCount?: number;
  error?: string;
};

type ExtractedRow = QuoteItem & {
  sourceFileName: string;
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
  return (
    val.toLocaleString("pl-PL", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) + " zł"
  );
}

export function SharePointOcrModal({
  quote,
  existingItemsCount,
  vatRate,
  onClose,
  onApplyItems,
}: {
  quote: Quote;
  existingItemsCount: number;
  vatRate: number;
  onClose: () => void;
  onApplyItems: (items: QuoteItem[], mode: "replace" | "append") => Promise<void>;
}) {
  const listContents = useAction(api.sharepoint.listFolderContents);
  const runOcr = useAction(api.sharepoint.runOcrForFile);
  const ocrResultsRaw = useQuery(api.quoteOcr.listByQuote, { quoteId: quote._id });
  const versionsRaw = useQuery(api.quoteVersions.listByQuote, { quoteId: quote._id });

  const ocrByFileId = useMemo(() => {
    const map = new Map<string, number>();
    const list = (ocrResultsRaw ?? []) as Array<{ fileItemId: string; processedAt: number }>;
    for (const r of list) {
      map.set(r.fileItemId, r.processedAt);
    }
    return map;
  }, [ocrResultsRaw]);

  const savedItemsByFileId = useMemo(() => {
    const map = new Map<string, QuoteItem[]>();
    const list = (versionsRaw ?? []) as Array<{
      source?: string;
      fileItemId?: string;
      items?: QuoteItem[];
    }>;
    // listByQuote is ordered desc, so the first OCR version per fileItemId is the latest
    for (const v of list) {
      if (v.source === "ocr" && v.fileItemId && !map.has(v.fileItemId)) {
        map.set(v.fileItemId, Array.isArray(v.items) ? v.items : []);
      }
    }
    return map;
  }, [versionsRaw]);

  const [step, setStep] = useState<"select" | "results">("select");
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbNode[]>([
    { id: undefined, name: "Folder wyceny" },
  ]);
  const [entries, setEntries] = useState<SharePointEntry[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [folderError, setFolderError] = useState<string | null>(null);
  const didAutoEnterWycenaRef = useRef(false);

  const [selectedMap, setSelectedMap] = useState<Map<string, SelectedFile>>(() => new Map());
  const [fileStatuses, setFileStatuses] = useState<FileOcrStatus[]>([]);
  const [extractedRows, setExtractedRows] = useState<ExtractedRow[]>([]);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [autoSavedMode, setAutoSavedMode] = useState<"replace" | "append" | null>(null);
  const [applyMode, setApplyMode] = useState<"replace" | "append">(
    existingItemsCount > 0 ? "append" : "replace",
  );

  const hasSharepoint = Boolean(quote.sharepoint?.subfolderItemId && quote.sharepoint?.driveId);
  const currentFolder = breadcrumbs[breadcrumbs.length - 1];
  const currentPathLabel = breadcrumbs.map((b) => b.name).join(" / ");
  const currentRequestKey = `${currentFolder.id ?? "root"}:${refreshNonce}`;
  const loadingFolder = hasSharepoint && loadedKey !== currentRequestKey;

  useEffect(() => {
    if (!hasSharepoint) return;
    let cancelled = false;
    const targetKey = `${currentFolder.id ?? "root"}:${refreshNonce}`;

    listContents({
      quoteId: quote._id,
      folderId: currentFolder.id,
    })
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res) ? (res as SharePointEntry[]) : [];
        setFolderError(null);

        if (!didAutoEnterWycenaRef.current && currentFolder.id === undefined) {
          didAutoEnterWycenaRef.current = true;
          const wycenaFolder = list.find(
            (item) => item.isFolder && item.name.trim().toLowerCase() === "wycena",
          );
          if (wycenaFolder) {
            setBreadcrumbs([
              { id: undefined, name: "Folder wyceny" },
              { id: wycenaFolder.id, name: wycenaFolder.name },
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
          err instanceof Error ? err.message : "Nie udało się pobrać plików z SharePointa.",
        );
        setEntries([]);
        setLoadedKey(targetKey);
      });

    return () => {
      cancelled = true;
    };
  }, [hasSharepoint, currentFolder.id, refreshNonce, listContents, quote._id]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !processing && !saving) onClose();
    }
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose, processing, saving]);

  const selectedFiles = useMemo(() => Array.from(selectedMap.values()), [selectedMap]);

  const cachedSelectedItems = useMemo(() => {
    const collected: QuoteItem[] = [];
    for (const f of selectedFiles) {
      const items = savedItemsByFileId.get(f.id);
      if (!items || items.length === 0) continue;
      for (const it of items) {
        collected.push({ ...it, lp: collected.length + 1 });
      }
    }
    return collected;
  }, [selectedFiles, savedItemsByFileId]);

  const allSelectedHaveCache =
    selectedFiles.length > 0 &&
    selectedFiles.every((f) => (savedItemsByFileId.get(f.id)?.length ?? 0) > 0);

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

  async function handleStartOcr() {
    if (selectedFiles.length === 0) return;

    setStep("results");
    setProcessing(true);
    setAutoSavedMode(null);
    setExtractedRows([]);
    setFileStatuses(
      selectedFiles.map((file) => ({
        file,
        state: "pending",
      })),
    );

    const collected: ExtractedRow[] = [];
    let successCount = 0;
    let firstAppliedMode: "replace" | "append" | null = null;
    const initialMode: "replace" | "append" = existingItemsCount > 0 ? "append" : "replace";

    for (let i = 0; i < selectedFiles.length; i++) {
      const file = selectedFiles[i];
      setFileStatuses((prev) =>
        prev.map((s, idx) => (idx === i ? { ...s, state: "running" } : s)),
      );

      try {
        const res = (await runOcr({
          quoteId: quote._id,
          fileItemId: file.id,
          fileName: file.name,
        })) as { items?: QuoteItem[] };

        const fileItems = Array.isArray(res?.items) ? res.items : [];
        for (const it of fileItems) {
          collected.push({
            ...it,
            lp: collected.length + 1,
            sourceFileName: file.name,
          });
        }
        successCount += 1;

        setFileStatuses((prev) =>
          prev.map((s, idx) =>
            idx === i ? { ...s, state: "done", itemsCount: fileItems.length } : s,
          ),
        );
        setExtractedRows([...collected]);

        // Save each file's extracted items to the quote immediately as it finishes
        if (fileItems.length > 0) {
          const cleanFileItems: QuoteItem[] = fileItems.map((row, idx) => ({
            lp: idx + 1,
            description: row.description,
            quantity: row.quantity,
            unit: row.unit,
            priceNetto: row.priceNetto,
            valueNetto: row.valueNetto,
          }));
          const modeForThisFile: "replace" | "append" =
            firstAppliedMode === null ? initialMode : "append";
          try {
            await onApplyItems(cleanFileItems, modeForThisFile);
            if (firstAppliedMode === null) {
              firstAppliedMode = initialMode;
              setAutoSavedMode(initialMode);
            }
          } catch (saveErr) {
            toast.error(
              saveErr instanceof Error
                ? `Odczytano plik ${file.name}, ale błąd zapisu: ${saveErr.message}`
                : `Odczytano plik ${file.name}, ale nie udało się zapisać pozycji.`,
            );
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Błąd podczas analizy OCR";
        setFileStatuses((prev) =>
          prev.map((s, idx) =>
            idx === i ? { ...s, state: "error", error: message } : s,
          ),
        );
      }
    }

    setProcessing(false);
    if (successCount === 0) {
      toast.error("Nie udało się przetworzyć żadnego z wybranych plików.");
    } else if (collected.length === 0) {
      toast.warning("OCR zakończony, ale nie wykryto żadnych pozycji w wybranych plikach.");
    }
  }

  async function handleApplyCachedItems() {
    if (cachedSelectedItems.length === 0) return;
    const modeToApply: "replace" | "append" = existingItemsCount > 0 ? "append" : "replace";
    setSaving(true);
    try {
      await onApplyItems(cachedSelectedItems, modeToApply);
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Nie udało się zapisać odczytanych pozycji.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmSave() {
    if (extractedRows.length === 0) return;
    setSaving(true);
    try {
      const cleanItems: QuoteItem[] = extractedRows.map((row, idx) => ({
        lp: idx + 1,
        description: row.description,
        quantity: row.quantity,
        unit: row.unit,
        priceNetto: row.priceNetto,
        valueNetto: row.valueNetto,
      }));
      await onApplyItems(cleanItems, applyMode);
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Nie udało się zapisać pozycji wyceny.",
      );
    } finally {
      setSaving(false);
    }
  }

  const totalNetto = useMemo(
    () =>
      Number(
        extractedRows.reduce((sum, r) => sum + (r.valueNetto ?? 0), 0).toFixed(2),
      ),
    [extractedRows],
  );
  const totalVat = Number(((totalNetto * vatRate) / 100).toFixed(2));
  const totalBrutto = Number((totalNetto + totalVat).toFixed(2));
  const multipleSources = selectedFiles.length > 1;

  return (
    <div
      className="fluent-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Wybierz pliki z SharePointa do OCR"
      onClick={(e) => {
        if (e.target === e.currentTarget && !processing && !saving) onClose();
      }}
    >
      <div
        className="fluent-modal"
        style={{
          width: step === "select" ? "min(720px, 94vw)" : "min(960px, 95vw)",
          maxHeight: "88vh",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <header className="fluent-modal-head">
          <div className="fluent-modal-title">
            <span className="fluent-modal-title-icon">
              <I.sparkles s={16} sw={2} />
            </span>
            <span>
              {step === "select"
                ? "Wybierz pliki z SharePointa do OCR"
                : "Wynik odczytu OCR pozycji oferty"}
            </span>
          </div>
          <button
            type="button"
            className="fluent-modal-close"
            onClick={onClose}
            disabled={processing || saving}
            aria-label="Zamknij"
          >
            ×
          </button>
        </header>

        <div
          className="fluent-modal-body"
          style={{
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 14,
            flex: 1,
          }}
        >
          {step === "select" ? (
            !hasSharepoint ? (
              <div
                style={{
                  padding: "28px 20px",
                  textAlign: "center",
                  color: "var(--text-muted)",
                  fontSize: 13,
                  border: "1px dashed var(--border-subtle)",
                  borderRadius: 8,
                }}
              >
                Folder SharePoint nie jest jeszcze utworzony dla tej wyceny. Otwórz zakładkę
                „Pliki”, aby sprawdzić status synchronizacji.
              </div>
            ) : (
              <>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    flexWrap: "wrap",
                    padding: "8px 12px",
                    borderRadius: 8,
                    background: "var(--bg-titlebar)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      flexWrap: "wrap",
                      fontSize: 12.5,
                    }}
                  >
                    {breadcrumbs.map((node, idx) => {
                      const isLast = idx === breadcrumbs.length - 1;
                      return (
                        <span
                          key={`${node.id ?? "root"}-${idx}`}
                          style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                        >
                          {idx > 0 && (
                            <span style={{ color: "var(--text-muted)", display: "inline-flex" }}>
                              <I.chevronRight s={12} />
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={isLast || loadingFolder}
                            onClick={() => navigateBreadcrumb(idx)}
                            style={{
                              background: "transparent",
                              border: "none",
                              padding: "2px 4px",
                              borderRadius: 4,
                              color: isLast ? "var(--text-primary)" : "var(--accent-primary)",
                              fontWeight: isLast ? 600 : 500,
                              cursor: isLast ? "default" : "pointer",
                              fontSize: 12.5,
                            }}
                          >
                            {node.name}
                          </button>
                        </span>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    className="fluent-btn fluent-btn-ghost fluent-btn-sm"
                    onClick={() => setRefreshNonce((n) => n + 1)}
                    disabled={loadingFolder}
                    style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
                  >
                    <I.refresh s={12} /> Odśwież
                  </button>
                </div>

                {folderError && (
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 8,
                      background: "rgba(248, 81, 73, 0.12)",
                      border: "1px solid rgba(248, 81, 73, 0.35)",
                      color: "#ff7b72",
                      fontSize: 12.5,
                    }}
                  >
                    {folderError}
                  </div>
                )}

                <div
                  style={{
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 8,
                    overflow: "hidden",
                    minHeight: 220,
                    maxHeight: 360,
                    overflowY: "auto",
                    background: "var(--bg-base, #0d1117)",
                  }}
                >
                  {loadingFolder ? (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 8,
                        padding: 40,
                        color: "var(--text-muted)",
                        fontSize: 13,
                      }}
                    >
                      <Loader2 size={16} className="animate-spin" />
                      <span>Wczytywanie zawartości SharePoint…</span>
                    </div>
                  ) : entries.length === 0 ? (
                    <div
                      style={{
                        padding: 40,
                        textAlign: "center",
                        color: "var(--text-muted)",
                        fontSize: 13,
                      }}
                    >
                      Ten folder jest pusty.
                    </div>
                  ) : (
                    entries.map((entry) => {
                      const pdf = isPdfEntry(entry);
                      const checked = selectedMap.has(entry.id);
                      const scannedAt = ocrByFileId.get(entry.id);

                      if (entry.isFolder) {
                        return (
                          <button
                            key={entry.id}
                            type="button"
                            onClick={() => enterFolder(entry)}
                            style={{
                              width: "100%",
                              display: "flex",
                              alignItems: "center",
                              gap: 10,
                              padding: "10px 14px",
                              background: "transparent",
                              border: "none",
                              borderBottom: "1px solid var(--border-subtle)",
                              color: "var(--text-primary)",
                              cursor: "pointer",
                              textAlign: "left",
                            }}
                          >
                            <Folder size={16} color="#e3b341" style={{ flexShrink: 0 }} />
                            <span
                              style={{
                                flex: 1,
                                fontSize: 13,
                                fontWeight: 500,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {entry.name}
                            </span>
                            <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                              {entry.childCount} elem.
                            </span>
                            <span style={{ color: "var(--text-muted)", display: "inline-flex" }}>
                              <I.chevronRight s={13} />
                            </span>
                          </button>
                        );
                      }

                      return (
                        <button
                          key={entry.id}
                          type="button"
                          disabled={!pdf}
                          onClick={() => toggleFileSelection(entry)}
                          style={{
                            width: "100%",
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                            padding: "10px 14px",
                            background: checked ? "rgba(88, 166, 255, 0.1)" : "transparent",
                            border: "none",
                            borderBottom: "1px solid var(--border-subtle)",
                            color: pdf ? "var(--text-primary)" : "var(--text-muted)",
                            opacity: pdf ? 1 : 0.5,
                            cursor: pdf ? "pointer" : "not-allowed",
                            textAlign: "left",
                          }}
                        >
                          <span
                            style={{
                              display: "inline-flex",
                              color: checked ? "#58a6ff" : "var(--text-muted)",
                              flexShrink: 0,
                            }}
                          >
                            {checked ? <CheckSquare size={16} /> : <Square size={16} />}
                          </span>
                          <FileText
                            size={15}
                            color={pdf ? "#ff7b72" : "#8b949e"}
                            style={{ flexShrink: 0 }}
                          />
                          <span
                            style={{
                              flex: 1,
                              fontSize: 13,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                            title={entry.name}
                          >
                            {entry.name}
                          </span>
                          {!pdf && (
                            <span
                              style={{
                                fontSize: 11,
                                padding: "2px 6px",
                                borderRadius: 4,
                                background: "rgba(139, 148, 158, 0.15)",
                                color: "var(--text-muted)",
                              }}
                            >
                              Tylko PDF
                            </span>
                          )}
                          {scannedAt && (() => {
                            const cachedCount = savedItemsByFileId.get(entry.id)?.length ?? 0;
                            return (
                              <span
                                style={{
                                  fontSize: 11,
                                  padding: "2px 7px",
                                  borderRadius: 999,
                                  background: "rgba(63, 185, 80, 0.14)",
                                  color: "#56d364",
                                  border: "1px solid rgba(63, 185, 80, 0.3)",
                                  whiteSpace: "nowrap",
                                }}
                                title={`Ostatni OCR: ${new Date(scannedAt).toLocaleString("pl-PL")}`}
                              >
                                {cachedCount > 0
                                  ? `Już zeskanowany · ${cachedCount} poz.`
                                  : "Już zeskanowany"}
                              </span>
                            );
                          })()}
                          <span
                            style={{
                              fontSize: 11.5,
                              color: "var(--text-muted)",
                              fontFamily: "var(--mono)",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {formatSize(entry.size)}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                {selectedFiles.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-muted)" }}>
                      Zaznaczone pliki do OCR ({selectedFiles.length}):
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {selectedFiles.map((f) => (
                        <span
                          key={f.id}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "4px 8px",
                            borderRadius: 6,
                            background: "rgba(88, 166, 255, 0.12)",
                            border: "1px solid rgba(88, 166, 255, 0.3)",
                            color: "var(--text-primary)",
                            fontSize: 12,
                          }}
                        >
                          <FileText size={12} color="#58a6ff" />
                          <span>{f.name}</span>
                          <button
                            type="button"
                            onClick={() => removeSelected(f.id)}
                            aria-label={`Usuń ${f.name}`}
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "var(--text-muted)",
                              cursor: "pointer",
                              padding: 0,
                              display: "inline-flex",
                              lineHeight: 1,
                            }}
                          >
                            <I.x s={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )
          ) : (
            <>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  padding: 12,
                  borderRadius: 8,
                  background: "var(--bg-titlebar)",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                {fileStatuses.map((st) => (
                  <div
                    key={st.file.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      fontSize: 12.5,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                      {st.state === "running" ? (
                        <Loader2 size={14} className="animate-spin" color="#58a6ff" />
                      ) : st.state === "done" ? (
                        <span style={{ color: "#56d364", display: "inline-flex" }}>
                          <I.check s={14} />
                        </span>
                      ) : st.state === "error" ? (
                        <span style={{ color: "#ff7b72", display: "inline-flex" }}>
                          <I.alert s={14} />
                        </span>
                      ) : (
                        <span style={{ color: "var(--text-muted)", display: "inline-flex" }}>
                          <I.clock s={14} />
                        </span>
                      )}
                      <span
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          color: "var(--text-primary)",
                        }}
                      >
                        {st.file.name}
                      </span>
                    </div>
                    <span
                      style={{
                        fontSize: 12,
                        whiteSpace: "nowrap",
                        color:
                          st.state === "error"
                            ? "#ff7b72"
                            : st.state === "done"
                              ? "#56d364"
                              : "var(--text-muted)",
                      }}
                    >
                      {st.state === "pending" && "Oczekuje…"}
                      {st.state === "running" && "Analizowanie OCR…"}
                      {st.state === "done" && `Odczytano ${st.itemsCount ?? 0} poz.`}
                      {st.state === "error" && (st.error || "Błąd")}
                    </span>
                  </div>
                ))}
              </div>

              {!processing && autoSavedMode && extractedRows.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "10px 12px",
                    borderRadius: 8,
                    background: "rgba(63, 185, 80, 0.12)",
                    border: "1px solid rgba(63, 185, 80, 0.35)",
                    color: "#56d364",
                    fontSize: 12.5,
                    fontWeight: 600,
                  }}
                >
                  <I.check s={15} />
                  <span>
                    Pozycje ({extractedRows.length}) zostały automatycznie{" "}
                    {autoSavedMode === "append" ? "dopisane do wyceny" : "zapisane na wycenie"}.
                    Możesz bezpiecznie zamknąć to okno.
                  </span>
                </div>
              )}

              {!processing && !autoSavedMode && existingItemsCount > 0 && extractedRows.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    flexWrap: "wrap",
                    padding: "10px 12px",
                    borderRadius: 8,
                    background: "rgba(88, 166, 255, 0.08)",
                    border: "1px solid rgba(88, 166, 255, 0.25)",
                    fontSize: 12.5,
                  }}
                >
                  <span style={{ color: "var(--text-secondary)" }}>
                    Wycena ma już <strong>{existingItemsCount}</strong> pozycji. Jak zapisać wynik OCR?
                  </span>
                  <div style={{ display: "inline-flex", gap: 6 }}>
                    <button
                      type="button"
                      className={`fluent-btn fluent-btn-sm${applyMode === "append" ? " fluent-btn-primary" : ""}`}
                      onClick={() => setApplyMode("append")}
                    >
                      Dopisz do obecnych
                    </button>
                    <button
                      type="button"
                      className={`fluent-btn fluent-btn-sm${applyMode === "replace" ? " fluent-btn-primary" : ""}`}
                      onClick={() => setApplyMode("replace")}
                    >
                      Zastąp obecne
                    </button>
                  </div>
                </div>
              )}

              {extractedRows.length > 0 && (
                <div
                  style={{
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 8,
                    overflow: "hidden",
                  }}
                >
                  <div style={{ overflowX: "auto", maxHeight: 320, overflowY: "auto" }}>
                    <table
                      className="qvm-items-table"
                      style={{ width: "100%", borderCollapse: "collapse" }}
                    >
                      <thead>
                        <tr>
                          <th className="qvm-th" style={{ width: 46 }}>Lp.</th>
                          <th className="qvm-th">Opis</th>
                          <th className="qvm-th" style={{ width: 80 }}>Ilość</th>
                          <th className="qvm-th" style={{ width: 70 }}>Jedn.</th>
                          <th className="qvm-th" style={{ width: 120, textAlign: "right" }}>Cena netto</th>
                          <th className="qvm-th" style={{ width: 130, textAlign: "right" }}>Wartość netto</th>
                        </tr>
                      </thead>
                      <tbody>
                        {extractedRows.map((row) => (
                          <tr key={`${row.sourceFileName}-${row.lp}`} className="qvm-tr">
                            <td className="qvm-td" style={{ color: "#8b949e" }}>{row.lp}</td>
                            <td className="qvm-td">
                              <div>{row.description || "—"}</div>
                              {multipleSources && (
                                <div style={{ fontSize: 11, color: "#8b949e", marginTop: 2 }}>
                                  {row.sourceFileName}
                                </div>
                              )}
                            </td>
                            <td className="qvm-td">{row.quantity ?? "—"}</td>
                            <td className="qvm-td">{row.unit ?? "—"}</td>
                            <td className="qvm-td" style={{ textAlign: "right", fontFamily: "var(--mono)" }}>
                              {row.priceNetto != null ? formatPln(row.priceNetto) : "—"}
                            </td>
                            <td className="qvm-td" style={{ textAlign: "right", fontFamily: "var(--mono)", fontWeight: 600 }}>
                              {row.valueNetto != null ? formatPln(row.valueNetto) : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      gap: 18,
                      flexWrap: "wrap",
                      padding: "10px 14px",
                      background: "var(--bg-titlebar)",
                      borderTop: "1px solid var(--border-subtle)",
                      fontSize: 12.5,
                    }}
                  >
                    <span>
                      Netto: <strong style={{ fontFamily: "var(--mono)" }}>{formatPln(totalNetto)}</strong>
                    </span>
                    <span>
                      VAT ({vatRate}%): <strong style={{ fontFamily: "var(--mono)" }}>{formatPln(totalVat)}</strong>
                    </span>
                    <span>
                      Brutto: <strong style={{ fontFamily: "var(--mono)", color: "#56d364" }}>{formatPln(totalBrutto)}</strong>
                    </span>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <footer className="fluent-modal-foot">
          {step === "select" ? (
            <>
              <button
                type="button"
                className="fluent-btn fluent-btn-ghost"
                disabled={saving}
                onClick={onClose}
              >
                Anuluj
              </button>
              {cachedSelectedItems.length > 0 && (
                <button
                  type="button"
                  className={
                    allSelectedHaveCache
                      ? "fluent-btn fluent-btn-primary"
                      : "fluent-btn"
                  }
                  disabled={saving || !hasSharepoint}
                  onClick={() => void handleApplyCachedItems()}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <I.check s={14} />
                  <span>
                    {saving
                      ? "Dodawanie…"
                      : `Dodaj odczytane (${cachedSelectedItems.length} poz.)`}
                  </span>
                </button>
              )}
              <button
                type="button"
                className={
                  allSelectedHaveCache
                    ? "fluent-btn"
                    : "fluent-btn fluent-btn-primary"
                }
                disabled={selectedFiles.length === 0 || !hasSharepoint || saving}
                onClick={() => void handleStartOcr()}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <I.sparkles s={14} />
                <span>
                  {allSelectedHaveCache ? "Skanuj ponownie OCR" : "Uruchom OCR"}
                  {selectedFiles.length > 0 ? ` (${selectedFiles.length})` : ""}
                </span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="fluent-btn fluent-btn-ghost"
                disabled={processing || saving}
                onClick={() => setStep("select")}
              >
                Wróć do plików
              </button>
              {autoSavedMode ? (
                <button
                  type="button"
                  className="fluent-btn fluent-btn-primary"
                  disabled={processing || saving}
                  onClick={onClose}
                >
                  Gotowe (Zamknij)
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="fluent-btn fluent-btn-ghost"
                    disabled={processing || saving}
                    onClick={onClose}
                  >
                    Anuluj
                  </button>
                  <button
                    type="button"
                    className="fluent-btn fluent-btn-primary"
                    disabled={processing || saving || extractedRows.length === 0}
                    onClick={() => void handleConfirmSave()}
                  >
                    {saving
                      ? "Zapisywanie…"
                      : `Zapisz do pozycji wyceny (${extractedRows.length})`}
                  </button>
                </>
              )}
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
