"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { Loader2, PackagePlus, X } from "lucide-react";
import type { WmsIndexSelection } from "./wms-index-combobox";

interface CustomFieldDef {
  key: string;
  label: string;
  type: "text" | "number" | "select";
  options?: string[];
  required: boolean;
}

export interface WmsIndexQuickCreateModalProps {
  open: boolean;
  initialQuery: string;
  defaultSupplier?: string;
  onClose: () => void;
  onCreated: (created: WmsIndexSelection) => void;
}

const fieldInputStyle: React.CSSProperties = {
  width: "100%",
  background: "var(--bg-base)",
  border: "1px solid var(--border-subtle)",
  borderRadius: 6,
  padding: "7px 10px",
  fontSize: 12.5,
  color: "var(--text-primary)",
  outline: "none",
  boxSizing: "border-box",
};

const fieldLabelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 11,
  fontWeight: 600,
  color: "var(--text-muted)",
  marginBottom: 4,
};

function WmsIndexQuickCreateModalBody({
  initialQuery,
  defaultSupplier,
  onClose,
  onCreated,
}: Omit<WmsIndexQuickCreateModalProps, "open">) {
  const categories = useQuery(api.wms.listCategories, {});
  const objects = useQuery(api.wms.listObjects, {});
  const upsertIndex = useMutation(api.wms.upsertIndex);

  const trimmedInit = initialQuery.trim();
  const initLooksLikeSku = Boolean(trimmedInit && !/\s/.test(trimmedInit) && trimmedInit.length <= 24);

  const [categoryId, setCategoryId] = useState("");
  const [wmsObjectId, setWmsObjectId] = useState("");
  const [sku, setSku] = useState(() => (initLooksLikeSku ? trimmedInit.toUpperCase() : ""));
  const [name, setName] = useState(() => (initLooksLikeSku ? "" : trimmedInit));
  const [priceUnit, setPriceUnit] = useState("");
  const [supplier, setSupplier] = useState(() => defaultSupplier ?? "");
  const [description, setDescription] = useState("");
  const [customAttributes, setCustomAttributes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const effectiveCategoryId = useMemo(() => {
    if (!categories) return "";
    if (categoryId && categories.some((c) => c._id === categoryId)) return categoryId;
    return categories[0]?._id ?? "";
  }, [categories, categoryId]);

  const availableObjects = useMemo(
    () => (objects ?? []).filter((o) => !effectiveCategoryId || o.categoryId === effectiveCategoryId),
    [objects, effectiveCategoryId]
  );

  const effectiveWmsObjectId = useMemo(() => {
    if (wmsObjectId && availableObjects.some((o) => o._id === wmsObjectId)) return wmsObjectId;
    return availableObjects[0]?._id ?? "";
  }, [availableObjects, wmsObjectId]);

  const selectedObj = useMemo(
    () => (objects ?? []).find((o) => o._id === effectiveWmsObjectId),
    [objects, effectiveWmsObjectId]
  );

  const customFields: CustomFieldDef[] = (selectedObj?.customFields ?? []) as CustomFieldDef[];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveWmsObjectId) {
      toast.error("Wybierz system / podgrupę (np. Procural)");
      return;
    }
    const cleanSku = sku.trim().toUpperCase();
    const cleanName = name.trim();
    if (!cleanSku) {
      toast.error("Podaj kod indeksu (SKU)");
      return;
    }
    if (!cleanName) {
      toast.error("Podaj nazwę indeksu");
      return;
    }

    const rawPrice = priceUnit.trim().replace(",", ".");
    const parsedPrice = rawPrice === "" ? 0 : Number(rawPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      toast.error("Podaj poprawną cenę jednostkową netto (≥ 0)");
      return;
    }

    for (const cf of customFields) {
      if (cf.required && !customAttributes[cf.key]?.trim()) {
        toast.error(`Parametr „${cf.label}” jest wymagany dla wybranego systemu`);
        return;
      }
    }

    setSaving(true);
    try {
      const materialId = await upsertIndex({
        wmsObjectId: effectiveWmsObjectId as Id<"wms_objects">,
        wmsCategoryId: (effectiveCategoryId as Id<"wms_categories">) || selectedObj?.categoryId,
        sku: cleanSku,
        name: cleanName,
        priceUnit: parsedPrice,
        supplier: supplier.trim() || undefined,
        description: description.trim() || undefined,
        customAttributes:
          Object.keys(customAttributes).length > 0 ? customAttributes : undefined,
      });

      toast.success(`Utworzono indeks WMS: ${cleanSku} (${cleanName})`);
      onCreated({
        materialId,
        sku: cleanSku,
        name: cleanName,
        unit: selectedObj?.defaultUnit || "szt.",
        priceUnit: parsedPrice,
      });
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd tworzenia indeksu WMS");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9998,
        background: "rgba(0, 0, 0, 0.72)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 640,
          maxHeight: "90vh",
          background: "var(--bg-surface)",
          border: "1px solid var(--border-subtle)",
          borderRadius: 10,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.8)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 18px",
            borderBottom: "1px solid var(--border-subtle)",
            background: "var(--bg-base)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 30,
                height: 30,
                borderRadius: 7,
                background: "rgba(56, 189, 248, 0.14)",
                border: "1px solid rgba(56, 189, 248, 0.3)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <PackagePlus size={15} style={{ color: "var(--tone-info)" }} />
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)" }}>
                Nowy indeks magazynowy (WMS)
              </div>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                Zapisze się w kartotece /admin/wms/indeksy i od razu doda do pozycji
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "transparent",
              border: "none",
              color: "var(--text-muted)",
              cursor: "pointer",
              padding: 4,
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Form */}
        <form
          id="wms-quick-create-form"
          onSubmit={(e) => void handleSubmit(e)}
          style={{ overflowY: "auto", padding: 18, display: "flex", flexDirection: "column", gap: 13 }}
        >
          {objects !== undefined && objects.length === 0 ? (
            <div
              style={{
                padding: 14,
                borderRadius: 7,
                background: "rgba(245, 158, 11, 0.1)",
                border: "1px solid rgba(245, 158, 11, 0.3)",
                color: "var(--tone-warning)",
                fontSize: 12.5,
                lineHeight: 1.5,
              }}
            >
              Brak zdefiniowanych systemów / podgrup w WMS. Dodaj najpierw grupę i system w{" "}
              <Link
                href="/admin/wms/ustawienia"
                target="_blank"
                style={{ color: "var(--tone-info)", textDecoration: "underline" }}
              >
                Ustawieniach WMS ↗
              </Link>
              .
            </div>
          ) : (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label style={fieldLabelStyle}>1. Grupa towarowa *</label>
                  <select
                    style={fieldInputStyle}
                    value={effectiveCategoryId}
                    onChange={(e) => {
                      const newCatId = e.target.value;
                      const nextObjs = (objects ?? []).filter(
                        (o) => !newCatId || o.categoryId === newCatId
                      );
                      setCategoryId(newCatId);
                      setWmsObjectId(nextObjs[0]?._id ?? "");
                    }}
                  >
                    <option value="">Wybierz grupę towarową…</option>
                    {(categories ?? []).map((cat) => (
                      <option key={cat._id} value={cat._id}>
                        {cat.name} ({cat.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={fieldLabelStyle}>2. System / Podgrupa *</label>
                  <select
                    style={fieldInputStyle}
                    value={effectiveWmsObjectId}
                    onChange={(e) => {
                      const objId = e.target.value;
                      const obj = (objects ?? []).find((o) => o._id === objId);
                      setWmsObjectId(objId);
                      if (obj) setCategoryId(obj.categoryId);
                    }}
                  >
                    <option value="">Wybierz system / podgrupę…</option>
                    {availableObjects.map((obj) => (
                      <option key={obj._id} value={obj._id}>
                        {obj.name} {obj.code ? `(${obj.code})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1.6fr", gap: 10 }}>
                <div>
                  <label style={fieldLabelStyle}>3. Kod indeksu (SKU) *</label>
                  <input
                    style={{ ...fieldInputStyle, fontFamily: "var(--mono)", fontWeight: 700 }}
                    value={sku}
                    onChange={(e) => setSku(e.target.value.toUpperCase())}
                    placeholder="np. PE50, PE68"
                    required
                    autoFocus={!sku}
                  />
                </div>

                <div>
                  <label style={fieldLabelStyle}>4. Nazwa indeksu *</label>
                  <input
                    style={fieldInputStyle}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="np. Profil ościeżnicy PE50"
                    required
                    autoFocus={Boolean(sku && !name)}
                  />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <label style={fieldLabelStyle}>
                    Cena katalogowa netto (PLN / {selectedObj?.defaultUnit || "szt."})
                  </label>
                  <input
                    style={fieldInputStyle}
                    type="number"
                    min="0"
                    step="0.01"
                    value={priceUnit}
                    onChange={(e) => setPriceUnit(e.target.value)}
                    placeholder="0.00"
                  />
                </div>

                <div>
                  <label style={fieldLabelStyle}>Dostawca / Producent (opcjonalnie)</label>
                  <input
                    style={fieldInputStyle}
                    value={supplier}
                    onChange={(e) => setSupplier(e.target.value)}
                    placeholder="np. Procural, Aluprof…"
                  />
                </div>
              </div>

              {selectedObj && customFields.length > 0 && (
                <div
                  style={{
                    background: "rgba(56, 189, 248, 0.05)",
                    border: "1px solid rgba(56, 189, 248, 0.25)",
                    borderRadius: 6,
                    padding: 12,
                  }}
                >
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-primary)", marginBottom: 8 }}>
                    Parametry techniczne: <span style={{ color: "var(--tone-info)" }}>{selectedObj.name}</span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 10 }}>
                    {customFields.map((cf) => (
                      <div key={cf.key}>
                        <label style={fieldLabelStyle}>
                          {cf.label} {cf.required ? "*" : ""}
                        </label>
                        {cf.type === "select" ? (
                          <select
                            style={fieldInputStyle}
                            value={customAttributes[cf.key] ?? ""}
                            onChange={(e) =>
                              setCustomAttributes((prev) => ({ ...prev, [cf.key]: e.target.value }))
                            }
                          >
                            <option value="">Wybierz…</option>
                            {(cf.options ?? []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            style={fieldInputStyle}
                            type={cf.type === "number" ? "number" : "text"}
                            value={customAttributes[cf.key] ?? ""}
                            onChange={(e) =>
                              setCustomAttributes((prev) => ({ ...prev, [cf.key]: e.target.value }))
                            }
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label style={fieldLabelStyle}>Opis / Notatka (opcjonalnie)</label>
                <input
                  style={fieldInputStyle}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Dodatkowe informacje o indeksie…"
                />
              </div>
            </>
          )}
        </form>

        {/* Footer */}
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: 8,
            padding: "12px 18px",
            borderTop: "1px solid var(--border-subtle)",
            background: "var(--bg-base)",
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "transparent",
              border: "1px solid var(--border-subtle)",
              borderRadius: 6,
              color: "var(--text-muted)",
              fontSize: 12,
              fontWeight: 600,
              padding: "7px 14px",
              cursor: "pointer",
            }}
          >
            Anuluj
          </button>
          <button
            type="submit"
            form="wms-quick-create-form"
            disabled={saving || (objects !== undefined && objects.length === 0)}
            style={{
              background: "var(--text-primary)",
              border: "none",
              borderRadius: 6,
              color: "var(--bg-base)",
              fontSize: 12,
              fontWeight: 700,
              padding: "7px 16px",
              cursor: saving ? "not-allowed" : "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              opacity: saving ? 0.7 : 1,
            }}
          >
            {saving && <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} />}
            Utwórz indeks i wybierz
          </button>
        </div>
      </div>
    </div>
  );
}

export function WmsIndexQuickCreateModal({
  open,
  initialQuery,
  defaultSupplier = "",
  onClose,
  onCreated,
}: WmsIndexQuickCreateModalProps) {
  if (!open) return null;
  return (
    <WmsIndexQuickCreateModalBody
      key={`${initialQuery}:${defaultSupplier}`}
      initialQuery={initialQuery}
      defaultSupplier={defaultSupplier}
      onClose={onClose}
      onCreated={onCreated}
    />
  );
}
