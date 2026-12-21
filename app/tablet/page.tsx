"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery } from "convex/react";
import { ArrowLeft, ArrowRight, Check, Eye, Layers, Paintbrush, Ruler, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  PaintEditor,
  type PaintEditorCadData,
} from "@/app/admin/produkty/_components/PaintEditor";
import { CadMiniPreview } from "@/app/admin/produkty/_components/CadMiniPreview";

const TOKENS = {
  bg: "#f3f4f6",
  surface: "#ffffff",
  surfaceSubtle: "#f8fafc",
  surfaceMuted: "#f1f5f9",
  border: "#e2e8f0",
  borderStrong: "#cbd5e1",
  text: "#0f172a",
  textSecondary: "#475569",
  muted: "#64748b",
  brand: "#d41d3c",
  brandSoft: "rgba(212, 29, 60, 0.08)",
  success: "#15803d",
  successDark: "#166534",
  successSoft: "#f0fdf4",
  successBadge: "#dcfce7",
  successBorder: "#bbf7d0",
  error: "#b91c1c",
  paint: "#9a3412",
  paintSoft: "#fff7ed",
  paintBorder: "#fed7aa",
  radiusControl: 8,
  radiusPanel: 10,
  radiusModal: 12,
};

const TABULAR_NUMS = { fontVariantNumeric: "tabular-nums" as const };

function parseCadData(json?: string): PaintEditorCadData | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as Partial<PaintEditorCadData>;
    if (!Array.isArray(parsed.nodes) || parsed.nodes.length === 0) return null;
    return {
      nodes: parsed.nodes,
      segmentCustoms: parsed.segmentCustoms ?? {},
      angleCustoms: parsed.angleCustoms ?? {},
      scaleFactor: typeof parsed.scaleFactor === "number" ? parsed.scaleFactor : 1.0,
      profileColor: typeof parsed.profileColor === "string" ? parsed.profileColor : "#dc2626",
      showLegend: false,
    };
  } catch {
    return null;
  }
}

function formatDatePl(iso?: string): string {
  if (!iso) return "—";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function CenteredMessage({ title, text }: { title: string; text?: string }) {
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        background: TOKENS.bg,
        color: TOKENS.text,
        padding: 24,
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.01em" }}>{title}</div>
      {text && <div style={{ fontSize: 15, color: TOKENS.muted, maxWidth: 460, lineHeight: 1.45 }}>{text}</div>}
    </div>
  );
}

function LayerToggleButton({
  active,
  label,
  icon,
  accentColor,
  accentSoft,
  onClick,
}: {
  active: boolean;
  label: string;
  icon: React.ReactNode;
  accentColor: string;
  accentSoft: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        minHeight: 42,
        padding: "8px 14px",
        borderRadius: TOKENS.radiusControl,
        border: `1.5px solid ${active ? accentColor : TOKENS.borderStrong}`,
        background: active ? accentSoft : TOKENS.surface,
        color: active ? accentColor : TOKENS.textSecondary,
        fontSize: 14,
        fontWeight: 600,
        cursor: "pointer",
        lineHeight: 1.2,
        whiteSpace: "nowrap",
        display: "inline-flex",
        alignItems: "center",
        gap: 7,
        transition: "background 0.15s, border-color 0.15s, color 0.15s",
      }}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function SingleCadPanel({
  cad,
  itemKey,
  showDimensions,
  showColor,
  onToggleDimensions,
  onToggleColor,
  onClearLayers,
}: {
  cad: PaintEditorCadData;
  itemKey: string;
  showDimensions: boolean;
  showColor: boolean;
  onToggleDimensions: () => void;
  onToggleColor: () => void;
  onClearLayers: () => void;
}) {
  const viewMode: "full" | "dimensions" | "color" | "plain" =
    showDimensions && showColor
      ? "full"
      : showDimensions
        ? "dimensions"
        : showColor
          ? "color"
          : "plain";

  const isPlain = !showDimensions && !showColor;

  return (
    <div
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        background: TOKENS.surface,
        border: `1px solid ${TOKENS.border}`,
        borderRadius: TOKENS.radiusPanel,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "10px 14px",
          borderBottom: `1px solid ${TOKENS.border}`,
          background: TOKENS.surfaceSubtle,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <LayerToggleButton
            active={showDimensions}
            label="Wymiary"
            icon={<Ruler size={16} strokeWidth={2} />}
            accentColor={TOKENS.text}
            accentSoft={TOKENS.surfaceMuted}
            onClick={onToggleDimensions}
          />
          <LayerToggleButton
            active={showColor}
            label="Strona koloru"
            icon={<Paintbrush size={16} strokeWidth={2} />}
            accentColor={TOKENS.brand}
            accentSoft={TOKENS.brandSoft}
            onClick={onToggleColor}
          />
          <LayerToggleButton
            active={isPlain}
            label="Sam profil"
            icon={<Layers size={16} strokeWidth={2} />}
            accentColor={TOKENS.textSecondary}
            accentSoft={TOKENS.surfaceMuted}
            onClick={onClearLayers}
          />
        </div>
        <span style={{ fontSize: 13, color: TOKENS.muted, fontWeight: 500 }}>
          {viewMode === "full"
            ? "Wymiary i strona koloru"
            : viewMode === "dimensions"
              ? "Wymiary i kąty gięcia"
              : viewMode === "color"
                ? "Strona lakierowana"
                : "Bez oznaczeń"}
        </span>
      </div>
      <div style={{ flex: 1, minHeight: 0, padding: 8, display: "flex" }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex" }}>
          <PaintEditor
            key={itemKey}
            onApply={() => {}}
            initialData={cad}
            exportFormat="png"
            readOnly
            minimal
            viewMode={viewMode}
          />
        </div>
      </div>
    </div>
  );
}

function TabletApp({ token }: { token: string }) {
  const orders = useQuery(api.machiningOrders.listForTablet, { token });
  const blachyOrders = useQuery(api.orderMaterialOrders.listBlachyForTablet, { token });
  const paintShopOrders = useQuery(api.paintShopOrders.listForTablet, { token });
  const tabletSuppliers = useQuery(api.paintShopOrders.listSuppliersForTablet, { token });
  const setItemReceipt = useMutation(api.machiningOrders.setItemReceiptForTablet);
  const setBlachyItemPickedUp = useMutation(api.orderMaterialOrders.setBlachyItemPickedUpForTablet);
  const setBlachyOrderPickedUp = useMutation(api.orderMaterialOrders.setBlachyOrderPickedUpForTablet);
  const setPaintShopItemReceipt = useMutation(api.paintShopOrders.setItemReceiptForTablet);
  const receiveAllPaintShop = useMutation(api.paintShopOrders.receiveAllForTablet);
  const redirectFromMachining = useMutation(api.paintShopOrders.redirectFromMachiningForTablet);
  const redirectFromBlachy = useMutation(api.paintShopOrders.redirectFromBlachyForTablet);

  const [selectedKind, setSelectedKind] = useState<"machining" | "blachy" | "paintShop">("machining");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedBlachyId, setSelectedBlachyId] = useState<string | null>(null);
  const [selectedPaintShopId, setSelectedPaintShopId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [showDimensions, setShowDimensions] = useState(true);
  const [showColor, setShowColor] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  type RedirectDraft =
    | {
        kind: "machining";
        machiningOrderId: Id<"machiningOrders">;
        orderNumber: string;
        allItems: Array<{
          _id: Id<"machiningOrderItems">;
          position: number;
          name: string;
          quantity: number;
          lengthMm?: number;
        }>;
        selectedIds: Id<"machiningOrderItems">[];
      }
    | {
        kind: "blachy";
        materialOrderId: Id<"orderMaterialOrders">;
        orderNumber: string;
        allItems: Array<{ lp: number; label: string; quantity: number }>;
        selectedLps: number[];
      };

  const [redirectDraft, setRedirectDraft] = useState<RedirectDraft | null>(null);
  const [redirectStep, setRedirectStep] = useState<1 | 2>(1);
  const [redirectSupplierId, setRedirectSupplierId] = useState<Id<"suppliers"> | null>(null);
  const [redirectSupplierName, setRedirectSupplierName] = useState("");
  const [redirectColorCode, setRedirectColorCode] = useState("");
  const [redirectPickupDate, setRedirectPickupDate] = useState("");
  const [redirectNotes, setRedirectNotes] = useState("");
  const [redirectBusy, setRedirectBusy] = useState(false);
  const [paintShopCadPreview, setPaintShopCadPreview] = useState<{
    name: string;
    cad: PaintEditorCadData;
  } | null>(null);

  function openRedirectModal(draft: RedirectDraft) {
    setRedirectDraft(draft);
    setRedirectStep(draft.allItems.length > 1 ? 1 : 2);
    const list = tabletSuppliers ?? [];
    const paintShopList = list.filter((s) => s.isPaintShop);
    const defaultSupplier = paintShopList[0] ?? list[0] ?? null;
    if (defaultSupplier) {
      setRedirectSupplierId(defaultSupplier._id);
      setRedirectSupplierName(defaultSupplier.name);
    } else {
      setRedirectSupplierId(null);
      setRedirectSupplierName("Lakiernia");
    }
    setRedirectColorCode("");
    setRedirectPickupDate("");
    setRedirectNotes("");
  }

  async function handleConfirmRedirect() {
    if (!redirectDraft || redirectBusy) return;
    const suppName = redirectSupplierName.trim();
    if (!suppName) {
      setFeedback({ type: "error", text: "Wybierz lub wpisz dostawcę lakierni." });
      return;
    }

    setRedirectBusy(true);
    setFeedback(null);
    try {
      let res: { orderNumber: string };
      if (redirectDraft.kind === "machining") {
        if (redirectDraft.selectedIds.length === 0) {
          setFeedback({ type: "error", text: "Zaznacz przynajmniej jedną pozycję." });
          setRedirectBusy(false);
          return;
        }
        res = await redirectFromMachining({
          token,
          machiningOrderId: redirectDraft.machiningOrderId,
          itemIds: redirectDraft.selectedIds,
          supplierId: redirectSupplierId ?? undefined,
          supplierName: suppName,
          colorCode: redirectColorCode.trim() || undefined,
          pickupDate: redirectPickupDate || undefined,
          notes: redirectNotes.trim() || undefined,
        });
      } else {
        if (redirectDraft.allItems.length > 0 && redirectDraft.selectedLps.length === 0) {
          setFeedback({ type: "error", text: "Zaznacz przynajmniej jedną pozycję." });
          setRedirectBusy(false);
          return;
        }
        res = await redirectFromBlachy({
          token,
          materialOrderId: redirectDraft.materialOrderId,
          lps: redirectDraft.selectedLps,
          supplierId: redirectSupplierId ?? undefined,
          supplierName: suppName,
          colorCode: redirectColorCode.trim() || undefined,
          pickupDate: redirectPickupDate || undefined,
          notes: redirectNotes.trim() || undefined,
        });
      }

      setRedirectDraft(null);
      setFeedback({
        type: "ok",
        text: `Przekazano do lakierni (${suppName}) — utworzono ${res.orderNumber}`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Nie udało się przekazać do lakierni.",
      });
    } finally {
      setRedirectBusy(false);
    }
  }

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 3200);
    return () => clearTimeout(t);
  }, [feedback]);

  async function handleToggleReceipt(
    itemId: Id<"machiningOrderItems">,
    position: number,
    orderNumber: string,
    isLastUnreceived: boolean,
    nextReceived: boolean
  ) {
    setBusyItemId(itemId);
    setFeedback(null);
    try {
      await setItemReceipt({ token, itemId, received: nextReceived });
      if (nextReceived && isLastUnreceived) {
        setFeedback({
          type: "ok",
          text: `Odebrano wszystkie pozycje — zamówienie ${orderNumber} zakończone`,
        });
      } else {
        setFeedback({
          type: "ok",
          text: nextReceived
            ? `Potwierdzono odbiór: Pozycja ${position}`
            : `Cofnięto odbiór: Pozycja ${position}`,
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Nie udało się zapisać odbioru.",
      });
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleToggleBlachyItem(
    matOrderId: Id<"orderMaterialOrders">,
    lp: number,
    currentlyPicked: boolean,
    orderNumber: string,
    isLastUnreceived: boolean
  ) {
    const busyKey = `${matOrderId}:${lp}`;
    setBusyItemId(busyKey);
    setFeedback(null);
    try {
      await setBlachyItemPickedUp({ token, id: matOrderId, lp });
      if (!currentlyPicked && isLastUnreceived) {
        setFeedback({
          type: "ok",
          text: `Odebrano wszystkie pozycje — zamówienie ${orderNumber} zakończone`,
        });
      } else {
        setFeedback({
          type: "ok",
          text: currentlyPicked
            ? `Cofnięto odbiór pozycji Lp. ${lp}`
            : `Potwierdzono odbiór pozycji Lp. ${lp}`,
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Nie udało się zapisać odbioru.",
      });
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleToggleBlachyOrder(
    matOrderId: Id<"orderMaterialOrders">,
    nextPickedUp: boolean,
    orderNumber: string
  ) {
    setBusyItemId(matOrderId);
    setFeedback(null);
    try {
      await setBlachyOrderPickedUp({ token, id: matOrderId, pickedUp: nextPickedUp });
      setFeedback({
        type: "ok",
        text: nextPickedUp
          ? `Potwierdzono odbiór całego zamówienia ${orderNumber}`
          : `Cofnięto odbiór zamówienia ${orderNumber}`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Nie udało się zapisać odbioru.",
      });
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleTogglePaintShopItem(
    itemId: Id<"paintShopOrderItems">,
    name: string,
    orderNumber: string,
    isLastUnreceived: boolean,
    nextReceived: boolean
  ) {
    setBusyItemId(itemId);
    setFeedback(null);
    try {
      await setPaintShopItemReceipt({ token, itemId, received: nextReceived });
      if (nextReceived && isLastUnreceived) {
        setFeedback({
          type: "ok",
          text: `Odebrano wszystkie pozycje — zamówienie ${orderNumber} zakończone`,
        });
      } else {
        setFeedback({
          type: "ok",
          text: nextReceived ? `Potwierdzono odbiór: ${name}` : `Cofnięto odbiór: ${name}`,
        });
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Nie udało się zapisać odbioru.",
      });
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleReceiveAllPaintShop(
    paintShopOrderId: Id<"paintShopOrders">,
    orderNumber: string
  ) {
    setBusyItemId(paintShopOrderId);
    setFeedback(null);
    try {
      await receiveAllPaintShop({ token, paintShopOrderId, received: true });
      setFeedback({
        type: "ok",
        text: `Odebrano wszystkie pozycje — zamówienie ${orderNumber} zakończone`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Nie udało się zapisać odbioru.",
      });
    } finally {
      setBusyItemId(null);
    }
  }

  if (orders === undefined || blachyOrders === undefined || paintShopOrders === undefined) {
    return <CenteredMessage title="Ładowanie…" />;
  }
  if (orders === null || blachyOrders === null || paintShopOrders === null) {
    return (
      <CenteredMessage
        title="Brak dostępu"
        text="Niepoprawny lub nieaktywny klucz dostępu. Skontaktuj się z administratorem."
      />
    );
  }
  if (orders.length === 0 && blachyOrders.length === 0 && paintShopOrders.length === 0) {
    return (
      <CenteredMessage
        title="Brak zamówień do odbioru"
        text="Gdy zamówienie na obróbkę, blachy lub lakiernię zostanie oznaczone jako zamówione, pojawi się tutaj."
      />
    );
  }

  const effectiveKind: "machining" | "blachy" | "paintShop" =
    selectedKind === "blachy" && blachyOrders.length > 0
      ? "blachy"
      : selectedKind === "paintShop" && paintShopOrders.length > 0
        ? "paintShop"
        : orders.length > 0
          ? "machining"
          : blachyOrders.length > 0
            ? "blachy"
            : "paintShop";

  const order = orders.find((o) => o._id === selectedOrderId) ?? orders[0] ?? null;
  const item = order ? (order.items.find((i) => i._id === selectedItemId) ?? order.items[0] ?? null) : null;
  const cad = item ? parseCadData(item.cadDataJson) : null;
  const blachyOrder = blachyOrders.find((b) => b._id === selectedBlachyId) ?? blachyOrders[0] ?? null;
  const paintShopOrder =
    paintShopOrders.find((p) => p._id === selectedPaintShopId) ?? paintShopOrders[0] ?? null;

  return (
    <div
      style={{
        height: "100vh",
        display: "flex",
        background: TOKENS.bg,
        color: TOKENS.text,
        fontFamily: "system-ui, -apple-system, Roboto, sans-serif",
      }}
    >
      {/* LEWA KOLUMNA: ZAKŁADKI + LISTA ZLECEŃ */}
      <aside
        style={{
          width: 320,
          flexShrink: 0,
          display: "flex",
          flexDirection: "column",
          background: TOKENS.surface,
          borderRight: `1px solid ${TOKENS.border}`,
          minHeight: 0,
        }}
      >
        <div
          style={{
            padding: "10px 10px",
            borderBottom: `1px solid ${TOKENS.border}`,
            background: TOKENS.surfaceSubtle,
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: 6,
            flexShrink: 0,
          }}
        >
          {(
            [
              { key: "machining", label: "Obróbka", count: orders.length },
              { key: "blachy", label: "Blachy", count: blachyOrders.length },
              { key: "paintShop", label: "Lakiernia", count: paintShopOrders.length },
            ] as const
          ).map((tab) => {
            const active = effectiveKind === tab.key;
            const disabled = tab.count === 0;
            return (
              <button
                key={tab.key}
                type="button"
                disabled={disabled}
                onClick={() => setSelectedKind(tab.key)}
                style={{
                  minHeight: 42,
                  padding: "6px 8px",
                  borderRadius: TOKENS.radiusControl,
                  border: active ? `1.5px solid ${TOKENS.brand}` : `1px solid ${TOKENS.border}`,
                  background: active ? TOKENS.brandSoft : TOKENS.surface,
                  color: active ? TOKENS.brand : disabled ? TOKENS.muted : TOKENS.text,
                  opacity: disabled ? 0.5 : 1,
                  fontSize: 13,
                  fontWeight: active ? 700 : 600,
                  cursor: disabled ? "default" : "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 5,
                  whiteSpace: "nowrap",
                }}
              >
                <span>{tab.label}</span>
                <span style={{ ...TABULAR_NUMS, fontSize: 12, opacity: 0.8 }}>({tab.count})</span>
              </button>
            );
          })}
        </div>

        <div style={{ flex: 1, overflowY: "auto", minHeight: 0 }}>
          {effectiveKind === "machining" &&
            orders.map((o) => {
              const isOpen = order?._id === o._id;
              const receivedCount = o.items.filter((i) => i.receivedQuantity >= i.quantity).length;
              return (
                <div key={o._id} style={{ borderBottom: `1px solid ${TOKENS.border}` }}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedKind("machining");
                      setSelectedOrderId(o._id);
                      setSelectedItemId(null);
                    }}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "13px 16px",
                      border: "none",
                      borderLeft: isOpen ? `3px solid ${TOKENS.brand}` : "3px solid transparent",
                      background: isOpen ? TOKENS.brandSoft : "transparent",
                      cursor: "pointer",
                      display: "block",
                      color: TOKENS.text,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ ...TABULAR_NUMS, fontSize: 15.5, fontWeight: 700 }}>{o.orderNumber}</span>
                      {o.items.length > 0 && (
                        <span
                          style={{
                            ...TABULAR_NUMS,
                            fontSize: 12,
                            fontWeight: 600,
                            color: receivedCount > 0 ? TOKENS.successDark : TOKENS.muted,
                          }}
                        >
                          {receivedCount}/{o.items.length}
                        </span>
                      )}
                    </div>
                    {o.crmOrder && (
                      <div style={{ fontSize: 13, color: TOKENS.textSecondary, marginTop: 2 }}>
                        {o.crmOrder.orderNumber} · {o.crmOrder.clientName}
                      </div>
                    )}
                    <div style={{ ...TABULAR_NUMS, fontSize: 12, color: TOKENS.muted, marginTop: 4 }}>
                      Zam. {formatDatePl(o.orderDate)} · Odb. {formatDatePl(o.pickupDate)}
                    </div>
                  </button>

                  {isOpen && (
                    <div style={{ borderTop: `1px solid ${TOKENS.border}`, background: TOKENS.surfaceSubtle }}>
                      {o.items.length === 0 && (
                        <div style={{ fontSize: 13, color: TOKENS.muted, padding: "10px 16px" }}>
                          Brak pozycji.
                        </div>
                      )}
                      {o.items.map((it, idx) => {
                        const active = item?._id === it._id;
                        const received = it.receivedQuantity >= it.quantity;
                        return (
                          <button
                            key={it._id}
                            type="button"
                            onClick={() => setSelectedItemId(it._id)}
                            style={{
                              width: "100%",
                              display: "flex",
                              alignItems: "center",
                              gap: 10,
                              padding: "10px 14px 10px 16px",
                              border: "none",
                              borderBottom: idx < o.items.length - 1 ? `1px solid ${TOKENS.border}` : "none",
                              borderLeft: active ? `3px solid ${TOKENS.brand}` : "3px solid transparent",
                              background: active
                                ? "#fff1f2"
                                : received
                                  ? TOKENS.successSoft
                                  : "transparent",
                              cursor: "pointer",
                              textAlign: "left",
                              color: TOKENS.text,
                            }}
                          >
                            <div
                              style={{
                                width: 60,
                                height: 44,
                                flexShrink: 0,
                                borderRadius: 6,
                                border: `1px solid ${TOKENS.border}`,
                                background: TOKENS.surface,
                                overflow: "hidden",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              {it.drawingUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={it.drawingUrl}
                                  alt={`Pozycja ${it.position}`}
                                  style={{ width: "100%", height: "100%", objectFit: "contain" }}
                                />
                              ) : null}
                            </div>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                                <span style={{ fontSize: 14.5, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                  {it.name?.trim() || `Pozycja ${it.position}`}
                                </span>
                                {received && (
                                  <span
                                    aria-label="Odebrano"
                                    style={{
                                      width: 20,
                                      height: 20,
                                      borderRadius: 999,
                                      background: TOKENS.successBadge,
                                      color: TOKENS.successDark,
                                      display: "inline-flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      flexShrink: 0,
                                    }}
                                  >
                                    <Check size={12} strokeWidth={2.75} />
                                  </span>
                                )}
                              </div>
                              <div style={{ ...TABULAR_NUMS, fontSize: 12.5, color: TOKENS.textSecondary, fontWeight: 600, marginTop: 2 }}>
                                {it.quantity} szt.
                                {it.lengthMm !== undefined ? ` · ${it.lengthMm} mm` : ""}
                              </div>
                              {it.notes && (
                                <div
                                  style={{
                                    fontSize: 12,
                                    color: TOKENS.muted,
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                    marginTop: 1,
                                  }}
                                >
                                  {it.notes}
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

          {effectiveKind === "blachy" &&
            blachyOrders.map((bo) => {
              const isSelected = blachyOrder?._id === bo._id;
              return (
                <button
                  key={bo._id}
                  type="button"
                  onClick={() => {
                    setSelectedKind("blachy");
                    setSelectedBlachyId(bo._id);
                  }}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "13px 16px",
                    border: "none",
                    borderBottom: `1px solid ${TOKENS.border}`,
                    borderLeft: isSelected ? `3px solid ${TOKENS.brand}` : "3px solid transparent",
                    background: isSelected ? TOKENS.brandSoft : "transparent",
                    cursor: "pointer",
                    display: "block",
                    color: TOKENS.text,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ ...TABULAR_NUMS, fontSize: 15, fontWeight: 700 }}>
                      {bo.crmOrder.orderNumber}
                      {bo.crmOrder.customLabel ? ` (${bo.crmOrder.customLabel})` : ""}
                    </span>
                    {bo.totalItemsCount > 0 && (
                      <span
                        style={{
                          ...TABULAR_NUMS,
                          fontSize: 12,
                          fontWeight: 600,
                          color: bo.pickedItemsCount > 0 ? TOKENS.successDark : TOKENS.muted,
                        }}
                      >
                        {bo.pickedItemsCount}/{bo.totalItemsCount}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 13, color: TOKENS.textSecondary, marginTop: 2 }}>
                    {bo.crmOrder.clientName}
                  </div>
                  <div style={{ fontSize: 12, color: TOKENS.muted, marginTop: 3 }}>
                    {bo.supplierName} · <span style={TABULAR_NUMS}>{bo.orderNumber}</span>
                  </div>
                  <div style={{ ...TABULAR_NUMS, fontSize: 12, color: TOKENS.muted, marginTop: 3 }}>
                    Odbiór: {formatDatePl(bo.expectedPickupDate)}
                  </div>
                </button>
              );
            })}

          {effectiveKind === "paintShop" &&
            (() => {
              const groups = new Map<
                string,
                {
                  key: string;
                  orderNumber: string | null;
                  clientName: string | null;
                  orders: typeof paintShopOrders;
                }
              >();
              for (const po of paintShopOrders) {
                const key = po.crmOrder ? po.crmOrder.orderNumber : "__none__";
                const existing = groups.get(key);
                if (existing) {
                  existing.orders.push(po);
                } else {
                  groups.set(key, {
                    key,
                    orderNumber: po.crmOrder?.orderNumber ?? null,
                    clientName: po.crmOrder?.clientName ?? null,
                    orders: [po],
                  });
                }
              }
              const orderedGroups = [...groups.values()].sort((a, b) => {
                if (a.key === "__none__") return 1;
                if (b.key === "__none__") return -1;
                return 0;
              });

              return orderedGroups.map((group) => (
                <div key={group.key} style={{ borderBottom: `1px solid ${TOKENS.border}` }}>
                  <div
                    style={{
                      padding: "10px 16px",
                      background: TOKENS.surfaceSubtle,
                      borderBottom: `1px solid ${TOKENS.border}`,
                      display: "flex",
                      alignItems: "baseline",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ ...TABULAR_NUMS, fontSize: 13.5, fontWeight: 700, color: TOKENS.text }}>
                        {group.orderNumber ?? "Bez zlecenia CRM"}
                      </div>
                      {group.clientName && (
                        <div
                          style={{
                            fontSize: 12,
                            color: TOKENS.textSecondary,
                            marginTop: 1,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {group.clientName}
                        </div>
                      )}
                    </div>
                    <span style={{ ...TABULAR_NUMS, fontSize: 11.5, fontWeight: 600, color: TOKENS.muted, flexShrink: 0 }}>
                      {group.orders.length} zam.
                    </span>
                  </div>

                  {group.orders.map((po, idx) => {
                    const isSelected = paintShopOrder?._id === po._id;
                    return (
                      <button
                        key={po._id}
                        type="button"
                        onClick={() => {
                          setSelectedKind("paintShop");
                          setSelectedPaintShopId(po._id);
                        }}
                        style={{
                          width: "100%",
                          textAlign: "left",
                          padding: "11px 16px 11px 22px",
                          border: "none",
                          borderBottom:
                            idx < group.orders.length - 1 ? `1px solid ${TOKENS.border}` : "none",
                          borderLeft: isSelected ? `3px solid ${TOKENS.brand}` : "3px solid transparent",
                          background: isSelected ? TOKENS.brandSoft : "transparent",
                          cursor: "pointer",
                          display: "block",
                          color: TOKENS.text,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
                          <span style={{ ...TABULAR_NUMS, fontSize: 14.5, fontWeight: 700 }}>{po.orderNumber}</span>
                          {po.totalPieces > 0 && (
                            <span
                              style={{
                                ...TABULAR_NUMS,
                                fontSize: 12,
                                fontWeight: 600,
                                color: po.receivedPieces > 0 ? TOKENS.successDark : TOKENS.muted,
                              }}
                            >
                              {po.receivedPieces}/{po.totalPieces} szt.
                            </span>
                          )}
                        </div>
                        {po.supplierName && (
                          <div style={{ fontSize: 12, color: TOKENS.muted, marginTop: 2 }}>
                            {po.supplierName}
                          </div>
                        )}
                        <div style={{ ...TABULAR_NUMS, fontSize: 12, color: TOKENS.muted, marginTop: 2 }}>
                          Odbiór: {formatDatePl(po.pickupDate)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ));
            })()}
        </div>
      </aside>

      {/* PRAWA CZĘŚĆ: PROCES PRZEKAZANIA DO LAKIERNI LUB WIDOK ZLECENIA */}
      <main
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          padding: 14,
          gap: 12,
        }}
      >
        {redirectDraft ? (
          (() => {
            const hasMultipleItems = redirectDraft.allItems.length > 1;
            const selectedCount =
              redirectDraft.kind === "machining"
                ? redirectDraft.selectedIds.length
                : redirectDraft.selectedLps.length;
            const paintShops = (tabletSuppliers ?? []).filter((s) => s.isPaintShop);
            const supplierChoices = paintShops.length > 0 ? paintShops : (tabletSuppliers ?? []);

            return (
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: "flex",
                  flexDirection: "column",
                  background: TOKENS.surface,
                  border: `1px solid ${TOKENS.border}`,
                  borderRadius: TOKENS.radiusPanel,
                  overflow: "hidden",
                }}
              >
                {/* Nagłówek procesu */}
                <div
                  style={{
                    padding: "12px 18px",
                    borderBottom: `1px solid ${TOKENS.border}`,
                    background: TOKENS.surfaceSubtle,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <button
                      type="button"
                      disabled={redirectBusy}
                      onClick={() => {
                        if (redirectStep === 2 && hasMultipleItems) {
                          setRedirectStep(1);
                        } else {
                          setRedirectDraft(null);
                        }
                      }}
                      style={{
                        minHeight: 44,
                        padding: "8px 14px",
                        borderRadius: TOKENS.radiusControl,
                        border: `1px solid ${TOKENS.borderStrong}`,
                        background: TOKENS.surface,
                        color: TOKENS.text,
                        fontSize: 14,
                        fontWeight: 600,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <ArrowLeft size={16} strokeWidth={2} />
                      <span>{redirectStep === 2 && hasMultipleItems ? "Wstecz" : "Wróć"}</span>
                    </button>
                    <div>
                      <div style={{ fontSize: 18, fontWeight: 700, color: TOKENS.text, display: "flex", alignItems: "center", gap: 8 }}>
                        <Paintbrush size={17} strokeWidth={2} color={TOKENS.paint} />
                        <span>Przekaż do lakierni</span>
                      </div>
                      <div style={{ ...TABULAR_NUMS, fontSize: 13, color: TOKENS.muted, marginTop: 1 }}>
                        {redirectDraft.orderNumber}
                        {hasMultipleItems ? ` · Krok ${redirectStep} z 2` : ""}
                        {selectedCount > 0 ? ` · Wybrano: ${selectedCount} poz.` : ""}
                      </div>
                    </div>
                  </div>

                  {hasMultipleItems && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      {[
                        { step: 1 as const, label: "1. Pozycje" },
                        { step: 2 as const, label: "2. Kolor i wysyłka" },
                      ].map((s) => {
                        const active = redirectStep === s.step;
                        return (
                          <span
                            key={s.step}
                            style={{
                              padding: "6px 12px",
                              borderRadius: TOKENS.radiusControl,
                              fontSize: 13,
                              fontWeight: active ? 700 : 500,
                              background: active ? TOKENS.paintSoft : TOKENS.surface,
                              color: active ? TOKENS.paint : TOKENS.muted,
                              border: `1px solid ${active ? TOKENS.paintBorder : TOKENS.border}`,
                            }}
                          >
                            {s.label}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Treść kroku */}
                <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 20, display: "flex", flexDirection: "column", gap: 20 }}>
                  {redirectStep === 1 && hasMultipleItems ? (
                    <div>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: TOKENS.text }}>
                          Zaznacz pozycje do lakierowania
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setRedirectDraft((prev) => {
                              if (!prev) return prev;
                              if (prev.kind === "machining") {
                                const allSelected = prev.selectedIds.length === prev.allItems.length;
                                return {
                                  ...prev,
                                  selectedIds: allSelected ? [] : prev.allItems.map((x) => x._id),
                                };
                              }
                              const allSelected = prev.selectedLps.length === prev.allItems.length;
                              return {
                                ...prev,
                                selectedLps: allSelected ? [] : prev.allItems.map((x) => x.lp),
                              };
                            })
                          }
                          style={{
                            border: "none",
                            background: "transparent",
                            color: TOKENS.brand,
                            fontSize: 13.5,
                            fontWeight: 600,
                            cursor: "pointer",
                            padding: "6px 8px",
                          }}
                        >
                          {selectedCount === redirectDraft.allItems.length ? "Odznacz wszystko" : "Zaznacz wszystko"}
                        </button>
                      </div>

                      <div
                        style={{
                          border: `1px solid ${TOKENS.border}`,
                          borderRadius: TOKENS.radiusPanel,
                          overflow: "hidden",
                        }}
                      >
                        {redirectDraft.kind === "machining"
                          ? redirectDraft.allItems.map((it, idx) => {
                              const checked = redirectDraft.selectedIds.includes(it._id);
                              return (
                                <button
                                  key={it._id}
                                  type="button"
                                  onClick={() =>
                                    setRedirectDraft((prev) => {
                                      if (!prev || prev.kind !== "machining") return prev;
                                      const exists = prev.selectedIds.includes(it._id);
                                      return {
                                        ...prev,
                                        selectedIds: exists
                                          ? prev.selectedIds.filter((id) => id !== it._id)
                                          : [...prev.selectedIds, it._id],
                                      };
                                    })
                                  }
                                  style={{
                                    width: "100%",
                                    minHeight: 54,
                                    padding: "12px 16px",
                                    border: "none",
                                    borderBottom:
                                      idx < redirectDraft.allItems.length - 1
                                        ? `1px solid ${TOKENS.border}`
                                        : "none",
                                    background: checked ? TOKENS.paintSoft : TOKENS.surface,
                                    color: TOKENS.text,
                                    cursor: "pointer",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: 12,
                                    textAlign: "left",
                                  }}
                                >
                                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                    <span
                                      style={{
                                        width: 24,
                                        height: 24,
                                        borderRadius: 6,
                                        border: checked ? `1.5px solid ${TOKENS.paint}` : `1.5px solid ${TOKENS.borderStrong}`,
                                        background: checked ? TOKENS.paint : TOKENS.surface,
                                        color: "#ffffff",
                                        display: "inline-flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        flexShrink: 0,
                                      }}
                                    >
                                      {checked && <Check size={14} strokeWidth={2.75} />}
                                    </span>
                                    <span style={{ fontSize: 15.5, fontWeight: 600 }}>{it.name}</span>
                                  </div>
                                  <span style={{ ...TABULAR_NUMS, fontSize: 14, color: TOKENS.muted, fontWeight: 600 }}>
                                    {it.quantity} szt.{it.lengthMm ? ` · ${it.lengthMm} mm` : ""}
                                  </span>
                                </button>
                              );
                            })
                          : redirectDraft.allItems.map((it, idx) => {
                              const checked = redirectDraft.selectedLps.includes(it.lp);
                              return (
                                <button
                                  key={it.lp}
                                  type="button"
                                  onClick={() =>
                                    setRedirectDraft((prev) => {
                                      if (!prev || prev.kind !== "blachy") return prev;
                                      const exists = prev.selectedLps.includes(it.lp);
                                      return {
                                        ...prev,
                                        selectedLps: exists
                                          ? prev.selectedLps.filter((lp) => lp !== it.lp)
                                          : [...prev.selectedLps, it.lp],
                                      };
                                    })
                                  }
                                  style={{
                                    width: "100%",
                                    minHeight: 54,
                                    padding: "12px 16px",
                                    border: "none",
                                    borderBottom:
                                      idx < redirectDraft.allItems.length - 1
                                        ? `1px solid ${TOKENS.border}`
                                        : "none",
                                    background: checked ? TOKENS.paintSoft : TOKENS.surface,
                                    color: TOKENS.text,
                                    cursor: "pointer",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: 12,
                                    textAlign: "left",
                                  }}
                                >
                                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                    <span
                                      style={{
                                        width: 24,
                                        height: 24,
                                        borderRadius: 6,
                                        border: checked ? `1.5px solid ${TOKENS.paint}` : `1.5px solid ${TOKENS.borderStrong}`,
                                        background: checked ? TOKENS.paint : TOKENS.surface,
                                        color: "#ffffff",
                                        display: "inline-flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        flexShrink: 0,
                                      }}
                                    >
                                      {checked && <Check size={14} strokeWidth={2.75} />}
                                    </span>
                                    <span style={{ ...TABULAR_NUMS, fontSize: 15.5, fontWeight: 600 }}>
                                      {it.label}
                                    </span>
                                  </div>
                                  <span style={{ ...TABULAR_NUMS, fontSize: 14, color: TOKENS.muted, fontWeight: 600 }}>
                                    {it.quantity} szt.
                                  </span>
                                </button>
                              );
                            })}
                      </div>
                    </div>
                  ) : (
                    <div style={{ maxWidth: 680, display: "flex", flexDirection: "column", gap: 20 }}>
                      {/* Kolor / RAL */}
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: TOKENS.muted, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 10 }}>
                          Kolor / RAL
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                          {["RAL 7016", "RAL 9005", "RAL 9016", "RAL 8019", "RAL 7021"].map((ral) => {
                            const active = redirectColorCode === ral;
                            return (
                              <button
                                key={ral}
                                type="button"
                                onClick={() => setRedirectColorCode(active ? "" : ral)}
                                style={{
                                  ...TABULAR_NUMS,
                                  minHeight: 44,
                                  padding: "8px 14px",
                                  borderRadius: TOKENS.radiusControl,
                                  border: active ? `1.5px solid ${TOKENS.paint}` : `1px solid ${TOKENS.borderStrong}`,
                                  background: active ? TOKENS.paintSoft : TOKENS.surface,
                                  color: active ? TOKENS.paint : TOKENS.text,
                                  fontSize: 14,
                                  fontWeight: 600,
                                  cursor: "pointer",
                                }}
                              >
                                {ral}
                              </button>
                            );
                          })}
                        </div>
                        <input
                          type="text"
                          value={redirectColorCode}
                          onChange={(e) => setRedirectColorCode(e.target.value)}
                          placeholder="Inny kolor / RAL (opcjonalnie)"
                          style={{
                            width: "100%",
                            minHeight: 44,
                            padding: "10px 14px",
                            borderRadius: TOKENS.radiusControl,
                            border: `1px solid ${TOKENS.borderStrong}`,
                            fontSize: 15,
                            color: TOKENS.text,
                            boxSizing: "border-box",
                          }}
                        />
                      </div>

                      {/* Termin i uwagi */}
                      <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: 12 }}>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 700, color: TOKENS.muted, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 8 }}>
                            Termin odbioru
                          </div>
                          <input
                            type="date"
                            value={redirectPickupDate}
                            onChange={(e) => setRedirectPickupDate(e.target.value)}
                            style={{
                              ...TABULAR_NUMS,
                              width: "100%",
                              minHeight: 44,
                              padding: "10px 14px",
                              borderRadius: TOKENS.radiusControl,
                              border: `1px solid ${TOKENS.borderStrong}`,
                              fontSize: 15,
                              color: TOKENS.text,
                              boxSizing: "border-box",
                            }}
                          />
                        </div>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 700, color: TOKENS.muted, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 8 }}>
                            Uwagi
                          </div>
                          <input
                            type="text"
                            value={redirectNotes}
                            onChange={(e) => setRedirectNotes(e.target.value)}
                            placeholder="Uwagi dla lakierni (opcjonalnie)"
                            style={{
                              width: "100%",
                              minHeight: 44,
                              padding: "10px 14px",
                              borderRadius: TOKENS.radiusControl,
                              border: `1px solid ${TOKENS.borderStrong}`,
                              fontSize: 15,
                              color: TOKENS.text,
                              boxSizing: "border-box",
                            }}
                          />
                        </div>
                      </div>

                      {/* Lakiernia (kompaktowe chipy tylko jeśli więcej niż 1) */}
                      {supplierChoices.length > 1 && (
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 700, color: TOKENS.muted, textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 8 }}>
                            Lakiernia
                          </div>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                            {supplierChoices.map((s) => {
                              const active = redirectSupplierId === s._id;
                              return (
                                <button
                                  key={s._id}
                                  type="button"
                                  onClick={() => {
                                    setRedirectSupplierId(s._id);
                                    setRedirectSupplierName(s.name);
                                  }}
                                  style={{
                                    minHeight: 42,
                                    padding: "8px 14px",
                                    borderRadius: TOKENS.radiusControl,
                                    border: active ? `1.5px solid ${TOKENS.paint}` : `1px solid ${TOKENS.borderStrong}`,
                                    background: active ? TOKENS.paintSoft : TOKENS.surface,
                                    color: active ? TOKENS.paint : TOKENS.text,
                                    fontSize: 14,
                                    fontWeight: 600,
                                    cursor: "pointer",
                                  }}
                                >
                                  {s.name}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Dolny pasek akcji procesu */}
                <div
                  style={{
                    padding: "12px 18px",
                    borderTop: `1px solid ${TOKENS.border}`,
                    background: TOKENS.surfaceSubtle,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                  }}
                >
                  <button
                    type="button"
                    disabled={redirectBusy}
                    onClick={() => setRedirectDraft(null)}
                    style={{
                      minHeight: 46,
                      padding: "10px 18px",
                      borderRadius: TOKENS.radiusControl,
                      border: `1px solid ${TOKENS.borderStrong}`,
                      background: TOKENS.surface,
                      color: TOKENS.text,
                      fontSize: 15,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Anuluj
                  </button>

                  {redirectStep === 1 && hasMultipleItems ? (
                    <button
                      type="button"
                      disabled={selectedCount === 0}
                      onClick={() => setRedirectStep(2)}
                      style={{
                        minHeight: 46,
                        padding: "10px 22px",
                        borderRadius: TOKENS.radiusControl,
                        border: `1px solid ${selectedCount > 0 ? TOKENS.paint : TOKENS.borderStrong}`,
                        background: selectedCount > 0 ? TOKENS.paint : TOKENS.borderStrong,
                        color: "#ffffff",
                        fontSize: 15,
                        fontWeight: 700,
                        cursor: selectedCount === 0 ? "not-allowed" : "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <span>Dalej ({selectedCount})</span>
                      <ArrowRight size={17} strokeWidth={2} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={redirectBusy}
                      onClick={() => void handleConfirmRedirect()}
                      style={{
                        minHeight: 46,
                        padding: "10px 22px",
                        borderRadius: TOKENS.radiusControl,
                        border: `1px solid ${TOKENS.paint}`,
                        background: TOKENS.paint,
                        color: "#ffffff",
                        fontSize: 15,
                        fontWeight: 700,
                        cursor: redirectBusy ? "wait" : "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Paintbrush size={16} strokeWidth={2} />
                      <span>{redirectBusy ? "Przekazywanie…" : "Wyślij do lakierni"}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })()
        ) : effectiveKind === "paintShop" && paintShopOrder ? (
          <>
            <div
              style={{
                background: TOKENS.surface,
                border: `1px solid ${TOKENS.border}`,
                borderRadius: TOKENS.radiusPanel,
                padding: "14px 18px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 14,
                flexWrap: "wrap",
              }}
            >
              <div>
                <div style={{ ...TABULAR_NUMS, fontSize: 19, fontWeight: 700, letterSpacing: "-0.01em" }}>
                  {paintShopOrder.orderNumber} · Lakiernia
                </div>
                {(paintShopOrder.crmOrder || paintShopOrder.supplierName) && (
                  <div style={{ fontSize: 14, color: TOKENS.textSecondary, marginTop: 2 }}>
                    {paintShopOrder.crmOrder
                      ? `${paintShopOrder.crmOrder.orderNumber} · ${paintShopOrder.crmOrder.clientName}`
                      : ""}
                    {paintShopOrder.crmOrder && paintShopOrder.supplierName ? " · " : ""}
                    {paintShopOrder.supplierName ?? ""}
                  </div>
                )}
                <div style={{ ...TABULAR_NUMS, fontSize: 13, color: TOKENS.muted, marginTop: 3 }}>
                  Zamówiono: {formatDatePl(paintShopOrder.orderDate)} · Odbiór:{" "}
                  <strong style={{ color: TOKENS.text }}>{formatDatePl(paintShopOrder.pickupDate)}</strong>
                </div>
              </div>

              {paintShopOrder.items.length > 0 && (
                <button
                  type="button"
                  disabled={busyItemId === paintShopOrder._id}
                  onClick={() =>
                    void handleReceiveAllPaintShop(
                      paintShopOrder._id,
                      paintShopOrder.orderNumber
                    )
                  }
                  style={{
                    minHeight: 46,
                    padding: "10px 20px",
                    borderRadius: TOKENS.radiusControl,
                    border: `1px solid ${TOKENS.successDark}`,
                    background: TOKENS.success,
                    color: "#ffffff",
                    fontSize: 15,
                    fontWeight: 700,
                    cursor: busyItemId === paintShopOrder._id ? "wait" : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Check size={18} strokeWidth={2.5} />
                  <span>
                    {busyItemId === paintShopOrder._id
                      ? "Zapisywanie…"
                      : "Odbierz wszystko"}
                  </span>
                </button>
              )}
            </div>

            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                background: TOKENS.surface,
                border: `1px solid ${TOKENS.border}`,
                borderRadius: TOKENS.radiusPanel,
              }}
            >
              {paintShopOrder.items.length === 0 ? (
                <div
                  style={{
                    height: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: TOKENS.muted,
                    fontSize: 15,
                    padding: 24,
                    textAlign: "center",
                  }}
                >
                  Brak pozycji w tym zamówieniu do lakierni.
                </div>
              ) : (
                paintShopOrder.items.map((it, idx) => {
                  const isReceived = it.receivedQuantity >= it.quantity;
                  const isBusy = busyItemId === it._id;
                  const unreceivedCount = paintShopOrder.items.filter(
                    (x) => x.receivedQuantity < x.quantity
                  ).length;
                  const isLastUnreceived = !isReceived && unreceivedCount === 1;
                  const parsedCad = parseCadData(it.cadDataJson);

                  return (
                    <div
                      key={it._id}
                      style={{
                        background: isReceived ? TOKENS.successSoft : "transparent",
                        borderBottom:
                          idx < paintShopOrder.items.length - 1
                            ? `1px solid ${TOKENS.border}`
                            : "none",
                        padding: "13px 18px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 16,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            ...TABULAR_NUMS,
                            width: 34,
                            height: 34,
                            borderRadius: TOKENS.radiusControl,
                            background: isReceived ? TOKENS.successBadge : TOKENS.surfaceMuted,
                            color: isReceived ? TOKENS.successDark : TOKENS.textSecondary,
                            display: "grid",
                            placeItems: "center",
                            fontWeight: 700,
                            fontSize: 14,
                            flexShrink: 0,
                          }}
                        >
                          {it.position}
                        </div>
                        {(it.drawingUrl || parsedCad) && (
                          <button
                            type="button"
                            onClick={() => {
                              if (parsedCad) {
                                setPaintShopCadPreview({ name: it.name, cad: parsedCad });
                              }
                            }}
                            style={{
                              width: 66,
                              height: 48,
                              borderRadius: 6,
                              border: `1px solid ${TOKENS.border}`,
                              background: TOKENS.surface,
                              padding: 0,
                              overflow: "hidden",
                              flexShrink: 0,
                              cursor: parsedCad ? "pointer" : "default",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            {it.drawingUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={it.drawingUrl}
                                alt={it.name}
                                style={{ width: "100%", height: "100%", objectFit: "contain" }}
                              />
                            ) : (
                              <CadMiniPreview cadDataJson={it.cadDataJson} />
                            )}
                          </button>
                        )}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <span style={{ fontSize: 16, fontWeight: 700, color: TOKENS.text }}>
                              {it.name}
                            </span>
                            {it.colorCode && (
                              <span
                                style={{
                                  fontSize: 12.5,
                                  fontWeight: 600,
                                  padding: "2px 8px",
                                  borderRadius: 6,
                                  background: TOKENS.surfaceMuted,
                                  color: TOKENS.textSecondary,
                                  border: `1px solid ${TOKENS.border}`,
                                }}
                              >
                                {it.colorCode}
                              </span>
                            )}
                          </div>
                          <div style={{ ...TABULAR_NUMS, fontSize: 13.5, color: TOKENS.muted, marginTop: 3, display: "flex", gap: 12, flexWrap: "wrap" }}>
                            <span>
                              Ilość: <strong style={{ color: TOKENS.text }}>{it.quantity} szt.</strong>
                            </span>
                            {it.lengthMm !== undefined && (
                              <span>
                                Długość: <strong style={{ color: TOKENS.text }}>{it.lengthMm} mm</strong>
                              </span>
                            )}
                            {it.notes && <span>{it.notes}</span>}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                        {parsedCad && (
                          <button
                            type="button"
                            onClick={() => setPaintShopCadPreview({ name: it.name, cad: parsedCad })}
                            style={{
                              minHeight: 44,
                              padding: "10px 14px",
                              borderRadius: TOKENS.radiusControl,
                              border: `1px solid ${TOKENS.borderStrong}`,
                              background: TOKENS.surface,
                              color: TOKENS.text,
                              fontSize: 14,
                              fontWeight: 600,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            <Eye size={16} strokeWidth={2} />
                            <span>Podgląd CAD</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleTogglePaintShopItem(
                              it._id,
                              it.name,
                              paintShopOrder.orderNumber,
                              isLastUnreceived,
                              !isReceived
                            )
                          }
                          style={{
                            minWidth: 148,
                            minHeight: 44,
                            padding: "10px 16px",
                            borderRadius: TOKENS.radiusControl,
                            border: isReceived
                              ? `1px solid ${TOKENS.successBorder}`
                              : `1px solid ${TOKENS.successDark}`,
                            background: isReceived ? TOKENS.successBadge : TOKENS.success,
                            color: isReceived ? TOKENS.successDark : "#ffffff",
                            fontSize: 14.5,
                            fontWeight: 700,
                            cursor: isBusy ? "wait" : "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 6,
                          }}
                        >
                          <Check size={16} strokeWidth={2.5} />
                          <span>
                            {isBusy
                              ? "Zapisywanie…"
                              : isReceived
                                ? "Odebrano"
                                : "Odbierz"}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : effectiveKind === "blachy" && blachyOrder ? (
          <>
            <div
              style={{
                background: TOKENS.surface,
                border: `1px solid ${TOKENS.border}`,
                borderRadius: TOKENS.radiusPanel,
                padding: "14px 18px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 14,
                flexWrap: "wrap",
              }}
            >
              <div>
                <div style={{ ...TABULAR_NUMS, fontSize: 19, fontWeight: 700, letterSpacing: "-0.01em" }}>
                  {blachyOrder.crmOrder.orderNumber} · Blachy
                </div>
                <div style={{ fontSize: 14, color: TOKENS.textSecondary, marginTop: 2 }}>
                  {blachyOrder.crmOrder.clientName} · {blachyOrder.supplierName} ·{" "}
                  <span style={TABULAR_NUMS}>{blachyOrder.orderNumber}</span>
                </div>
                {blachyOrder.expectedPickupDate && (
                  <div style={{ ...TABULAR_NUMS, fontSize: 13, color: TOKENS.muted, marginTop: 3 }}>
                    Przewidywany odbiór:{" "}
                    <strong style={{ color: TOKENS.text }}>{formatDatePl(blachyOrder.expectedPickupDate)}</strong>
                  </div>
                )}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() =>
                    openRedirectModal({
                      kind: "blachy",
                      materialOrderId: blachyOrder._id,
                      orderNumber: blachyOrder.orderNumber,
                      allItems: blachyOrder.items.map((x) => ({
                        lp: x.lp,
                        label:
                          (x.widthMm && x.heightMm ? `${x.widthMm} × ${x.heightMm} mm` : x.description) ||
                          `Pozycja ${x.lp}`,
                        quantity: x.quantity,
                      })),
                      selectedLps: blachyOrder.items.filter((x) => !x.pickedUp).map((x) => x.lp),
                    })
                  }
                  style={{
                    minHeight: 46,
                    padding: "10px 16px",
                    borderRadius: TOKENS.radiusControl,
                    border: `1px solid ${TOKENS.paintBorder}`,
                    background: TOKENS.paintSoft,
                    color: TOKENS.paint,
                    fontSize: 14.5,
                    fontWeight: 700,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 7,
                  }}
                >
                  <Paintbrush size={16} strokeWidth={2} />
                  <span>Do lakierni</span>
                </button>

                <button
                  type="button"
                  disabled={busyItemId === blachyOrder._id}
                  onClick={() =>
                    void handleToggleBlachyOrder(
                      blachyOrder._id,
                      !blachyOrder.pickedUp,
                      blachyOrder.orderNumber
                    )
                  }
                  style={{
                    minHeight: 46,
                    padding: "10px 20px",
                    borderRadius: TOKENS.radiusControl,
                    border: blachyOrder.pickedUp
                      ? `1px solid ${TOKENS.successBorder}`
                      : `1px solid ${TOKENS.successDark}`,
                    background: blachyOrder.pickedUp ? TOKENS.successBadge : TOKENS.success,
                    color: blachyOrder.pickedUp ? TOKENS.successDark : "#ffffff",
                    fontSize: 15,
                    fontWeight: 700,
                    cursor: busyItemId === blachyOrder._id ? "wait" : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Check size={18} strokeWidth={2.5} />
                  <span>
                    {busyItemId === blachyOrder._id
                      ? "Zapisywanie…"
                      : blachyOrder.pickedUp
                        ? "Odebrano całość"
                        : blachyOrder.items.length > 0
                          ? "Odbierz wszystko"
                          : "Potwierdź odbiór"}
                  </span>
                </button>
              </div>
            </div>

            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                background: TOKENS.surface,
                border: `1px solid ${TOKENS.border}`,
                borderRadius: TOKENS.radiusPanel,
              }}
            >
              {blachyOrder.items.length === 0 ? (
                <div
                  style={{
                    height: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: TOKENS.muted,
                    fontSize: 15,
                    padding: 24,
                    textAlign: "center",
                  }}
                >
                  Brak szczegółowych pozycji. Użyj „Potwierdź odbiór” powyżej.
                </div>
              ) : (
                blachyOrder.items.map((it, idx) => {
                  const busyKey = `${blachyOrder._id}:${it.lp}`;
                  const isBusy = busyItemId === busyKey;
                  const unreceivedCount = blachyOrder.items.filter((x) => !x.pickedUp).length;
                  const isLastUnreceived = !it.pickedUp && unreceivedCount === 1;
                  const dimsLabel =
                    it.widthMm && it.heightMm
                      ? `${it.widthMm} × ${it.heightMm} mm`
                      : it.widthMm
                        ? `${it.widthMm} mm`
                        : it.heightMm
                          ? `${it.heightMm} mm`
                          : null;
                  const title = dimsLabel || it.description || `Pozycja ${it.lp}`;

                  return (
                    <div
                      key={it.lp}
                      style={{
                        background: it.pickedUp ? TOKENS.successSoft : "transparent",
                        borderBottom:
                          idx < blachyOrder.items.length - 1
                            ? `1px solid ${TOKENS.border}`
                            : "none",
                        padding: "13px 18px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 16,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            ...TABULAR_NUMS,
                            width: 34,
                            height: 34,
                            borderRadius: TOKENS.radiusControl,
                            background: it.pickedUp ? TOKENS.successBadge : TOKENS.surfaceMuted,
                            color: it.pickedUp ? TOKENS.successDark : TOKENS.textSecondary,
                            display: "grid",
                            placeItems: "center",
                            fontWeight: 700,
                            fontSize: 14,
                            flexShrink: 0,
                          }}
                        >
                          {it.lp}
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ ...TABULAR_NUMS, fontSize: 16, fontWeight: 700, color: TOKENS.text }}>
                            {title}
                          </div>
                          <div style={{ ...TABULAR_NUMS, fontSize: 13.5, color: TOKENS.muted, marginTop: 3, display: "flex", gap: 12, flexWrap: "wrap" }}>
                            <span>
                              Ilość: <strong style={{ color: TOKENS.text }}>{it.quantity} {it.unit || "szt."}</strong>
                            </span>
                            {dimsLabel && it.description && (
                              <span>
                                Opis: <strong style={{ color: TOKENS.text }}>{it.description}</strong>
                              </span>
                            )}
                            {it.materialSku && (
                              <span>
                                Indeks: <strong style={{ color: TOKENS.text }}>{it.materialSku}</strong>
                              </span>
                            )}
                            {it.glassPosition && (
                              <span>
                                Ozn.: <strong style={{ color: TOKENS.text }}>{it.glassPosition}</strong>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                        {!it.pickedUp && (
                          <button
                            type="button"
                            onClick={() =>
                              openRedirectModal({
                                kind: "blachy",
                                materialOrderId: blachyOrder._id,
                                orderNumber: blachyOrder.orderNumber,
                                allItems: blachyOrder.items.map((x) => ({
                                  lp: x.lp,
                                  label:
                                    (x.widthMm && x.heightMm ? `${x.widthMm} × ${x.heightMm} mm` : x.description) ||
                                    `Pozycja ${x.lp}`,
                                  quantity: x.quantity,
                                })),
                                selectedLps: [it.lp],
                              })
                            }
                            style={{
                              minHeight: 44,
                              padding: "10px 14px",
                              borderRadius: TOKENS.radiusControl,
                              border: `1px solid ${TOKENS.paintBorder}`,
                              background: TOKENS.paintSoft,
                              color: TOKENS.paint,
                              fontSize: 14,
                              fontWeight: 700,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            <Paintbrush size={15} strokeWidth={2} />
                            <span>Do lakierni</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleToggleBlachyItem(
                              blachyOrder._id,
                              it.lp,
                              it.pickedUp,
                              blachyOrder.orderNumber,
                              isLastUnreceived
                            )
                          }
                          style={{
                            minWidth: 144,
                            minHeight: 44,
                            padding: "10px 16px",
                            borderRadius: TOKENS.radiusControl,
                            border: it.pickedUp
                              ? `1px solid ${TOKENS.successBorder}`
                              : `1px solid ${TOKENS.successDark}`,
                            background: it.pickedUp ? TOKENS.successBadge : TOKENS.success,
                            color: it.pickedUp ? TOKENS.successDark : "#ffffff",
                            fontSize: 14.5,
                            fontWeight: 700,
                            cursor: isBusy ? "wait" : "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 6,
                          }}
                        >
                          <Check size={16} strokeWidth={2.5} />
                          <span>
                            {isBusy
                              ? "Zapisywanie…"
                              : it.pickedUp
                                ? "Odebrano"
                                : "Odbierz"}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : order && item ? (
          <>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                <span style={{ ...TABULAR_NUMS, fontSize: 19, fontWeight: 700, letterSpacing: "-0.01em" }}>
                  {order.orderNumber} · {item.name?.trim() || `Pozycja ${item.position}`}
                </span>
                <span style={{ ...TABULAR_NUMS, fontSize: 15, fontWeight: 600, color: TOKENS.textSecondary }}>
                  {item.quantity} szt.
                  {item.lengthMm !== undefined ? ` · ${item.lengthMm} mm` : ""}
                </span>
              </div>
              {order.crmOrder && (
                <span style={{ fontSize: 14, color: TOKENS.muted }}>
                  {order.crmOrder.orderNumber} · {order.crmOrder.clientName}
                </span>
              )}
            </div>

            {cad ? (
              <SingleCadPanel
                cad={cad}
                itemKey={`${item._id}:${item.cadDataJson ?? ""}`}
                showDimensions={showDimensions}
                showColor={showColor}
                onToggleDimensions={() => setShowDimensions((v) => !v)}
                onToggleColor={() => setShowColor((v) => !v)}
                onClearLayers={() => {
                  setShowDimensions(false);
                  setShowColor(false);
                }}
              />
            ) : (
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: TOKENS.surface,
                  border: `1px solid ${TOKENS.border}`,
                  borderRadius: TOKENS.radiusPanel,
                  color: TOKENS.muted,
                  fontSize: 15,
                }}
              >
                Brak rysunku dla tej pozycji.
              </div>
            )}

            <div style={{ display: "flex", gap: 12, alignItems: "stretch" }}>
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  background: TOKENS.surface,
                  border: `1px solid ${TOKENS.border}`,
                  borderRadius: TOKENS.radiusPanel,
                  padding: "12px 16px",
                  maxHeight: 150,
                  overflowY: "auto",
                }}
              >
                <div style={{ fontSize: 11.5, fontWeight: 700, color: TOKENS.muted, letterSpacing: "0.04em", marginBottom: 4 }}>
                  OPIS POZYCJI
                </div>
                <div style={{ fontSize: 16, whiteSpace: "pre-wrap", lineHeight: 1.4, color: item.notes?.trim() ? TOKENS.text : TOKENS.muted }}>
                  {item.notes?.trim() ? item.notes : "Brak opisu."}
                </div>
              </div>

              {(() => {
                const isReceived = item.receivedQuantity >= item.quantity;
                const isBusy = busyItemId === item._id;
                const unreceivedCount = order.items.filter(
                  (i) => i.receivedQuantity < i.quantity
                ).length;
                const isLastUnreceived = !isReceived && unreceivedCount === 1;

                return (
                  <div style={{ display: "flex", gap: 10, flexShrink: 0 }}>
                    {!isReceived && (
                      <button
                        type="button"
                        onClick={() =>
                          openRedirectModal({
                            kind: "machining",
                            machiningOrderId: order._id,
                            orderNumber: order.orderNumber,
                            allItems: order.items
                              .filter((x) => x.receivedQuantity < x.quantity)
                              .map((x) => ({
                                _id: x._id,
                                position: x.position,
                                name: x.name?.trim() || `Pozycja ${x.position}`,
                                quantity: x.quantity,
                                lengthMm: x.lengthMm,
                              })),
                            selectedIds: [item._id],
                          })
                        }
                        style={{
                          minHeight: 60,
                          padding: "12px 18px",
                          borderRadius: TOKENS.radiusPanel,
                          border: `1px solid ${TOKENS.paintBorder}`,
                          background: TOKENS.paintSoft,
                          color: TOKENS.paint,
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 3,
                          cursor: "pointer",
                        }}
                      >
                        <span style={{ fontSize: 15.5, fontWeight: 700, lineHeight: 1.2, display: "inline-flex", alignItems: "center", gap: 7 }}>
                          <Paintbrush size={16} strokeWidth={2} />
                          <span>Do lakierni</span>
                        </span>
                        <span style={{ fontSize: 12, fontWeight: 500, opacity: 0.85 }}>
                          Przekaż pozycję
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        void handleToggleReceipt(
                          item._id,
                          item.position,
                          order.orderNumber,
                          isLastUnreceived,
                          !isReceived
                        )
                      }
                      style={{
                        flexShrink: 0,
                        minWidth: 200,
                        minHeight: 60,
                        padding: "12px 20px",
                        borderRadius: TOKENS.radiusPanel,
                        border: isReceived
                          ? `1px solid ${TOKENS.successBorder}`
                          : `1px solid ${TOKENS.successDark}`,
                        background: isReceived ? TOKENS.successBadge : TOKENS.success,
                        color: isReceived ? TOKENS.successDark : "#ffffff",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 3,
                        cursor: isBusy ? "wait" : "pointer",
                        opacity: isBusy ? 0.7 : 1,
                        transition: "background 0.15s, opacity 0.15s",
                      }}
                    >
                      <span style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.2, display: "inline-flex", alignItems: "center", gap: 7 }}>
                        <Check size={18} strokeWidth={2.5} />
                        <span>
                          {isBusy
                            ? "Zapisywanie…"
                            : isReceived
                              ? "Odebrano"
                              : "Potwierdź odbiór"}
                        </span>
                      </span>
                      <span
                        style={{
                          ...TABULAR_NUMS,
                          fontSize: 12.5,
                          fontWeight: 500,
                          opacity: 0.88,
                        }}
                      >
                        {isReceived
                          ? "Dotknij, aby cofnąć"
                          : isLastUnreceived
                            ? `Pozycja ${item.position} (ostatnia)`
                            : `Pozycja ${item.position}`}
                      </span>
                    </button>
                  </div>
                );
              })()}
            </div>
          </>
        ) : (
          <CenteredMessage title="Brak pozycji w tym zamówieniu" />
        )}
      </main>

      {paintShopCadPreview && (
        <div
          onClick={() => setPaintShopCadPreview(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 130,
            background: "rgba(15, 23, 42, 0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 960,
              height: "84vh",
              background: TOKENS.surface,
              borderRadius: TOKENS.radiusModal,
              border: `1px solid ${TOKENS.border}`,
              boxShadow: "0 12px 32px rgba(15, 23, 42, 0.18)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "10px 16px",
                borderBottom: `1px solid ${TOKENS.border}`,
                background: TOKENS.surfaceSubtle,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <span style={{ fontSize: 16, fontWeight: 700, color: TOKENS.text }}>
                Podgląd CAD · {paintShopCadPreview.name}
              </span>
              <button
                type="button"
                aria-label="Zamknij"
                onClick={() => setPaintShopCadPreview(null)}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: TOKENS.radiusControl,
                  border: `1px solid ${TOKENS.border}`,
                  background: TOKENS.surface,
                  color: TOKENS.text,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                <X size={20} strokeWidth={2} />
              </button>
            </div>
            <div style={{ flex: 1, minHeight: 0, padding: 10, display: "flex" }}>
              <SingleCadPanel
                cad={paintShopCadPreview.cad}
                itemKey={`paint:${paintShopCadPreview.name}`}
                showDimensions={showDimensions}
                showColor={showColor}
                onToggleDimensions={() => setShowDimensions((v) => !v)}
                onToggleColor={() => setShowColor((v) => !v)}
                onClearLayers={() => {
                  setShowDimensions(false);
                  setShowColor(false);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          style={{
            position: "fixed",
            top: 16,
            right: 16,
            zIndex: 100,
            padding: "12px 18px",
            borderRadius: TOKENS.radiusControl,
            fontSize: 14.5,
            fontWeight: 600,
            background: feedback.type === "ok" ? TOKENS.successDark : TOKENS.error,
            color: "#ffffff",
            boxShadow: "0 6px 20px rgba(15, 23, 42, 0.16)",
          }}
        >
          {feedback.text}
        </div>
      )}
    </div>
  );
}

function subscribeToHash(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

// Token czytany z fragmentu URL (#token=...) — fragment nie trafia do logów serwera.
// Fallback: ?token=...
function readToken(): string {
  const fromHash = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("token");
  if (fromHash) return fromHash;
  return new URLSearchParams(window.location.search).get("token") ?? "";
}

export default function TabletPage() {
  const token = useSyncExternalStore<string | null>(subscribeToHash, readToken, () => null);

  if (token === null) return <CenteredMessage title="Ładowanie…" />;
  if (!token) {
    return (
      <CenteredMessage
        title="Brak klucza dostępu"
        text="Otwórz aplikację przez skonfigurowany adres z kluczem dostępu."
      />
    );
  }
  return <TabletApp token={token} />;
}
