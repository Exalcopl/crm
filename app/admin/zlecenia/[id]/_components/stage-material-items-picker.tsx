"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { CheckSquare, ChevronDown, ChevronRight, MinusSquare, Package, Square, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

type RefKey = string;

function refKey(materialOrderId: string, lp: number): RefKey {
  return `${materialOrderId}:${lp}`;
}

function formatQty(n: number): string {
  return n.toLocaleString("pl-PL", { maximumFractionDigits: 2 });
}

export function StageMaterialItemsPicker({
  orderId,
  stageId,
  onClose,
}: {
  orderId: Id<"orders">;
  stageId: Id<"orderProductionStages">;
  onClose: () => void;
}) {
  const materialOrders = useQuery(api.orderMaterialOrders.listByOrder, { orderId });
  const stages = useQuery(api.orderProductionStages.listByOrder, { orderId });
  const setItemsMut = useMutation(api.orderProductionStages.setMaterialOrderItems);

  const stage = stages?.find((s) => s._id === stageId);

  // Mapa: pozycja → inny etap, w którym jest obecnie
  const otherStageByKey = useMemo(() => {
    const map = new Map<RefKey, { name: string; color: string }>();
    for (const s of stages ?? []) {
      if (s._id === stageId) continue;
      for (const r of s.materialOrderItems ?? []) {
        map.set(refKey(r.materialOrderId, r.lp), { name: s.name, color: s.color || "#0ea5e9" });
      }
    }
    return map;
  }, [stages, stageId]);

  // Zaznaczenie: null = brak edycji (bierzemy stan zapisany w etapie)
  const [edited, setEdited] = useState<Set<RefKey> | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [supplierFilter, setSupplierFilter] = useState<string>("all");
  const [saving, setSaving] = useState(false);

  const initialSelected = useMemo(
    () =>
      new Set((stage?.materialOrderItems ?? []).map((r) => refKey(r.materialOrderId, r.lp))),
    [stage]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const suppliers = useMemo(() => {
    const set = new Set<string>();
    for (const mo of materialOrders ?? []) set.add(mo.supplierName);
    return Array.from(set);
  }, [materialOrders]);

  const visibleOrders = useMemo(
    () =>
      (materialOrders ?? []).filter(
        (mo) => mo.items.length > 0 && (supplierFilter === "all" || mo.supplierName === supplierFilter)
      ),
    [materialOrders, supplierFilter]
  );

  const sel = edited ?? initialSelected;
  const movedCount = Array.from(sel).filter((k) => otherStageByKey.has(k)).length;

  function toggle(key: RefKey) {
    setEdited((prev) => {
      const next = new Set(prev ?? initialSelected);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleWholeOrder(moId: string, lps: number[]) {
    setEdited((prev) => {
      const next = new Set(prev ?? initialSelected);
      const keys = lps.map((lp) => refKey(moId, lp));
      const allOn = keys.every((k) => next.has(k));
      for (const k of keys) {
        if (allOn) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  }

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    try {
      const items = Array.from(sel).map((k) => {
        const idx = k.lastIndexOf(":");
        return {
          materialOrderId: k.slice(0, idx) as Id<"orderMaterialOrders">,
          lp: Number(k.slice(idx + 1)),
        };
      });
      await setItemsMut({ id: stageId, items });
      toast.success("Zapisano pozycje zamówień etapu");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu");
    } finally {
      setSaving(false);
    }
  }

  const loading = materialOrders === undefined || stages === undefined;

  if (typeof document === "undefined") return null;

  const portalTarget = document.querySelector(".fluent-shell") ?? document.body;

  return createPortal(
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(1, 4, 9, 0.7)",
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        fontFamily: "var(--font)",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(860px, 100%)",
          maxHeight: "85vh",
          display: "flex",
          flexDirection: "column",
          background: "var(--bg-base)",
          border: "1px solid var(--border-subtle)",
          borderRadius: 10,
          overflow: "hidden",
          boxShadow: "0 16px 48px rgba(0,0,0,0.5)",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "12px 16px",
            borderBottom: "1px solid var(--border-default)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <Package size={15} style={{ color: "var(--text-muted)" }} />
            <span style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)" }}>Pozycje z zamówień</span>
            {stage && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, color: "var(--text-secondary)" }}>
                <span style={{ color: "var(--text-faint)" }}>—</span>
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: stage.color || "#0ea5e9" }} />
                {stage.name}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Zamknij"
            style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", padding: 4, display: "inline-flex" }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Supplier filter */}
        {suppliers.length > 1 && (
          <div style={{ padding: "8px 16px", borderBottom: "1px solid var(--border-default)", display: "flex", gap: 2, flexWrap: "wrap" }}>
            {["all", ...suppliers].map((s) => {
              const active = supplierFilter === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSupplierFilter(s)}
                  style={{
                    padding: "3px 9px",
                    borderRadius: 6,
                    border: "none",
                    background: active ? "var(--overlay-hover)" : "transparent",
                    color: active ? "var(--text-primary)" : "var(--text-muted)",
                    fontSize: 12,
                    fontWeight: active ? 600 : 500,
                    cursor: "pointer",
                  }}
                >
                  {s === "all" ? "Wszyscy dostawcy" : s}
                </button>
              );
            })}
          </div>
        )}

        {/* Body */}
        <div style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          {loading ? (
            <div style={{ padding: 32, textAlign: "center", color: "var(--text-dim)", fontSize: 12.5 }}>Ładowanie…</div>
          ) : visibleOrders.length === 0 ? (
            <div style={{ padding: 32, textAlign: "center", color: "var(--text-dim)", fontSize: 12.5 }}>
              Brak zamówień z pozycjami w tym zleceniu. Dodaj je w zakładce „Zamówienia”.
            </div>
          ) : (
            visibleOrders.map((mo) => {
              const lps = mo.items.map((it) => it.lp);
              const selCount = lps.filter((lp) => sel.has(refKey(mo._id, lp))).length;
              const allOn = selCount === lps.length;
              const isCollapsed = Boolean(collapsed[mo._id]);
              const HeaderIcon = allOn ? CheckSquare : selCount > 0 ? MinusSquare : Square;
              return (
                <section
                  key={mo._id}
                  style={{ border: "1px solid var(--bg-elevated)", borderRadius: 8, background: "var(--bg-surface)", overflow: "hidden" }}
                >
                  <div
                    style={{
                      padding: "8px 10px",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      borderBottom: isCollapsed ? "none" : "1px solid var(--border-default)",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setCollapsed((p) => ({ ...p, [mo._id]: !p[mo._id] }))}
                      style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", padding: 2, display: "inline-flex" }}
                    >
                      {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleWholeOrder(mo._id, lps)}
                      title={allOn ? "Odznacz całe zamówienie" : "Zaznacz całe zamówienie"}
                      style={{
                        background: "none",
                        border: "none",
                        color: selCount > 0 ? "#58a6ff" : "var(--text-dim)",
                        cursor: "pointer",
                        padding: 2,
                        display: "inline-flex",
                      }}
                    >
                      <HeaderIcon size={15} />
                    </button>
                    <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-primary)" }}>{mo.materialName}</span>
                    {mo.thicknessLabel && (
                      <span style={{ fontFamily: "var(--mono)", fontSize: 11.5, color: "#8b949e" }}>{mo.thicknessLabel}</span>
                    )}
                    <span style={{ color: "var(--border-subtle)" }}>·</span>
                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{mo.supplierName}</span>
                    <span style={{ color: "var(--border-subtle)" }}>·</span>
                    <span style={{ fontFamily: "var(--mono)", fontSize: 11.5, color: "#6e7681" }}>{mo.orderNumber}</span>
                    <span style={{ marginLeft: "auto", fontSize: 11.5, color: "var(--text-muted)" }}>
                      {selCount}/{lps.length} poz.
                    </span>
                  </div>
                  {!isCollapsed &&
                    mo.items.map((it) => {
                      const key = refKey(mo._id, it.lp);
                      const checked = sel.has(key);
                      const other = otherStageByKey.get(key);
                      const desc =
                        it.description ||
                        it.glassPosition ||
                        (it.widthMm && it.heightMm ? `${it.widthMm} × ${it.heightMm} mm` : "Pozycja");
                      const dims =
                        it.description && it.widthMm && it.heightMm ? `${it.widthMm} × ${it.heightMm} mm` : null;
                      const picked = mo.pickedUp || it.pickedUp;
                      return (
                        <label
                          key={key}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                            padding: "6px 12px 6px 36px",
                            borderTop: "1px solid var(--bg-elevated)",
                            cursor: "pointer",
                            background: checked ? "rgba(56, 139, 253, 0.08)" : "var(--bg-base)",
                            fontSize: 12,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggle(key)}
                            style={{ accentColor: "#388bfd", cursor: "pointer" }}
                          />
                          <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "#6e7681", width: 34 }}>
                            Lp. {it.lp}
                          </span>
                          <span style={{ color: "var(--text-primary)", flex: 1, minWidth: 0 }}>
                            {desc}
                            {dims && (
                              <span style={{ marginLeft: 8, fontFamily: "var(--mono)", fontSize: 11, color: "#8b949e" }}>
                                {dims}
                              </span>
                            )}
                          </span>
                          {other && (
                            <span
                              title={checked ? `Zostanie przeniesione z etapu „${other.name}”` : `Przypisane do etapu „${other.name}”`}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                fontSize: 10.5,
                                color: "var(--text-secondary)",
                                border: "1px solid var(--border-subtle)",
                                borderRadius: 999,
                                padding: "1px 7px",
                                textDecoration: checked ? "line-through" : "none",
                                opacity: checked ? 0.6 : 1,
                              }}
                            >
                              <span style={{ width: 6, height: 6, borderRadius: "50%", background: other.color }} />
                              {other.name}
                            </span>
                          )}
                          <span style={{ fontFamily: "var(--mono)", fontSize: 11.5, color: "#c9d1d9", width: 70, textAlign: "right" }}>
                            {formatQty(it.quantity)} {it.unit || "szt."}
                          </span>
                          <span
                            style={{
                              fontSize: 10.5,
                              fontWeight: 600,
                              width: 64,
                              textAlign: "right",
                              color: picked ? "#3fb950" : "var(--text-muted)",
                            }}
                          >
                            {picked ? "Odebrano" : "Oczekuje"}
                          </span>
                        </label>
                      );
                    })}
                </section>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: "10px 16px",
            borderTop: "1px solid var(--border-default)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
            Zaznaczono: <strong style={{ color: "var(--text-primary)" }}>{sel.size}</strong> poz.
            {movedCount > 0 && (
              <span style={{ marginLeft: 8, color: "#d29922" }}>
                ({movedCount} zostanie przeniesionych z innych etapów)
              </span>
            )}
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="fluent-btn fluent-btn-ghost fluent-btn-sm" onClick={onClose} disabled={saving}>
              Anuluj
            </button>
            <button
              type="button"
              className="fluent-btn fluent-btn-primary fluent-btn-sm"
              onClick={() => void handleSave()}
              disabled={saving || loading || !stage}
            >
              {saving ? "Zapisywanie..." : "Zapisz"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    portalTarget
  );
}
