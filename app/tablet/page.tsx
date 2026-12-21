"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  PaintEditor,
  type PaintEditorCadData,
} from "@/app/admin/produkty/_components/PaintEditor";

const COLORS = {
  bg: "#eef1f5",
  panel: "#ffffff",
  border: "#d5dbe4",
  text: "#0f172a",
  muted: "#64748b",
  accent: "#d41d3c",
  accentSoft: "rgba(212, 29, 60, 0.08)",
  success: "#16a34a",
  successDark: "#15803d",
  successSoft: "#dcfce7",
  successText: "#166534",
};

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
        background: COLORS.bg,
        color: COLORS.text,
        padding: 24,
        textAlign: "center",
      }}
    >
      <div style={{ fontSize: 22, fontWeight: 700 }}>{title}</div>
      {text && <div style={{ fontSize: 15, color: COLORS.muted, maxWidth: 480 }}>{text}</div>}
    </div>
  );
}

function LayerToggleButton({
  active,
  label,
  accentColor,
  accentSoft,
  onClick,
}: {
  active: boolean;
  label: string;
  accentColor: string;
  accentSoft: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: "9px 16px",
        borderRadius: 10,
        border: `2px solid ${active ? accentColor : COLORS.border}`,
        background: active ? accentSoft : "#f8fafc",
        color: active ? accentColor : COLORS.text,
        fontSize: 15,
        fontWeight: 700,
        cursor: "pointer",
        lineHeight: 1.15,
        whiteSpace: "nowrap",
        transition: "background 0.15s, border-color 0.15s, color 0.15s",
      }}
    >
      {label}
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
        background: COLORS.panel,
        border: `1px solid ${COLORS.border}`,
        borderRadius: 12,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "10px 14px",
          borderBottom: `1px solid ${COLORS.border}`,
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
            label={showDimensions ? "✓ Wymiary" : "Wymiary"}
            accentColor="#1d4ed8"
            accentSoft="#dbeafe"
            onClick={onToggleDimensions}
          />
          <LayerToggleButton
            active={showColor}
            label={showColor ? "✓ Strona koloru" : "Strona koloru"}
            accentColor="#e11d48"
            accentSoft="#ffe4e6"
            onClick={onToggleColor}
          />
          <LayerToggleButton
            active={isPlain}
            label="Bez dodatków"
            accentColor="#334155"
            accentSoft="#e2e8f0"
            onClick={onClearLayers}
          />
        </div>
        <span style={{ fontSize: 12.5, color: COLORS.muted }}>
          {viewMode === "full"
            ? "Wymiary + strona koloru"
            : viewMode === "dimensions"
              ? "Wymiary i kąty gięcia"
              : viewMode === "color"
                ? "Strona lakierowana"
                : "Sam profil"}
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
  const setItemReceipt = useMutation(api.machiningOrders.setItemReceiptForTablet);
  const setBlachyItemPickedUp = useMutation(api.orderMaterialOrders.setBlachyItemPickedUpForTablet);
  const setBlachyOrderPickedUp = useMutation(api.orderMaterialOrders.setBlachyOrderPickedUpForTablet);
  const setPaintShopItemReceipt = useMutation(api.paintShopOrders.setItemReceiptForTablet);
  const receiveAllPaintShop = useMutation(api.paintShopOrders.receiveAllForTablet);
  const [selectedKind, setSelectedKind] = useState<"machining" | "blachy" | "paintShop">("machining");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedBlachyId, setSelectedBlachyId] = useState<string | null>(null);
  const [selectedPaintShopId, setSelectedPaintShopId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [showDimensions, setShowDimensions] = useState(true);
  const [showColor, setShowColor] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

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
        background: COLORS.bg,
        color: COLORS.text,
        fontFamily: "system-ui, -apple-system, Roboto, sans-serif",
      }}
    >
      {/* LEWA KOLUMNA: ZLECENIA -> POZYCJE */}
      <aside
        style={{
          width: 300,
          flexShrink: 0,
          display: "flex",
          flexDirection: "column",
          background: COLORS.panel,
          borderRight: `1px solid ${COLORS.border}`,
          overflowY: "auto",
        }}
      >
        <div style={{ padding: "14px 16px", borderBottom: `1px solid ${COLORS.border}` }}>
          <div style={{ fontSize: 18, fontWeight: 800 }}>Obróbka</div>
          <div style={{ fontSize: 12, color: COLORS.muted }}>
            Zamówienia: {orders.length}
          </div>
        </div>

        {orders.map((o) => {
          const isOpen = effectiveKind === "machining" && order?._id === o._id;
          return (
            <div key={o._id} style={{ borderBottom: `1px solid ${COLORS.border}` }}>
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
                  padding: "14px 16px",
                  border: "none",
                  background: isOpen ? COLORS.accentSoft : "transparent",
                  cursor: "pointer",
                  display: "block",
                  color: COLORS.text,
                }}
              >
                <div style={{ fontSize: 16, fontWeight: 700 }}>{o.orderNumber}</div>
                {o.crmOrder && (
                  <div style={{ fontSize: 13, color: COLORS.muted, marginTop: 2 }}>
                    {o.crmOrder.orderNumber} · {o.crmOrder.clientName}
                  </div>
                )}
                <div style={{ fontSize: 12, color: COLORS.muted, marginTop: 4 }}>
                  Zamówiono: {formatDatePl(o.orderDate)} · Odbiór: {formatDatePl(o.pickupDate)}
                </div>
                {o.items.length > 0 && (
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color:
                        o.items.filter((i) => i.receivedQuantity >= i.quantity).length > 0
                          ? COLORS.successText
                          : COLORS.muted,
                      marginTop: 4,
                    }}
                  >
                    Odebrano: {o.items.filter((i) => i.receivedQuantity >= i.quantity).length}/
                    {o.items.length}
                  </div>
                )}
              </button>

              {isOpen && (
                <div style={{ padding: "4px 12px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
                  {o.items.length === 0 && (
                    <div style={{ fontSize: 13, color: COLORS.muted, padding: "6px 4px" }}>
                      Brak pozycji.
                    </div>
                  )}
                  {o.items.map((it) => {
                    const active = item?._id === it._id;
                    const received = it.receivedQuantity >= it.quantity;
                    return (
                      <button
                        key={it._id}
                        type="button"
                        onClick={() => setSelectedItemId(it._id)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          padding: 8,
                          borderRadius: 10,
                          border: `1px solid ${
                            active
                              ? COLORS.accent
                              : received
                                ? COLORS.success
                                : COLORS.border
                          }`,
                          background: active
                            ? COLORS.accentSoft
                            : received
                              ? "#f0fdf4"
                              : "#f8fafc",
                          cursor: "pointer",
                          textAlign: "left",
                          color: COLORS.text,
                        }}
                      >
                        <div
                          style={{
                            width: 64,
                            height: 48,
                            flexShrink: 0,
                            borderRadius: 6,
                            border: `1px solid ${COLORS.border}`,
                            background: "#ffffff",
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
                            <span style={{ fontSize: 15, fontWeight: 700 }}>
                              {it.name?.trim() || `Pozycja ${it.position}`}
                            </span>
                            {received && (
                              <span
                                style={{
                                  fontSize: 11,
                                  fontWeight: 700,
                                  color: COLORS.successText,
                                  background: COLORS.successSoft,
                                  padding: "2px 6px",
                                  borderRadius: 999,
                                  flexShrink: 0,
                                }}
                              >
                                ✓
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 12, color: COLORS.text, fontWeight: 600, marginTop: 2 }}>
                            {it.quantity} szt.
                            {it.lengthMm !== undefined ? ` · ${it.lengthMm} mm` : ""}
                          </div>
                          {it.notes && (
                            <div
                              style={{
                                fontSize: 12,
                                color: COLORS.muted,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                maxWidth: 170,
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

        {/* SEKCJA 2: ZAMÓWIENIA BLACHY (BEZ CAD) */}
        <div
          style={{
            padding: "14px 16px",
            borderBottom: `1px solid ${COLORS.border}`,
            borderTop: orders.length > 0 ? `2px solid ${COLORS.border}` : undefined,
            background: "#f8fafc",
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 800 }}>Blachy</div>
          <div style={{ fontSize: 12, color: COLORS.muted }}>
            Zamówienia: {blachyOrders.length}
          </div>
        </div>

        {blachyOrders.map((bo) => {
          const isSelected = effectiveKind === "blachy" && blachyOrder?._id === bo._id;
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
                padding: "14px 16px",
                border: "none",
                borderBottom: `1px solid ${COLORS.border}`,
                background: isSelected ? COLORS.accentSoft : "transparent",
                cursor: "pointer",
                display: "block",
                color: COLORS.text,
              }}
            >
              <div style={{ fontSize: 15, fontWeight: 700 }}>
                {bo.crmOrder.orderNumber}
                {bo.crmOrder.customLabel ? ` (${bo.crmOrder.customLabel})` : ""}
              </div>
              <div style={{ fontSize: 13, color: COLORS.muted, marginTop: 2 }}>
                {bo.crmOrder.clientName}
              </div>
              <div style={{ fontSize: 12, color: COLORS.muted, marginTop: 4 }}>
                {bo.supplierName} · {bo.orderNumber}
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 4 }}>
                <span style={{ fontSize: 12, color: COLORS.muted }}>
                  Odbiór: {formatDatePl(bo.expectedPickupDate)}
                </span>
                {bo.totalItemsCount > 0 && (
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      color: bo.pickedItemsCount > 0 ? COLORS.successText : COLORS.muted,
                    }}
                  >
                    {bo.pickedItemsCount}/{bo.totalItemsCount}
                  </span>
                )}
              </div>
            </button>
          );
        })}

        {/* SEKCJA 3: ZAMÓWIENIA DO LAKIERNI */}
        <div
          style={{
            padding: "14px 16px",
            borderBottom: `1px solid ${COLORS.border}`,
            borderTop:
              orders.length > 0 || blachyOrders.length > 0
                ? `2px solid ${COLORS.border}`
                : undefined,
            background: "#f8fafc",
          }}
        >
          <div style={{ fontSize: 18, fontWeight: 800 }}>Lakiernia</div>
          <div style={{ fontSize: 12, color: COLORS.muted }}>
            Zamówienia: {paintShopOrders.length}
          </div>
        </div>

        {paintShopOrders.map((po) => {
          const isSelected = effectiveKind === "paintShop" && paintShopOrder?._id === po._id;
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
                padding: "14px 16px",
                border: "none",
                borderBottom: `1px solid ${COLORS.border}`,
                background: isSelected ? COLORS.accentSoft : "transparent",
                cursor: "pointer",
                display: "block",
                color: COLORS.text,
              }}
            >
              <div style={{ fontSize: 15, fontWeight: 700 }}>{po.orderNumber}</div>
              {po.crmOrder && (
                <div style={{ fontSize: 13, color: COLORS.muted, marginTop: 2 }}>
                  {po.crmOrder.orderNumber} · {po.crmOrder.clientName}
                </div>
              )}
              {po.supplierName && (
                <div style={{ fontSize: 12, color: COLORS.muted, marginTop: 2 }}>
                  {po.supplierName}
                </div>
              )}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  marginTop: 4,
                }}
              >
                <span style={{ fontSize: 12, color: COLORS.muted }}>
                  Odbiór: {formatDatePl(po.pickupDate)}
                </span>
                {po.totalPieces > 0 && (
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      color: po.receivedPieces > 0 ? COLORS.successText : COLORS.muted,
                    }}
                  >
                    {po.receivedPieces}/{po.totalPieces} szt.
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </aside>

      {/* PRAWA CZĘŚĆ: WIDOK CAD (OBRÓBKA) LUB LISTA POZYCJI (BLACHY / LAKIERNIA) */}
      <main
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          padding: 12,
          gap: 12,
        }}
      >
        {effectiveKind === "paintShop" && paintShopOrder ? (
          <>
            <div
              style={{
                background: COLORS.panel,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 12,
                padding: "14px 18px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 14,
                flexWrap: "wrap",
              }}
            >
              <div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>
                  {paintShopOrder.orderNumber} · Lakiernia
                </div>
                {(paintShopOrder.crmOrder || paintShopOrder.supplierName) && (
                  <div style={{ fontSize: 14, color: COLORS.muted, marginTop: 2 }}>
                    {paintShopOrder.crmOrder
                      ? `${paintShopOrder.crmOrder.orderNumber} · ${paintShopOrder.crmOrder.clientName}`
                      : ""}
                    {paintShopOrder.crmOrder && paintShopOrder.supplierName ? " · " : ""}
                    {paintShopOrder.supplierName ?? ""}
                  </div>
                )}
                <div style={{ fontSize: 13, color: COLORS.muted, marginTop: 2 }}>
                  Zamówiono: {formatDatePl(paintShopOrder.orderDate)} · Odbiór:{" "}
                  <strong>{formatDatePl(paintShopOrder.pickupDate)}</strong>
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
                    padding: "14px 22px",
                    borderRadius: 12,
                    border: `2px solid ${COLORS.successDark}`,
                    background: COLORS.success,
                    color: "#ffffff",
                    fontSize: 16,
                    fontWeight: 800,
                    cursor: busyItemId === paintShopOrder._id ? "wait" : "pointer",
                    boxShadow: "0 4px 14px rgba(22, 163, 74, 0.28)",
                  }}
                >
                  {busyItemId === paintShopOrder._id
                    ? "Zapisywanie…"
                    : "✓ Odbierz wszystko"}
                </button>
              )}
            </div>

            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              {paintShopOrder.items.length === 0 ? (
                <div
                  style={{
                    flex: 1,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    background: COLORS.panel,
                    border: `1px solid ${COLORS.border}`,
                    borderRadius: 12,
                    color: COLORS.muted,
                    fontSize: 16,
                    padding: 24,
                    textAlign: "center",
                  }}
                >
                  Brak pozycji w tym zamówieniu do lakierni.
                </div>
              ) : (
                paintShopOrder.items.map((it) => {
                  const isReceived = it.receivedQuantity >= it.quantity;
                  const isBusy = busyItemId === it._id;
                  const unreceivedCount = paintShopOrder.items.filter(
                    (x) => x.receivedQuantity < x.quantity
                  ).length;
                  const isLastUnreceived = !isReceived && unreceivedCount === 1;

                  return (
                    <div
                      key={it._id}
                      style={{
                        background: isReceived ? "#f0fdf4" : COLORS.panel,
                        border: isReceived
                          ? `2px solid ${COLORS.success}`
                          : `1px solid ${COLORS.border}`,
                        borderRadius: 12,
                        padding: "14px 18px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 16,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            width: 38,
                            height: 38,
                            borderRadius: 10,
                            background: isReceived ? COLORS.successSoft : "#f1f5f9",
                            color: isReceived ? COLORS.successText : COLORS.text,
                            display: "grid",
                            placeItems: "center",
                            fontWeight: 800,
                            fontSize: 15,
                            flexShrink: 0,
                          }}
                        >
                          {it.position}
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                            <span style={{ fontSize: 17, fontWeight: 700, color: COLORS.text }}>
                              {it.name}
                            </span>
                            {it.colorCode && (
                              <span
                                style={{
                                  fontSize: 13,
                                  fontWeight: 700,
                                  padding: "2px 8px",
                                  borderRadius: 6,
                                  background: "#fef3c7",
                                  color: "#92400e",
                                  border: "1px solid #fde68a",
                                }}
                              >
                                {it.colorCode}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 14, color: COLORS.muted, marginTop: 3, display: "flex", gap: 12, flexWrap: "wrap" }}>
                            <span>
                              Ilość: <strong>{it.quantity} szt.</strong>
                            </span>
                            {it.lengthMm !== undefined && (
                              <span>
                                Długość: <strong>{it.lengthMm} mm</strong>
                              </span>
                            )}
                            {it.notes && <span>{it.notes}</span>}
                          </div>
                        </div>
                      </div>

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
                          flexShrink: 0,
                          minWidth: 170,
                          padding: "12px 18px",
                          borderRadius: 10,
                          border: isReceived
                            ? `2px solid ${COLORS.success}`
                            : `2px solid ${COLORS.successDark}`,
                          background: isReceived ? COLORS.successSoft : COLORS.success,
                          color: isReceived ? COLORS.successText : "#ffffff",
                          fontSize: 15,
                          fontWeight: 800,
                          cursor: isBusy ? "wait" : "pointer",
                        }}
                      >
                        {isBusy
                          ? "Zapisywanie…"
                          : isReceived
                            ? "✓ Odebrano"
                            : "✓ Odbierz"}
                      </button>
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
                background: COLORS.panel,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 12,
                padding: "14px 18px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 14,
                flexWrap: "wrap",
              }}
            >
              <div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>
                  {blachyOrder.crmOrder.orderNumber} · Blachy
                </div>
                <div style={{ fontSize: 14, color: COLORS.muted, marginTop: 2 }}>
                  {blachyOrder.crmOrder.clientName} · {blachyOrder.supplierName} · {blachyOrder.orderNumber}
                </div>
                {blachyOrder.expectedPickupDate && (
                  <div style={{ fontSize: 13, color: COLORS.muted, marginTop: 2 }}>
                    Przewidywany odbiór: <strong>{formatDatePl(blachyOrder.expectedPickupDate)}</strong>
                  </div>
                )}
              </div>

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
                  padding: "14px 22px",
                  borderRadius: 12,
                  border: blachyOrder.pickedUp
                    ? `2px solid ${COLORS.success}`
                    : `2px solid ${COLORS.successDark}`,
                  background: blachyOrder.pickedUp ? COLORS.successSoft : COLORS.success,
                  color: blachyOrder.pickedUp ? COLORS.successText : "#ffffff",
                  fontSize: 16,
                  fontWeight: 800,
                  cursor: busyItemId === blachyOrder._id ? "wait" : "pointer",
                  boxShadow: blachyOrder.pickedUp
                    ? "none"
                    : "0 4px 14px rgba(22, 163, 74, 0.28)",
                }}
              >
                {busyItemId === blachyOrder._id
                  ? "Zapisywanie…"
                  : blachyOrder.pickedUp
                    ? "✓ Odebrano całość"
                    : blachyOrder.items.length > 0
                      ? "✓ Odbierz wszystko"
                      : "✓ Potwierdź odbiór"}
              </button>
            </div>

            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              {blachyOrder.items.length === 0 ? (
                <div
                  style={{
                    flex: 1,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    background: COLORS.panel,
                    border: `1px solid ${COLORS.border}`,
                    borderRadius: 12,
                    color: COLORS.muted,
                    fontSize: 16,
                    padding: 24,
                    textAlign: "center",
                  }}
                >
                  Zamówienie bez szczegółowych pozycji — użyj przycisku „Potwierdź odbiór” powyżej.
                </div>
              ) : (
                blachyOrder.items.map((it) => {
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
                        background: it.pickedUp ? "#f0fdf4" : COLORS.panel,
                        border: it.pickedUp
                          ? `2px solid ${COLORS.success}`
                          : `1px solid ${COLORS.border}`,
                        borderRadius: 12,
                        padding: "14px 18px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 16,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            width: 38,
                            height: 38,
                            borderRadius: 10,
                            background: it.pickedUp ? COLORS.successSoft : "#f1f5f9",
                            color: it.pickedUp ? COLORS.successText : COLORS.text,
                            display: "grid",
                            placeItems: "center",
                            fontWeight: 800,
                            fontSize: 15,
                            flexShrink: 0,
                          }}
                        >
                          {it.lp}
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 17, fontWeight: 700, color: COLORS.text }}>
                            {title}
                          </div>
                          <div style={{ fontSize: 14, color: COLORS.muted, marginTop: 3, display: "flex", gap: 12, flexWrap: "wrap" }}>
                            <span>
                              Ilość: <strong>{it.quantity} {it.unit || "szt."}</strong>
                            </span>
                            {dimsLabel && it.description && (
                              <span>
                                Opis: <strong>{it.description}</strong>
                              </span>
                            )}
                            {it.materialSku && (
                              <span>
                                Indeks: <strong>{it.materialSku}</strong>
                              </span>
                            )}
                            {it.glassPosition && (
                              <span>
                                Ozn.: <strong>{it.glassPosition}</strong>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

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
                          flexShrink: 0,
                          minWidth: 170,
                          padding: "12px 18px",
                          borderRadius: 10,
                          border: it.pickedUp
                            ? `2px solid ${COLORS.success}`
                            : `2px solid ${COLORS.successDark}`,
                          background: it.pickedUp ? COLORS.successSoft : COLORS.success,
                          color: it.pickedUp ? COLORS.successText : "#ffffff",
                          fontSize: 15,
                          fontWeight: 800,
                          cursor: isBusy ? "wait" : "pointer",
                        }}
                      >
                        {isBusy
                          ? "Zapisywanie…"
                          : it.pickedUp
                            ? "✓ Odebrano"
                            : "✓ Odbierz"}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </>
        ) : order && item ? (
          <>
            <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
              <span style={{ fontSize: 20, fontWeight: 800 }}>
                {order.orderNumber} · {item.name?.trim() || `Pozycja ${item.position}`}
              </span>
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  color: COLORS.text,
                  background: COLORS.panel,
                  border: `1px solid ${COLORS.border}`,
                  padding: "3px 10px",
                  borderRadius: 8,
                }}
              >
                {item.quantity} szt.
                {item.lengthMm !== undefined ? ` · Długość: ${item.lengthMm} mm` : ""}
              </span>
              {order.crmOrder && (
                <span style={{ fontSize: 14, color: COLORS.muted }}>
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
                  background: COLORS.panel,
                  border: `1px solid ${COLORS.border}`,
                  borderRadius: 12,
                  color: COLORS.muted,
                  fontSize: 16,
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
                  background: COLORS.panel,
                  border: `1px solid ${COLORS.border}`,
                  borderRadius: 12,
                  padding: "12px 16px",
                  maxHeight: 160,
                  overflowY: "auto",
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 700, color: COLORS.muted, marginBottom: 4 }}>
                  OPIS POZYCJI
                </div>
                <div style={{ fontSize: 17, whiteSpace: "pre-wrap", lineHeight: 1.4 }}>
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
                      minWidth: 230,
                      padding: "14px 24px",
                      borderRadius: 12,
                      border: isReceived
                        ? `2px solid ${COLORS.success}`
                        : `2px solid ${COLORS.successDark}`,
                      background: isReceived ? COLORS.successSoft : COLORS.success,
                      color: isReceived ? COLORS.successText : "#ffffff",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 4,
                      cursor: isBusy ? "wait" : "pointer",
                      opacity: isBusy ? 0.7 : 1,
                      boxShadow: isReceived
                        ? "none"
                        : "0 4px 14px rgba(22, 163, 74, 0.28)",
                      transition: "background 0.15s, opacity 0.15s",
                    }}
                  >
                    <span style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.2 }}>
                      {isBusy
                        ? "Zapisywanie…"
                        : isReceived
                          ? "✓ Odebrano"
                          : "✓ Potwierdź odbiór"}
                    </span>
                    <span
                      style={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        opacity: isReceived ? 0.85 : 0.92,
                      }}
                    >
                      {isReceived
                        ? "Dotknij, aby cofnąć"
                        : isLastUnreceived
                          ? `Pozycja ${item.position} (ostatnia)`
                          : `Pozycja ${item.position}`}
                    </span>
                  </button>
                );
              })()}
            </div>
          </>
        ) : (
          <CenteredMessage title="Brak pozycji w tym zamówieniu" />
        )}
      </main>

      {feedback && (
        <div
          role="status"
          style={{
            position: "fixed",
            top: 16,
            right: 16,
            zIndex: 100,
            padding: "12px 18px",
            borderRadius: 10,
            fontSize: 15,
            fontWeight: 700,
            background: feedback.type === "ok" ? "#166534" : "#b91c1c",
            color: "#ffffff",
            boxShadow: "0 8px 24px rgba(0,0,0,0.22)",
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
