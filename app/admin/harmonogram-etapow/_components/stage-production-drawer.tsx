"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import {
  Check,
  CheckCheck,
  Factory,
  ImageDown,
  Loader2,
  Maximize2,
  RotateCcw,
  X,
} from "lucide-react";
import {
  extractAndUploadDrawingsFromPdf,
  type DrawingBbox,
} from "../../_lib/pdf-drawings";

interface StageProductionOrderItem {
  lp: number;
  description: string;
  quantity: number | null;
  unit?: string;
}

interface StageProductionStageProp {
  _id: Id<"orderProductionStages">;
  name: string;
  color?: string;
  itemLps: number[];
  producedItemLps?: number[];
  startDate?: string;
  endDate?: string;
  productionStartDate?: string;
  productionEndDate?: string;
}

interface StageProductionOrderProp {
  _id: Id<"orders">;
  orderNumber: string;
  clientName: string;
  items?: StageProductionOrderItem[];
}

interface StageProductionDrawerProps {
  stage: StageProductionStageProp;
  order: StageProductionOrderProp;
  onClose: () => void;
}

interface ItemDrawingRecord {
  lp: number;
  drawingUrl: string | null;
  drawingStorageId?: Id<"_storage">;
  drawingFileItemId?: string;
  drawingPage?: number;
  drawingBbox?: DrawingBbox;
}

function formatPlDate(iso?: string): string {
  if (!iso) return "";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

interface ParsedItemDescription {
  title: string;
  specs: string[];
  attributes: Array<{ label: string; value: string }>;
  details: string[];
}

function parseItemDescription(raw: string): ParsedItemDescription {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { title: "", specs: [], attributes: [], details: [] };
  }

  // Split by comma+space so decimal commas (e.g. "1,1") remain intact
  const commaParts = trimmed
    .split(/,\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (commaParts.length <= 1) {
    // Fallback: try splitting by semicolon+space if no commas
    const semiParts = trimmed
      .split(/;\s+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (semiParts.length <= 1) {
      return { title: trimmed, specs: [], attributes: [], details: [] };
    }
    return {
      title: semiParts[0]!,
      specs: [],
      attributes: [],
      details: semiParts.slice(1),
    };
  }

  const title = commaParts[0]!;
  const specs: string[] = [];
  const attributes: Array<{ label: string; value: string }> = [];
  const details: string[] = [];

  for (const part of commaParts.slice(1)) {
    // Check for "key: value" (e.g. "kolor profili: ...", "kolor okuć: ...; ...")
    const colonIdx = part.indexOf(":");
    if (colonIdx > 0 && colonIdx <= 32) {
      const label = part.slice(0, colonIdx).trim();
      const value = part.slice(colonIdx + 1).trim();
      if (label && value && !/^https?$/i.test(label)) {
        attributes.push({
          label: label.charAt(0).toUpperCase() + label.slice(1),
          value,
        });
        continue;
      }
    }

    // Otherwise split by semicolon+space for individual items/specs
    const subParts = part
      .split(/;\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const sub of subParts) {
      if (
        /^[BHL]\s*=\s*\d+/i.test(sub) ||
        /\bUw\s*[<>=]/i.test(sub) ||
        /\bRw\s*[<>=]/i.test(sub)
      ) {
        specs.push(sub);
      } else {
        details.push(sub);
      }
    }
  }

  return { title, specs, attributes, details };
}

export function StageProductionDrawer({
  stage,
  order,
  onClose,
}: StageProductionDrawerProps) {
  const toggleProducedItem = useMutation(api.orderProductionStages.toggleProducedItem);
  const setAllProduced = useMutation(api.orderProductionStages.setAllProduced);
  const generateUploadUrl = useMutation(api.orders.generateDrawingUploadUrl);
  const attachItemDrawings = useMutation(api.orders.attachItemDrawings);
  const resolvePdfSources = useAction(api.sharepoint.resolveOrderOfferPdfSources);
  const getOfferPdfForOrder = useAction(api.sharepoint.getOfferPdfForOrder);
  const detectItemDrawings = useAction(api.sharepoint.detectItemDrawingsFromPageImages);

  const itemDrawings = useQuery(api.orders.getItemDrawings, { orderId: order._id }) as
    | ItemDrawingRecord[]
    | undefined;

  const [isVisible, setIsVisible] = useState(false);
  const [busyLp, setBusyLp] = useState<number | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [fetchingDrawings, setFetchingDrawings] = useState(false);
  const [hydratingDrawings, setHydratingDrawings] = useState(false);
  const [zoomedItem, setZoomedItem] = useState<{
    lp: number;
    description: string;
    drawingUrl: string;
  } | null>(null);

  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isClosingRef = useRef(false);
  const hydratedKeysRef = useRef<Set<string>>(new Set());

  const prefersReducedMotion = useMemo(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setIsVisible(true);
    });
    return () => {
      cancelAnimationFrame(raf);
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const handleClose = () => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;
    if (prefersReducedMotion) {
      onClose();
      return;
    }
    setIsVisible(false);
    closeTimerRef.current = setTimeout(() => {
      onClose();
    }, 280);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (zoomedItem) {
          setZoomedItem(null);
          return;
        }
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomedItem]);

  const drawingsByLp = useMemo(() => {
    const map = new Map<number, ItemDrawingRecord>();
    for (const d of itemDrawings ?? []) {
      map.set(d.lp, d);
    }
    return map;
  }, [itemDrawings]);

  const stageItems = useMemo(() => {
    const uniqueLps = Array.from(new Set(stage.itemLps)).sort((a, b) => a - b);
    const itemsByLp = new Map<number, StageProductionOrderItem>();
    for (const item of order.items ?? []) {
      itemsByLp.set(item.lp, item);
    }
    return uniqueLps.map((lp) => {
      const found = itemsByLp.get(lp);
      return {
        lp,
        description: found?.description ?? `Pozycja Lp. ${lp}`,
        quantity: found?.quantity ?? 1,
        unit: found?.unit ?? "szt.",
      };
    });
  }, [stage.itemLps, order.items]);

  // Auto-crop items that already have server OCR bbox/page coords but no cached _storage PNG yet
  useEffect(() => {
    if (!itemDrawings || itemDrawings.length === 0) return;
    const pendingByFile = new Map<
      string,
      Array<{ lp: number; description: string; drawingPage: number; drawingBbox: DrawingBbox }>
    >();

    const descByLp = new Map<number, string>();
    for (const it of order.items ?? []) {
      descByLp.set(it.lp, it.description);
    }

    for (const rec of itemDrawings) {
      if (
        !rec.drawingUrl &&
        !rec.drawingStorageId &&
        rec.drawingFileItemId &&
        rec.drawingPage &&
        rec.drawingBbox
      ) {
        const key = `${order._id}:${rec.drawingFileItemId}:${rec.lp}`;
        if (hydratedKeysRef.current.has(key)) continue;
        hydratedKeysRef.current.add(key);

        const list = pendingByFile.get(rec.drawingFileItemId) ?? [];
        list.push({
          lp: rec.lp,
          description: descByLp.get(rec.lp) ?? `Pozycja Lp. ${rec.lp}`,
          drawingPage: rec.drawingPage,
          drawingBbox: rec.drawingBbox,
        });
        pendingByFile.set(rec.drawingFileItemId, list);
      }
    }

    if (pendingByFile.size === 0) return;

    let cancelled = false;
    void (async () => {
      setHydratingDrawings(true);
      try {
        for (const [fileItemId, fileItems] of pendingByFile.entries()) {
          if (cancelled) return;
          const pdf = await getOfferPdfForOrder({ orderId: order._id, fileId: fileItemId });
          if (cancelled) return;
          const uploaded = await extractAndUploadDrawingsFromPdf({
            pdfBase64: pdf.base64,
            fileItemId,
            items: fileItems,
            detectDrawings: detectItemDrawings,
            generateUploadUrl,
            skipVisionDetection: true,
          });
          if (!cancelled && uploaded.length > 0) {
            await attachItemDrawings({ id: order._id, drawings: uploaded });
          }
        }
      } catch (err) {
        console.warn("[stage-production-drawer] Auto-hydration rysunków nie powiodła się:", err);
      } finally {
        if (!cancelled) setHydratingDrawings(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    itemDrawings,
    order._id,
    order.items,
    getOfferPdfForOrder,
    detectItemDrawings,
    generateUploadUrl,
    attachItemDrawings,
  ]);

  const producedSet = useMemo(() => {
    const validLps = new Set(stage.itemLps);
    const set = new Set<number>();
    for (const lp of stage.producedItemLps ?? []) {
      if (validLps.has(lp)) set.add(lp);
    }
    return set;
  }, [stage.itemLps, stage.producedItemLps]);

  const totalCount = stageItems.length;
  const producedCount = producedSet.size;
  const progressPct = totalCount > 0 ? Math.round((producedCount / totalCount) * 100) : 0;
  const allProduced = totalCount > 0 && producedCount === totalCount;
  const anyDrawingPresent = stageItems.some((it) => Boolean(drawingsByLp.get(it.lp)?.drawingUrl));

  const prodStart = stage.productionStartDate ?? stage.startDate;
  const prodEnd = stage.productionEndDate ?? stage.endDate;
  const dateLabel =
    prodStart && prodEnd
      ? prodStart === prodEnd
        ? formatPlDate(prodStart)
        : `${formatPlDate(prodStart)} – ${formatPlDate(prodEnd)}`
      : prodStart
        ? `od ${formatPlDate(prodStart)}`
        : prodEnd
          ? `do ${formatPlDate(prodEnd)}`
          : null;

  const handleToggleItem = async (lp: number) => {
    if (busyLp !== null || bulkBusy) return;
    const nextProduced = !producedSet.has(lp);
    setBusyLp(lp);
    try {
      await toggleProducedItem({
        id: stage._id,
        lp,
        produced: nextProduced,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się zapisać statusu pozycji");
    } finally {
      setBusyLp(null);
    }
  };

  const handleToggleAll = async () => {
    if (totalCount === 0 || bulkBusy || busyLp !== null) return;
    const targetProduced = !allProduced;
    setBulkBusy(true);
    try {
      await setAllProduced({
        id: stage._id,
        produced: targetProduced,
      });
      toast.success(
        targetProduced
          ? "Oznaczono wszystkie pozycje jako wyprodukowane"
          : "Odznaczono wszystkie pozycje"
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się zaktualizować pozycji");
    } finally {
      setBulkBusy(false);
    }
  };

  const handleFetchDrawingsFromPdf = async () => {
    if (fetchingDrawings || hydratingDrawings) return;
    const allOrderItems = (order.items ?? []).map((it) => ({
      lp: it.lp,
      description: it.description,
    }));
    if (allOrderItems.length === 0) {
      toast.error("Zlecenie nie ma jeszcze pozycji do dopasowania rysunków.");
      return;
    }

    setFetchingDrawings(true);
    try {
      const resolved = await resolvePdfSources({ orderId: order._id });
      if (!resolved.hasSharepoint || resolved.files.length === 0) {
        toast.error("Brak plików PDF oferty na SharePoint powiązanym z tym zleceniem.");
        return;
      }

      const matchedLps = new Set<number>();
      let totalUploaded = 0;
      const fileErrors: string[] = [];

      for (const file of resolved.files) {
        const remainingItems = allOrderItems.filter((it) => !matchedLps.has(it.lp));
        if (remainingItems.length === 0) break;

        try {
          const pdf = await getOfferPdfForOrder({
            orderId: order._id,
            fileId: file.fileItemId,
          });
          const uploaded = await extractAndUploadDrawingsFromPdf({
            pdfBase64: pdf.base64,
            fileItemId: file.fileItemId,
            items: remainingItems,
            detectDrawings: detectItemDrawings,
            generateUploadUrl,
          });
          if (uploaded.length > 0) {
            await attachItemDrawings({ id: order._id, drawings: uploaded });
            for (const u of uploaded) matchedLps.add(u.lp);
            totalUploaded += uploaded.length;
          }
        } catch (fileErr) {
          const rawMsg =
            fileErr instanceof Error ? fileErr.message : String(fileErr);
          const cleanMsg = rawMsg
            .replace(/^\[CONVEX [^\]]+\]\s*/i, "")
            .replace(/^\[Request ID: [^\]]+\]\s*/i, "")
            .replace(/^Server Error Called by client\s*/i, "")
            .replace(/^Uncaught Error:\s*/i, "")
            .trim();
          fileErrors.push(`${file.fileName}: ${cleanMsg}`);
          console.warn(
            `[stage-production-drawer] Błąd pobierania rysunków z pliku ${file.fileName}:`,
            fileErr,
          );
        }
      }

      if (totalUploaded > 0) {
        toast.success(`Pobrano i zapisano rysunki dla ${totalUploaded} pozycji.`);
      } else if (fileErrors.length > 0) {
        toast.error(`Błąd analizy rysunków (${fileErrors[0]})`);
      } else {
        const checkedNames = resolved.files.map((f) => f.fileName).join(", ");
        toast.warning(
          `Nie wykryto rysunków technicznych pasujących do pozycji (sprawdzono: ${checkedNames}).`,
        );
      }
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Nie udało się pobrać rysunków z PDF.",
      );
    } finally {
      setFetchingDrawings(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 120,
        display: "flex",
        justifyContent: "flex-end",
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Produkcja etapu ${stage.name}`}
    >
      {/* Backdrop */}
      <div
        onClick={handleClose}
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: "rgba(3, 7, 18, 0.68)",
          backdropFilter: "blur(3px)",
          opacity: isVisible ? 1 : 0,
          transition: prefersReducedMotion ? "none" : "opacity 280ms ease",
        }}
      />

      {/* Drawer panel */}
      <aside
        style={{
          position: "relative",
          zIndex: 1,
          width: "min(860px, 95vw)",
          height: "100%",
          backgroundColor: "var(--bg-surface)",
          borderLeft: "1px solid var(--border-default)",
          boxShadow: "-16px 0 48px rgba(0, 0, 0, 0.55)",
          display: "flex",
          flexDirection: "column",
          color: "var(--text-primary)",
          transform: isVisible ? "translateX(0)" : "translateX(100%)",
          transition: prefersReducedMotion
            ? "none"
            : "transform 320ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "20px 24px 16px",
            borderBottom: "1px solid var(--overlay-border)",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "#fb923c",
              }}
            >
              <Factory size={13} />
              Produkcja etapu
            </span>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Zamknij panel"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 30,
                height: 30,
                borderRadius: 8,
                border: "1px solid var(--overlay-border)",
                background: "var(--overlay-subtle)",
                color: "var(--text-muted)",
                cursor: "pointer",
              }}
            >
              <X size={16} />
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: "9999px",
                backgroundColor: stage.color || "#f97316",
                flexShrink: 0,
              }}
            />
            <h2
              style={{
                margin: 0,
                fontSize: 19,
                fontWeight: 700,
                color: "var(--text-primary)",
                lineHeight: 1.25,
              }}
            >
              {stage.name}
            </h2>
          </div>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 8,
              fontSize: 12.5,
              color: "var(--text-muted)",
            }}
          >
            <span
              style={{
                fontFamily: "var(--font-mono), monospace",
                fontWeight: 600,
                color: "var(--text-primary)",
                background: "var(--overlay-subtle)",
                padding: "2px 7px",
                borderRadius: 5,
              }}
            >
              {order.orderNumber}
            </span>
            <span>·</span>
            <span style={{ color: "var(--text-secondary)", fontWeight: 500 }}>{order.clientName}</span>
            {dateLabel && (
              <>
                <span>·</span>
                <span style={{ color: "var(--tone-orange)", fontWeight: 500 }}>{dateLabel}</span>
              </>
            )}
          </div>

          {/* Progress & actions */}
          <div
            style={{
              marginTop: 4,
              padding: "11px 14px",
              borderRadius: 10,
              background: "var(--overlay-subtle)",
              border: "1px solid var(--overlay-border)",
              display: "flex",
              flexDirection: "column",
              gap: 9,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12.5 }}>
              <span style={{ color: "var(--text-secondary)" }}>
                Wyprodukowano:{" "}
                <strong style={{ color: allProduced ? "var(--tone-success)" : "var(--text-primary)" }}>
                  {producedCount} / {totalCount}
                </strong>{" "}
                {totalCount === 1 ? "pozycja" : totalCount >= 2 && totalCount <= 4 ? "pozycje" : "pozycji"}
              </span>
              <span
                style={{
                  fontWeight: 700,
                  fontSize: 12,
                  color: allProduced ? "var(--tone-success)" : "#fb923c",
                }}
              >
                {progressPct}%
              </span>
            </div>
            <div
              style={{
                height: 6,
                borderRadius: 9999,
                background: "var(--overlay-hover)",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${progressPct}%`,
                  height: "100%",
                  borderRadius: 9999,
                  background: allProduced
                    ? "linear-gradient(90deg, #22c55e, #4ade80)"
                    : "linear-gradient(90deg, #ea580c, #fb923c)",
                  transition: "width 240ms ease",
                }}
              />
            </div>

            {totalCount > 0 && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 8,
                  marginTop: 2,
                }}
              >
                <button
                  type="button"
                  onClick={() => void handleFetchDrawingsFromPdf()}
                  disabled={fetchingDrawings || hydratingDrawings}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    padding: "5px 10px",
                    borderRadius: 7,
                    border: anyDrawingPresent
                      ? "1px solid var(--overlay-border)"
                      : "1px solid rgba(56, 189, 248, 0.35)",
                    background: anyDrawingPresent
                      ? "var(--overlay-subtle)"
                      : "rgba(56, 189, 248, 0.12)",
                    color: anyDrawingPresent ? "var(--text-muted)" : "var(--tone-info)",
                    cursor: fetchingDrawings || hydratingDrawings ? "wait" : "pointer",
                    opacity: fetchingDrawings || hydratingDrawings ? 0.7 : 1,
                  }}
                >
                  {fetchingDrawings || hydratingDrawings ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <ImageDown size={13} />
                  )}
                  {fetchingDrawings
                    ? "Pobieranie rysunków z PDF…"
                    : hydratingDrawings
                      ? "Wycinanie rysunków…"
                      : anyDrawingPresent
                        ? "Odśwież rysunki z PDF"
                        : "Pobierz rysunki z OCR"}
                </button>

                <button
                  type="button"
                  onClick={handleToggleAll}
                  disabled={bulkBusy || busyLp !== null}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    padding: "5px 10px",
                    borderRadius: 7,
                    border: allProduced
                      ? "1px solid var(--overlay-border)"
                      : "1px solid rgba(251, 146, 60, 0.35)",
                    background: allProduced
                      ? "var(--overlay-subtle)"
                      : "rgba(249, 115, 22, 0.14)",
                    color: allProduced ? "var(--text-secondary)" : "var(--tone-orange)",
                    cursor: bulkBusy || busyLp !== null ? "wait" : "pointer",
                    opacity: bulkBusy || busyLp !== null ? 0.65 : 1,
                  }}
                >
                  {allProduced ? <RotateCcw size={13} /> : <CheckCheck size={13} />}
                  {allProduced ? "Odznacz wszystkie" : "Oznacz wszystkie"}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Body: Checklist of items with side-by-side technical drawings */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "16px 24px 28px",
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          {totalCount === 0 ? (
            <div
              style={{
                padding: "32px 18px",
                textAlign: "center",
                borderRadius: 12,
                border: "1px dashed var(--overlay-border)",
                background: "var(--overlay-subtle)",
                color: "var(--text-muted)",
                fontSize: 13,
                lineHeight: 1.5,
              }}
            >
              Brak pozycji przypisanych do tego etapu. Przypisz pozycje w widoku zlecenia.
            </div>
          ) : (
            stageItems.map((item) => {
              const isProduced = producedSet.has(item.lp);
              const isRowBusy = busyLp === item.lp || bulkBusy;
              const drawingUrl = drawingsByLp.get(item.lp)?.drawingUrl ?? null;

              return (
                <div
                  key={item.lp}
                  style={{
                    width: "100%",
                    borderRadius: 11,
                    border: isProduced
                      ? "1px solid rgba(34, 197, 94, 0.35)"
                      : "1px solid var(--border-subtle)",
                    background: isProduced
                      ? "rgba(34, 197, 94, 0.08)"
                      : "var(--overlay-subtle)",
                    display: "flex",
                    alignItems: "stretch",
                    gap: 14,
                    flexWrap: "wrap",
                    padding: "14px 15px",
                    opacity: isRowBusy ? 0.72 : 1,
                    transition: "background-color 160ms ease, border-color 160ms ease",
                  }}
                >
                  {/* Left: toggle button covering checkbox + description */}
                  <button
                    type="button"
                    onClick={() => handleToggleItem(item.lp)}
                    disabled={busyLp !== null || bulkBusy}
                    style={{
                      flex: "1 1 320px",
                      minWidth: 0,
                      textAlign: "left",
                      padding: 0,
                      border: "none",
                      background: "transparent",
                      color: "inherit",
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 12,
                      cursor: isRowBusy ? "wait" : "pointer",
                    }}
                  >
                    {/* Checkbox */}
                    <span
                      style={{
                        width: 21,
                        height: 21,
                        borderRadius: 6,
                        marginTop: 1,
                        flexShrink: 0,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        border: isProduced
                          ? "1px solid #22c55e"
                          : "1.5px solid var(--border-default)",
                        background: isProduced ? "#22c55e" : "var(--bg-elevated)",
                        color: "#052e16",
                        transition: "all 150ms ease",
                      }}
                    >
                      {isProduced && <Check size={13} strokeWidth={3} />}
                    </span>

                    {/* Content */}
                    <div
                      style={{
                        flex: 1,
                        minWidth: 0,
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
                        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: "2px 6px",
                              borderRadius: 5,
                              background: "var(--overlay-hover)",
                              color: "var(--text-primary)",
                            }}
                          >
                            Lp. {item.lp}
                          </span>
                          <span
                            style={{
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: "var(--text-muted)",
                            }}
                          >
                            {item.quantity ?? 1} {item.unit}
                          </span>
                        </div>

                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            padding: "2px 8px",
                            borderRadius: 9999,
                            background: isProduced
                              ? "rgba(34, 197, 94, 0.16)"
                              : "rgba(249, 115, 22, 0.14)",
                            color: isProduced ? "var(--tone-success)" : "var(--tone-orange)",
                            border: isProduced
                              ? "1px solid rgba(34, 197, 94, 0.28)"
                              : "1px solid rgba(249, 115, 22, 0.26)",
                          }}
                        >
                          {isProduced ? "Wyprodukowano" : "Do produkcji"}
                        </span>
                      </div>

                      {(() => {
                        const parsed = parseItemDescription(item.description);
                        const struck = isProduced ? "line-through" : "none";
                        return (
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 8,
                              textDecoration: struck,
                              textDecorationColor: "rgba(74, 222, 128, 0.45)",
                              wordBreak: "break-word",
                            }}
                          >
                            {/* Tytuł pozycji */}
                            <div
                              style={{
                                fontSize: 13.5,
                                fontWeight: 600,
                                lineHeight: 1.35,
                                color: isProduced ? "var(--text-muted)" : "var(--text-primary)",
                              }}
                            >
                              {parsed.title}
                            </div>

                            {/* Pigułki wymiarów i parametrów (B, H, Uw...) */}
                            {parsed.specs.length > 0 && (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                                {parsed.specs.map((spec, idx) => (
                                  <span
                                    key={idx}
                                    style={{
                                      fontFamily: "var(--font-mono), monospace",
                                      fontSize: 11,
                                      fontWeight: 600,
                                      padding: "2px 7px",
                                      borderRadius: 5,
                                      background: "var(--overlay-hover)",
                                      border: "1px solid var(--border-subtle)",
                                      color: isProduced
                                        ? "var(--text-muted)"
                                        : "var(--text-primary)",
                                    }}
                                  >
                                    {spec}
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Pary klucz: wartość (np. Kolor profili, Kolor okuć) */}
                            {parsed.attributes.length > 0 && (
                              <div
                                style={{
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: 4,
                                  padding: "7px 10px",
                                  borderRadius: 7,
                                  background: "var(--bg-elevated)",
                                  border: "1px solid var(--border-subtle)",
                                  fontSize: 12,
                                  lineHeight: 1.4,
                                }}
                              >
                                {parsed.attributes.map((attr, idx) => (
                                  <div
                                    key={idx}
                                    style={{
                                      display: "flex",
                                      flexWrap: "wrap",
                                      gap: "2px 6px",
                                    }}
                                  >
                                    <span
                                      style={{
                                        fontWeight: 600,
                                        color: "var(--text-muted)",
                                      }}
                                    >
                                      {attr.label}:
                                    </span>
                                    <span
                                      style={{
                                        color: isProduced
                                          ? "var(--text-muted)"
                                          : "var(--text-primary)",
                                      }}
                                    >
                                      {attr.value}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Lista składowych i wyposażenia */}
                            {parsed.details.length > 0 && (
                              <ul
                                style={{
                                  margin: 0,
                                  padding: 0,
                                  listStyle: "none",
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: 3,
                                  fontSize: 12.5,
                                  lineHeight: 1.4,
                                  color: isProduced
                                    ? "var(--text-muted)"
                                    : "var(--text-secondary)",
                                }}
                              >
                                {parsed.details.map((detail, idx) => (
                                  <li
                                    key={idx}
                                    style={{
                                      display: "flex",
                                      alignItems: "baseline",
                                      gap: 7,
                                    }}
                                  >
                                    <span
                                      aria-hidden="true"
                                      style={{
                                        color: "var(--text-dim)",
                                        fontSize: 11,
                                        flexShrink: 0,
                                      }}
                                    >
                                      •
                                    </span>
                                    <span>{detail}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </button>

                  {/* Right: CAD / technical drawing preview */}
                  {drawingUrl && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setZoomedItem({
                          lp: item.lp,
                          description: item.description,
                          drawingUrl,
                        });
                      }}
                      title="Kliknij, aby powiększyć rysunek"
                      style={{
                        position: "relative",
                        flex: "0 0 240px",
                        width: 240,
                        maxWidth: "100%",
                        minHeight: 120,
                        maxHeight: 170,
                        padding: 6,
                        borderRadius: 8,
                        border: "1px solid var(--overlay-border)",
                        background: "#ffffff",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        overflow: "hidden",
                        cursor: "zoom-in",
                        alignSelf: "center",
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={drawingUrl}
                        alt={`Rysunek pozycji Lp. ${item.lp}`}
                        style={{
                          maxWidth: "100%",
                          maxHeight: 154,
                          width: "auto",
                          height: "auto",
                          objectFit: "contain",
                          display: "block",
                        }}
                      />
                      <span
                        style={{
                          position: "absolute",
                          right: 6,
                          bottom: 6,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                          padding: "2px 6px",
                          borderRadius: 5,
                          background: "rgba(15, 23, 42, 0.78)",
                          color: "#f8fafc",
                          fontSize: 10,
                          fontWeight: 600,
                        }}
                      >
                        <Maximize2 size={10} />
                        Powiększ
                      </span>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Lightbox for zoomed technical drawing */}
      {zoomedItem && (
        <div
          onClick={() => setZoomedItem(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 140,
            backgroundColor: "rgba(2, 6, 23, 0.85)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(980px, 94vw)",
              maxHeight: "92vh",
              background: "var(--bg-elevated)",
              border: "1px solid var(--overlay-border)",
              borderRadius: 14,
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              boxShadow: "0 24px 64px rgba(0, 0, 0, 0.65)",
            }}
          >
            <div
              style={{
                padding: "12px 16px",
                borderBottom: "1px solid var(--overlay-border)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: "#fb923c",
                    marginRight: 8,
                  }}
                >
                  Lp. {zoomedItem.lp}
                </span>
                <span style={{ fontSize: 13, color: "var(--text-primary)" }}>
                  {zoomedItem.description}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setZoomedItem(null)}
                aria-label="Zamknij podgląd"
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  border: "1px solid var(--overlay-border)",
                  background: "var(--overlay-subtle)",
                  color: "var(--text-muted)",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                <X size={16} />
              </button>
            </div>
            <div
              style={{
                padding: 18,
                background: "#ffffff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "auto",
                maxHeight: "78vh",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={zoomedItem.drawingUrl}
                alt={`Powiększony rysunek pozycji Lp. ${zoomedItem.lp}`}
                style={{
                  maxWidth: "100%",
                  maxHeight: "72vh",
                  width: "auto",
                  height: "auto",
                  objectFit: "contain",
                  display: "block",
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
