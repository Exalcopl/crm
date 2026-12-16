"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Btn,
  Card,
  ConfirmModal,
  Empty,
  errMsg,
  Field,
  Grid,
  inputStyle,
  Page,
  Table,
  Td,
  Tr,
  C,
} from "../_components/ui";

type FieldCfg = {
  enabled: boolean;
  required: boolean;
  label?: string;
};

type CustomField = {
  key: string;
  label: string;
  type: "text" | "number" | "select";
  options?: string[];
  required: boolean;
};

type CategoryFormState = {
  id?: Id<"wms_categories">;
  name: string;
  code: string;
  description: string;
  isActive: boolean;
};

const DEFAULT_CAT_FORM: CategoryFormState = {
  name: "",
  code: "",
  description: "",
  isActive: true,
};

type ObjectFormState = {
  id?: Id<"wms_objects">;
  categoryId: string;
  name: string;
  code: string;
  defaultUnit?: string;
  description: string;
  fieldsConfig: {
    lengthMm: FieldCfg;
    widthMm: FieldCfg;
    heightMm: FieldCfg;
    thicknessMm: FieldCfg;
    weightKg: FieldCfg;
  };
  customFields: CustomField[];
  isActive: boolean;
};

function createDefaultObjForm(categoryId = ""): ObjectFormState {
  return {
    categoryId,
    name: "",
    code: "",
    defaultUnit: "szt.",
    description: "",
    fieldsConfig: {
      lengthMm: { enabled: false, required: false, label: "Długość (mm)" },
      widthMm: { enabled: false, required: false, label: "Szerokość (mm)" },
      heightMm: { enabled: false, required: false, label: "Wysokość (mm)" },
      thicknessMm: { enabled: false, required: false, label: "Grubość (mm)" },
      weightKg: { enabled: false, required: false, label: "Masa (kg)" },
    },
    customFields: [],
    isActive: true,
  };
}

function WmsSettingsContent() {
  const searchParams = useSearchParams();
  const urlCatId = searchParams.get("cat") ?? "";
  const urlTab = searchParams.get("tab") ?? "";

  const categories = useQuery(api.wms.listCategories, {});
  const objects = useQuery(api.wms.listObjects, {});

  const upsertCat = useMutation(api.wms.upsertCategory);
  const deleteCat = useMutation(api.wms.deleteCategory);
  const upsertObj = useMutation(api.wms.upsertObject);
  const deleteObj = useMutation(api.wms.deleteObject);

  // Stan formularza grupy towarowej
  const [editingCat, setEditingCat] = useState(false);
  const [catForm, setCatForm] = useState<CategoryFormState>(DEFAULT_CAT_FORM);
  const [catBusy, setCatBusy] = useState(false);

  // Stan formularza systemu / podgrupy
  const [editingObj, setEditingObj] = useState(() => Boolean(urlCatId || urlTab === "objects"));
  const [objForm, setObjForm] = useState<ObjectFormState>(() => createDefaultObjForm(urlCatId));
  const [objBusy, setObjBusy] = useState(false);

  // Opcjonalny filtr grupy towarowej
  const [filterCatId, setFilterCatId] = useState<string>(() => urlCatId);

  // Natywny modal potwierdzenia usunięcia
  const [deleteModal, setDeleteModal] = useState<{
    type: "category" | "object";
    id: string;
    name: string;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const effectiveFilterCatId =
    filterCatId && (categories ?? []).some((c) => c._id === filterCatId) ? filterCatId : "";
  const effectiveObjCategoryId =
    objForm.categoryId && (categories ?? []).some((c) => c._id === objForm.categoryId)
      ? objForm.categoryId
      : effectiveFilterCatId || categories?.[0]?._id || "";

  const objectsByCategory = useMemo(() => {
    const map = new Map<string, NonNullable<typeof objects>>();
    for (const obj of objects ?? []) {
      const list = map.get(obj.categoryId) ?? [];
      list.push(obj);
      map.set(obj.categoryId, list);
    }
    return map;
  }, [objects]);

  const visibleCategories = useMemo(() => {
    const list = categories ?? [];
    if (!effectiveFilterCatId) return list;
    return list.filter((c) => c._id === effectiveFilterCatId);
  }, [categories, effectiveFilterCatId]);

  const orphanObjects = useMemo(() => {
    if (!categories || !objects) return [];
    const catIds = new Set<string>(categories.map((c) => c._id));
    return objects.filter((o) => !catIds.has(o.categoryId));
  }, [categories, objects]);

  // ─── Handlery dla Grup towarowych ───────────────────────────────
  function startNewCategory() {
    setCatForm(DEFAULT_CAT_FORM);
    setEditingCat(true);
  }

  function startEditCategory(cat: NonNullable<typeof categories>[number]) {
    setCatForm({
      id: cat._id,
      name: cat.name,
      code: cat.code,
      description: cat.description ?? "",
      isActive: cat.isActive,
    });
    setEditingCat(true);
  }

  async function handleSaveCategory() {
    if (!catForm.name.trim()) {
      toast.error("Wpisz nazwę grupy towarowej");
      return;
    }
    if (!catForm.code.trim()) {
      toast.error("Wpisz kod grupy towarowej");
      return;
    }

    setCatBusy(true);
    try {
      await upsertCat({
        id: catForm.id,
        name: catForm.name.trim(),
        code: catForm.code.trim().toUpperCase(),
        description: catForm.description.trim() || undefined,
        isActive: catForm.isActive,
      });
      toast.success(
        catForm.id ? "Zaktualizowano grupę towarową" : "Utworzono nową grupę towarową"
      );
      setEditingCat(false);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setCatBusy(false);
    }
  }

  // ─── Handlery dla Systemów / Podgrup ────────────────────────────
  function startNewObject(presetCatId?: string) {
    const firstCatId =
      presetCatId ||
      effectiveFilterCatId ||
      (categories && categories.length > 0 ? categories[0]._id : "");
    setObjForm(createDefaultObjForm(firstCatId));
    setEditingObj(true);
  }

  function startEditObject(obj: NonNullable<typeof objects>[number]) {
    setObjForm({
      id: obj._id,
      categoryId: obj.categoryId,
      name: obj.name,
      code: obj.code ?? "",
      defaultUnit: obj.defaultUnit ?? "szt.",
      description: obj.description ?? "",
      fieldsConfig: {
        lengthMm: {
          ...(obj.fieldsConfig.lengthMm ?? {
            enabled: false,
            required: false,
            label: "Długość (mm)",
          }),
        },
        widthMm: {
          ...(obj.fieldsConfig.widthMm ?? {
            enabled: false,
            required: false,
            label: "Szerokość (mm)",
          }),
        },
        heightMm: {
          ...(obj.fieldsConfig.heightMm ?? {
            enabled: false,
            required: false,
            label: "Wysokość (mm)",
          }),
        },
        thicknessMm: {
          ...(obj.fieldsConfig.thicknessMm ?? {
            enabled: false,
            required: false,
            label: "Grubość (mm)",
          }),
        },
        weightKg: {
          ...(obj.fieldsConfig.weightKg ?? {
            enabled: false,
            required: false,
            label: "Masa (kg)",
          }),
        },
      },
      customFields: obj.customFields ? [...obj.customFields] : [],
      isActive: obj.isActive,
    });
    setEditingObj(true);
  }

  async function handleSaveObject() {
    if (!effectiveObjCategoryId) {
      toast.error("Wybierz grupę towarową nadrzędną");
      return;
    }
    if (!objForm.name.trim()) {
      toast.error("Wpisz nazwę systemu / podgrupy (np. Procural)");
      return;
    }

    setObjBusy(true);
    try {
      await upsertObj({
        id: objForm.id,
        categoryId: effectiveObjCategoryId as Id<"wms_categories">,
        name: objForm.name.trim(),
        code: objForm.code.trim().toUpperCase() || undefined,
        description: objForm.description.trim() || undefined,
        fieldsConfig: objForm.fieldsConfig,
        customFields: objForm.customFields,
        isActive: objForm.isActive,
      });
      toast.success(
        objForm.id ? "Zaktualizowano system / podgrupę" : "Utworzono system / podgrupę"
      );
      setEditingObj(false);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setObjBusy(false);
    }
  }

  function addCustomField() {
    const key = `field_${Date.now()}`;
    setObjForm((prev) => ({
      ...prev,
      customFields: [
        ...prev.customFields,
        {
          key,
          label: "",
          type: "number",
          required: false,
          options: undefined,
        },
      ],
    }));
  }

  function removeCustomField(idx: number) {
    setObjForm((prev) => {
      const next = [...prev.customFields];
      next.splice(idx, 1);
      return { ...prev, customFields: next };
    });
  }

  async function handleConfirmDelete() {
    if (!deleteModal) return;
    setDeleteBusy(true);
    try {
      if (deleteModal.type === "category") {
        const res = await deleteCat({ id: deleteModal.id as Id<"wms_categories"> });
        if (res.deactivated) {
          toast.warning(
            `Grupa towarowa "${deleteModal.name}" posiada zarejestrowane partie w magazynie, dlatego została oznaczona jako nieaktywna.`,
            { duration: 7000 }
          );
        } else {
          toast.success(`Grupa towarowa "${deleteModal.name}" została trwale usunięta.`);
        }
      } else {
        const res = await deleteObj({ id: deleteModal.id as Id<"wms_objects"> });
        if (res.deactivated) {
          toast.warning(
            `System "${deleteModal.name}" posiada zarejestrowane partie w magazynie, dlatego został oznaczony jako nieaktywny.`,
            { duration: 7000 }
          );
        } else {
          toast.success(`System "${deleteModal.name}" został trwale usunięty.`);
        }
      }
      setDeleteModal(null);
    } catch (e) {
      toast.error(errMsg(e), { duration: 6000 });
    } finally {
      setDeleteBusy(false);
    }
  }

  function renderObjectRows(list: NonNullable<typeof objects>) {
    return (
      <Table headers={["System / podgrupa", "Kod", "Własne parametry i cechy", "Akcje"]}>
        {list.map((obj) => (
          <Tr key={obj._id}>
            <Td>
              <span style={{ fontWeight: 600, color: C.text }}>{obj.name}</span>
              {obj.description && (
                <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
                  {obj.description}
                </div>
              )}
            </Td>
            <Td mono muted>
              {obj.code || "—"}
            </Td>
            <Td>
              {(obj.customFields ?? []).length > 0 ? (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                  {(obj.customFields ?? []).map((cf) => (
                    <span
                      key={cf.key}
                      style={{
                        fontSize: 11,
                        background: cf.required
                          ? "rgba(239, 68, 68, 0.15)"
                          : "rgba(255,255,255,0.06)",
                        color: cf.required ? "var(--tone-danger)" : C.text,
                        border: `1px solid ${cf.required ? "rgba(239, 68, 68, 0.3)" : C.border}`,
                        padding: "1px 6px",
                        borderRadius: 3,
                      }}
                    >
                      {cf.label}
                      {cf.required ? " *" : ""}
                    </span>
                  ))}
                </div>
              ) : (
                <span style={{ color: C.muted, fontSize: 11, fontStyle: "italic" }}>
                  Brak parametrów
                </span>
              )}
            </Td>
            <Td>
              <div style={{ display: "flex", gap: 6 }}>
                <Btn small onClick={() => startEditObject(obj)}>
                  Edytuj
                </Btn>
                <Btn
                  small
                  danger
                  onClick={() =>
                    setDeleteModal({ type: "object", id: obj._id, name: obj.name })
                  }
                >
                  Usuń
                </Btn>
              </div>
            </Td>
          </Tr>
        ))}
      </Table>
    );
  }

  return (
    <Page
      title="Ustawienia WMS"
      subtitle="Zarządzanie grupami towarowymi oraz systemami i podgrupami (np. Procural, Aluprof)."
      actions={
        <div style={{ display: "flex", gap: 8 }}>
          <Btn onClick={() => startNewObject(effectiveFilterCatId)}>+ Nowy system / podgrupa</Btn>
          <Btn primary onClick={startNewCategory}>
            + Nowa grupa towarowa
          </Btn>
        </div>
      }
    >
      {/* Formularz grupy towarowej */}
      {editingCat && (
        <div style={{ marginBottom: 16 }}>
          <Card
            title={
              catForm.id
                ? `Edycja grupy towarowej: ${catForm.name}`
                : "Nowa grupa towarowa"
            }
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <Grid cols={3}>
                <Field label="Nazwa grupy towarowej *">
                  <input
                    style={inputStyle}
                    value={catForm.name}
                    onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                    placeholder="np. Profile aluminiowe, Okucia i zamki, Szyby zespolone"
                    autoFocus
                  />
                </Field>
                <Field label="Kod grupy (identyfikator) *">
                  <input
                    style={{ ...inputStyle, fontFamily: "monospace" }}
                    value={catForm.code}
                    onChange={(e) =>
                      setCatForm({ ...catForm, code: e.target.value.toUpperCase() })
                    }
                    placeholder="np. PROFILE, HARDWARE, GLASS"
                  />
                </Field>
                <Field label="Opis grupy towarowej (opcjonalnie)">
                  <input
                    style={inputStyle}
                    value={catForm.description}
                    onChange={(e) =>
                      setCatForm({ ...catForm, description: e.target.value })
                    }
                    placeholder="Krótki opis przeznaczenia grupy…"
                  />
                </Field>
              </Grid>

              <div style={{ display: "flex", gap: 8 }}>
                <Btn primary onClick={handleSaveCategory} disabled={catBusy}>
                  {catBusy
                    ? "Zapisywanie…"
                    : catForm.id
                      ? "Zapisz zmiany"
                      : "Utwórz grupę towarową"}
                </Btn>
                <Btn onClick={() => setEditingCat(false)}>Anuluj</Btn>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Formularz systemu / podgrupy */}
      {editingObj && (
        <div style={{ marginBottom: 16 }}>
          <Card
            title={
              objForm.id
                ? `Edycja systemu / podgrupy: ${objForm.name}`
                : "Nowy system / podgrupa"
            }
          >
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ fontSize: 12, color: C.muted }}>
                System lub podgrupa reprezentuje producenta lub serię w danej grupie towarowej
                (np. w grupie &quot;Profile aluminiowe&quot; systemem jest &quot;Procural&quot;
                lub &quot;Aluprof&quot;).
              </div>

              <Grid cols={3}>
                <Field label="Grupa towarowa (nadrzędna) *">
                  <select
                    style={inputStyle}
                    value={effectiveObjCategoryId}
                    onChange={(e) =>
                      setObjForm({ ...objForm, categoryId: e.target.value })
                    }
                  >
                    <option value="">Wybierz grupę towarową…</option>
                    {(categories ?? []).map((cat) => (
                      <option key={cat._id} value={cat._id}>
                        {cat.name} ({cat.code})
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Nazwa systemu / podgrupy *">
                  <input
                    style={inputStyle}
                    value={objForm.name}
                    onChange={(e) => setObjForm({ ...objForm, name: e.target.value })}
                    placeholder="np. Procural, Aluprof, Aliplast, Roto"
                    autoFocus
                  />
                </Field>

                <Field label="Kod systemu (opcjonalnie)">
                  <input
                    style={{ ...inputStyle, fontFamily: "monospace" }}
                    value={objForm.code}
                    onChange={(e) =>
                      setObjForm({ ...objForm, code: e.target.value.toUpperCase() })
                    }
                    placeholder="np. PROCURAL, ALUPROF"
                  />
                </Field>
              </Grid>

              <Field label="Opis systemu / podgrupy (opcjonalnie)">
                <input
                  style={inputStyle}
                  value={objForm.description}
                  onChange={(e) =>
                    setObjForm({ ...objForm, description: e.target.value })
                  }
                  placeholder="Krótki opis przeznaczenia lub serii…"
                />
              </Field>

              {/* Konfiguracja parametrów i cech systemu */}
              <div
                style={{
                  background: "var(--overlay-subtle)",
                  border: `1px solid ${C.borderFocus}`,
                  borderRadius: 8,
                  padding: 16,
                  display: "flex",
                  flexDirection: "column",
                  gap: 16,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    flexWrap: "wrap",
                    gap: 8,
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: 14,
                        fontWeight: 700,
                        color: C.text,
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <span>⚙️</span> Własne parametry i cechy indeksów tego systemu
                    </div>
                    <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>
                      Możesz zdefiniować dowolne parametry techniczne wymagane dla indeksów
                      tej podgrupy.
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    {objForm.customFields.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setObjForm({ ...objForm, customFields: [] })}
                        style={{
                          background: "transparent",
                          border: "none",
                          color: C.muted,
                          fontSize: 11,
                          cursor: "pointer",
                          textDecoration: "underline",
                        }}
                      >
                        Wyczyść listę własnych parametrów
                      </button>
                    )}
                    <Btn small primary onClick={() => addCustomField()}>
                      + Dodaj własny parametr
                    </Btn>
                  </div>
                </div>

                {objForm.customFields.length === 0 ? (
                  <div
                    style={{
                      padding: "16px",
                      background: "var(--overlay-subtle)",
                      border: `1px dashed ${C.border}`,
                      borderRadius: 6,
                      textAlign: "center",
                      color: C.muted,
                      fontSize: 12,
                    }}
                  >
                    Brak zdefiniowanych dodatkowych parametrów. Kliknij{" "}
                    <strong>„+ Dodaj własny parametr”</strong> powyżej, aby dodać parametr
                    dla indeksów tego systemu.
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {objForm.customFields.map((cf, idx) => (
                      <div
                        key={cf.key || idx}
                        style={{
                          display: "flex",
                          gap: 10,
                          alignItems: "center",
                          background: "var(--overlay-subtle)",
                          border: `1px solid ${C.border}`,
                          padding: 10,
                          borderRadius: 6,
                          flexWrap: "wrap",
                        }}
                      >
                        <div style={{ flex: 2, minWidth: 200 }}>
                          <div style={{ fontSize: 10, color: C.muted, marginBottom: 2 }}>
                            Nazwa parametru *
                          </div>
                          <input
                            style={inputStyle}
                            placeholder="np. Głębokość zabudowy (mm)"
                            value={cf.label}
                            onChange={(e) => {
                              const next = [...objForm.customFields];
                              next[idx].label = e.target.value;
                              setObjForm({ ...objForm, customFields: next });
                            }}
                          />
                        </div>

                        <div style={{ width: 150 }}>
                          <div style={{ fontSize: 10, color: C.muted, marginBottom: 2 }}>
                            Typ wartości
                          </div>
                          <select
                            style={inputStyle}
                            value={cf.type}
                            onChange={(e) => {
                              const next = [...objForm.customFields];
                              next[idx].type = e.target.value as
                                | "text"
                                | "number"
                                | "select";
                              setObjForm({ ...objForm, customFields: next });
                            }}
                          >
                            <option value="number">Liczba / Wymiar</option>
                            <option value="text">Tekst</option>
                            <option value="select">Lista wyboru</option>
                          </select>
                        </div>

                        {cf.type === "select" && (
                          <div style={{ flex: 2, minWidth: 200 }}>
                            <div style={{ fontSize: 10, color: C.muted, marginBottom: 2 }}>
                              Opcje wyboru (po przecinku)
                            </div>
                            <input
                              style={inputStyle}
                              placeholder="np. Wariant 1, Wariant 2"
                              value={(cf.options ?? []).join(", ")}
                              onChange={(e) => {
                                const next = [...objForm.customFields];
                                next[idx].options = e.target.value
                                  .split(",")
                                  .map((s) => s.trim())
                                  .filter(Boolean);
                                setObjForm({ ...objForm, customFields: next });
                              }}
                            />
                          </div>
                        )}

                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 12,
                            marginTop: 14,
                          }}
                        >
                          <label
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 4,
                              fontSize: 12,
                              color: C.muted,
                              cursor: "pointer",
                              whiteSpace: "nowrap",
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={cf.required}
                              onChange={(e) => {
                                const next = [...objForm.customFields];
                                next[idx].required = e.target.checked;
                                setObjForm({ ...objForm, customFields: next });
                              }}
                            />
                            <span style={{ color: cf.required ? C.red : C.muted }}>
                              Wymagane
                            </span>
                          </label>

                          <Btn small danger onClick={() => removeCustomField(idx)}>
                            Usuń
                          </Btn>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ display: "flex", gap: 8 }}>
                <Btn primary onClick={handleSaveObject} disabled={objBusy}>
                  {objBusy
                    ? "Zapisywanie…"
                    : objForm.id
                      ? "Zapisz zmiany"
                      : "Utwórz system / podgrupę"}
                </Btn>
                <Btn onClick={() => setEditingObj(false)}>Anuluj</Btn>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Pasek szybkiego filtrowania grup */}
      {categories && categories.length > 1 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexWrap: "wrap",
            marginBottom: 14,
          }}
        >
          <span style={{ fontSize: 11.5, color: C.muted, marginRight: 4 }}>
            Grupa towarowa:
          </span>
          <button
            type="button"
            onClick={() => setFilterCatId("")}
            style={{
              background: effectiveFilterCatId === "" ? "rgba(255,255,255,0.1)" : "transparent",
              color: effectiveFilterCatId === "" ? C.text : C.muted,
              border: `1px solid ${effectiveFilterCatId === "" ? C.borderFocus : C.border}`,
              borderRadius: 999,
              padding: "3px 10px",
              fontSize: 12,
              cursor: "pointer",
              fontWeight: effectiveFilterCatId === "" ? 600 : 400,
            }}
          >
            Wszystkie ({categories.length})
          </button>
          {categories.map((cat) => {
            const active = effectiveFilterCatId === cat._id;
            return (
              <button
                key={cat._id}
                type="button"
                onClick={() => setFilterCatId((prev) => (prev === cat._id ? "" : cat._id))}
                style={{
                  background: active ? "rgba(255,255,255,0.1)" : "transparent",
                  color: active ? C.text : C.muted,
                  border: `1px solid ${active ? C.borderFocus : C.border}`,
                  borderRadius: 999,
                  padding: "3px 10px",
                  fontSize: 12,
                  cursor: "pointer",
                  fontWeight: active ? 600 : 400,
                }}
              >
                {cat.name}{" "}
                <span style={{ opacity: 0.65 }}>
                  ({(objectsByCategory.get(cat._id) ?? []).length})
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Spłaszczony widok: Karty grup towarowych z systemami bezpośrednio w środku */}
      {!categories || !objects ? (
        <Card>
          <div style={{ padding: 12, color: C.muted, fontSize: 13 }}>
            Wczytywanie grup towarowych i systemów…
          </div>
        </Card>
      ) : visibleCategories.length === 0 ? (
        <Card>
          <Empty
            title="Brak zdefiniowanych grup towarowych"
            text="Kliknij '+ Nowa grupa towarowa', aby utworzyć pierwszą grupę (np. Profile aluminiowe)."
          />
        </Card>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {visibleCategories.map((c) => {
            const catObjects = objectsByCategory.get(c._id) ?? [];
            return (
              <Card
                key={c._id}
                pad={false}
                title={
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <span
                      style={{
                        fontFamily: "var(--mono)",
                        fontSize: 12,
                        fontWeight: 700,
                        padding: "2px 7px",
                        borderRadius: 4,
                        background: "var(--overlay-subtle)",
                        border: `1px solid ${C.border}`,
                        color: C.text,
                      }}
                    >
                      {c.code}
                    </span>
                    <span style={{ fontSize: 14, fontWeight: 700, color: C.text }}>
                      {c.name}
                    </span>
                    <span
                      style={{
                        background:
                          catObjects.length > 0
                            ? "rgba(59, 130, 246, 0.15)"
                            : "rgba(255,255,255,0.06)",
                        color: catObjects.length > 0 ? "var(--tone-info)" : C.muted,
                        padding: "2px 8px",
                        borderRadius: 4,
                        fontSize: 11,
                        fontWeight: 600,
                      }}
                    >
                      {catObjects.length === 1
                        ? "1 system / podgrupa"
                        : `${catObjects.length} systemów`}
                    </span>
                    <span
                      style={{
                        color: c.isActive ? C.green : C.muted,
                        fontSize: 11.5,
                        fontWeight: 500,
                      }}
                    >
                      {c.isActive ? "● Aktywna" : "○ Nieaktywna"}
                    </span>
                    {c.description && (
                      <span style={{ fontSize: 12, color: C.muted, fontWeight: 400 }}>
                        · {c.description}
                      </span>
                    )}
                  </div>
                }
                right={
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <Btn small onClick={() => startNewObject(c._id)}>
                      + Dodaj system
                    </Btn>
                    <Btn small onClick={() => startEditCategory(c)}>
                      Edytuj
                    </Btn>
                    {!c.isActive && (
                      <Btn
                        small
                        onClick={async () => {
                          try {
                            await upsertCat({
                              id: c._id,
                              name: c.name,
                              code: c.code,
                              description: c.description,
                              isActive: true,
                            });
                            toast.success(`Przywrócono aktywność grupy "${c.name}"`);
                          } catch (e) {
                            toast.error(errMsg(e));
                          }
                        }}
                      >
                        Aktywuj
                      </Btn>
                    )}
                    <Btn
                      small
                      danger
                      onClick={() =>
                        setDeleteModal({ type: "category", id: c._id, name: c.name })
                      }
                    >
                      Usuń
                    </Btn>
                  </div>
                }
              >
                {catObjects.length === 0 ? (
                  <div
                    style={{
                      padding: "14px 16px",
                      fontSize: 12.5,
                      color: C.muted,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <span>Brak systemów / podgrup w tej grupie towarowej.</span>
                    <Btn small onClick={() => startNewObject(c._id)}>
                      + Dodaj pierwszy system
                    </Btn>
                  </div>
                ) : (
                  renderObjectRows(catObjects)
                )}
              </Card>
            );
          })}

          {!effectiveFilterCatId && orphanObjects.length > 0 && (
            <Card title={`Nieprzypisane systemy / podgrupy (${orphanObjects.length})`} pad={false}>
              {renderObjectRows(orphanObjects)}
            </Card>
          )}
        </div>
      )}

      {/* Modal potwierdzenia usunięcia */}
      <ConfirmModal
        isOpen={!!deleteModal}
        title={
          deleteModal?.type === "category"
            ? "Usunięcie grupy towarowej"
            : "Usunięcie systemu / podgrupy"
        }
        message={
          deleteModal?.type === "category" ? (
            <>
              Czy na pewno chcesz trwale usunąć grupę towarową{" "}
              <strong style={{ color: C.text }}>&quot;{deleteModal.name}&quot;</strong>?
              <div style={{ marginTop: 6, fontSize: 12 }}>
                Jeśli w magazynie nie ma zarejestrowanych partii towarowych dla tej grupy,
                zostanie ona trwale usunięta wraz z pustymi podgrupami.
              </div>
            </>
          ) : (
            <>
              Czy na pewno chcesz usunąć system / podgrupę{" "}
              <strong style={{ color: C.text }}>&quot;{deleteModal?.name}&quot;</strong>?
              <div style={{ marginTop: 6, fontSize: 12 }}>
                Jeśli podgrupa nie posiada partii towarowych w magazynie, zostanie całkowicie
                usunięta.
              </div>
            </>
          )
        }
        confirmLabel="Tak, usuń"
        cancelLabel="Anuluj"
        danger={true}
        busy={deleteBusy}
        onConfirm={handleConfirmDelete}
        onCancel={() => !deleteBusy && setDeleteModal(null)}
      />
    </Page>
  );
}

export default function WmsUstawieniaPage() {
  return (
    <Suspense
      fallback={
        <div style={{ padding: 24, color: C.muted }}>Wczytywanie ustawień WMS…</div>
      }
    >
      <WmsSettingsContent />
    </Suspense>
  );
}
