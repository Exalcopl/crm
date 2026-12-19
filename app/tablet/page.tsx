"use client";

import { useState, useSyncExternalStore } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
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
      showLegend: typeof parsed.showLegend === "boolean" ? parsed.showLegend : true,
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

function CadPanel({
  title,
  subtitle,
  mode,
  cad,
  panelKey,
}: {
  title: string;
  subtitle: string;
  mode: "dimensions" | "color";
  cad: PaintEditorCadData;
  panelKey: string;
}) {
  return (
    <div
      style={{
        flex: 1,
        minWidth: 0,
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
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <span style={{ fontSize: 16, fontWeight: 700, color: COLORS.text }}>{title}</span>
        <span style={{ fontSize: 12, color: COLORS.muted }}>{subtitle}</span>
      </div>
      <div style={{ flex: 1, minHeight: 0, padding: 8, display: "flex" }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex" }}>
          <PaintEditor
            key={panelKey}
            onApply={() => {}}
            initialData={cad}
            exportFormat="png"
            readOnly
            minimal
            viewMode={mode}
          />
        </div>
      </div>
    </div>
  );
}

function TabletApp({ token }: { token: string }) {
  const orders = useQuery(api.machiningOrders.listForTablet, { token });
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  if (orders === undefined) {
    return <CenteredMessage title="Ładowanie…" />;
  }
  if (orders === null) {
    return (
      <CenteredMessage
        title="Brak dostępu"
        text="Niepoprawny lub nieaktywny klucz dostępu. Skontaktuj się z administratorem."
      />
    );
  }
  if (orders.length === 0) {
    return (
      <CenteredMessage
        title="Brak zamówień na obróbkę"
        text="Gdy zamówienie zostanie oznaczone jako zamówione, pojawi się tutaj."
      />
    );
  }

  const order = orders.find((o) => o._id === selectedOrderId) ?? orders[0]!;
  const item = order.items.find((i) => i._id === selectedItemId) ?? order.items[0] ?? null;
  const cad = item ? parseCadData(item.cadDataJson) : null;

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
          const isOpen = o._id === order._id;
          return (
            <div key={o._id} style={{ borderBottom: `1px solid ${COLORS.border}` }}>
              <button
                type="button"
                onClick={() => {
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
                          border: `1px solid ${active ? COLORS.accent : COLORS.border}`,
                          background: active ? COLORS.accentSoft : "#f8fafc",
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
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 15, fontWeight: 700 }}>Pozycja {it.position}</div>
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
      </aside>

      {/* PRAWA CZĘŚĆ: DWA WIDOKI CAD + OPIS */}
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
        {item ? (
          <>
            <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
              <span style={{ fontSize: 20, fontWeight: 800 }}>
                {order.orderNumber} · Pozycja {item.position}
              </span>
              {order.crmOrder && (
                <span style={{ fontSize: 14, color: COLORS.muted }}>
                  {order.crmOrder.orderNumber} · {order.crmOrder.clientName}
                </span>
              )}
            </div>

            {cad ? (
              <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 12 }}>
                <CadPanel
                  title="Wymiary"
                  subtitle="wymiary i kąty gięcia"
                  mode="dimensions"
                  cad={cad}
                  panelKey={`${item._id}-dimensions`}
                />
                <CadPanel
                  title="Strona koloru"
                  subtitle="strona lakierowana"
                  mode="color"
                  cad={cad}
                  panelKey={`${item._id}-color`}
                />
              </div>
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

            <div
              style={{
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
          </>
        ) : (
          <CenteredMessage title="Brak pozycji w tym zamówieniu" />
        )}
      </main>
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
