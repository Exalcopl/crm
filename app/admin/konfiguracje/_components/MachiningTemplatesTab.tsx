"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  PaintEditor,
  type PaintEditorCadData,
} from "@/app/admin/produkty/_components/PaintEditor";
import { CadMiniPreview } from "@/app/admin/produkty/_components/CadMiniPreview";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { Edit3, Image as ImageIcon, Plus, Search, Trash2, Wrench, X } from "lucide-react";
import { toast } from "sonner";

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

function summarizeCadDimensions(cadDataJson?: string): string | null {
  const cad = parseCadData(cadDataJson);
  if (!cad || cad.nodes.length < 2) return null;
  const labels = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M"];
  const parts: string[] = [];
  for (let i = 0; i < cad.nodes.length - 1; i++) {
    const p1 = cad.nodes[i]!;
    const p2 = cad.nodes[i + 1]!;
    const custom = cad.segmentCustoms?.[i];
    const lenMm =
      custom?.lengthMm !== undefined
        ? custom.lengthMm
        : Math.round(Math.hypot(p2.x - p1.x, p2.y - p1.y) * (cad.scaleFactor || 1));
    const lbl = custom?.label || labels[i] || `L${i + 1}`;
    parts.push(`${lbl}: ${lenMm} mm`);
  }
  return parts.join(" · ");
}

export function MachiningTemplatesTab({
  createTrigger,
  onCreateTriggerConsumed,
}: {
  createTrigger?: boolean;
  onCreateTriggerConsumed?: () => void;
}) {
  const templates = useQuery(api.machiningTemplates.list);
  const generateUploadUrl = useMutation(api.machiningTemplates.generateUploadUrl);
  const createTemplate = useMutation(api.machiningTemplates.create);
  const updateTemplate = useMutation(api.machiningTemplates.update);
  const removeTemplate = useMutation(api.machiningTemplates.remove);

  const [search, setSearch] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<Id<"machiningTemplates"> | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftNotes, setDraftNotes] = useState("");
  const [draftInitialCad, setDraftInitialCad] = useState<PaintEditorCadData | null>(null);
  const [editorResetKey, setEditorResetKey] = useState(0);
  const [saving, setSaving] = useState(false);

  const [pendingDelete, setPendingDelete] = useState<{
    id: Id<"machiningTemplates">;
    name: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const isModalOpen = editorOpen || Boolean(createTrigger);

  function closeEditor() {
    setEditorOpen(false);
    setEditingId(null);
    setDraftName("");
    setDraftNotes("");
    setDraftInitialCad(null);
    if (createTrigger) {
      onCreateTriggerConsumed?.();
    }
  }

  const filtered = useMemo(() => {
    const list = templates ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.notes ?? "").toLowerCase().includes(q)
    );
  }, [templates, search]);

  function openNewEditor() {
    setEditingId(null);
    setDraftName("");
    setDraftNotes("");
    setDraftInitialCad(null);
    setEditorResetKey((k) => k + 1);
    setEditorOpen(true);
  }

  function openEditEditor(tpl: NonNullable<typeof templates>[number]) {
    setEditingId(tpl._id);
    setDraftName(tpl.name);
    setDraftNotes(tpl.notes ?? "");
    setDraftInitialCad(parseCadData(tpl.cadDataJson));
    setEditorResetKey((k) => k + 1);
    setEditorOpen(true);
  }

  async function uploadDrawingFile(file: File): Promise<Id<"_storage">> {
    const uploadUrl = await generateUploadUrl({});
    const res = await fetch(uploadUrl, {
      method: "POST",
      headers: { "Content-Type": file.type || "image/png" },
      body: file,
    });
    if (!res.ok) throw new Error("Nie udało się przesłać rysunku CAD.");
    const json = (await res.json()) as { storageId?: string };
    if (!json.storageId) throw new Error("Brak storageId w odpowiedzi serwera.");
    return json.storageId as Id<"_storage">;
  }

  async function handleCadSave(file: File, cadData?: PaintEditorCadData) {
    const name = draftName.trim();
    if (!name) {
      toast.error("Podaj nazwę szablonu przed zapisaniem rysunku.");
      return;
    }

    setSaving(true);
    try {
      const storageId = await uploadDrawingFile(file);
      const cadJson = cadData ? JSON.stringify(cadData) : undefined;
      if (editingId) {
        await updateTemplate({
          id: editingId,
          name,
          notes: draftNotes.trim() || null,
          drawingStorageId: storageId,
          cadDataJson: cadJson ?? null,
        });
        toast.success(`Zaktualizowano szablon „${name}”`);
      } else {
        await createTemplate({
          name,
          notes: draftNotes.trim() || undefined,
          drawingStorageId: storageId,
          cadDataJson: cadJson,
        });
        toast.success(`Dodano szablon „${name}”`);
      }
      closeEditor();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu szablonu");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await removeTemplate({ id: pendingDelete.id });
      toast.success(`Usunięto szablon „${pendingDelete.name}”`);
      setPendingDelete(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd usuwania szablonu");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Pasek wyszukiwania */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          background: "var(--bg-surface)",
          padding: "8px 12px",
          borderRadius: 8,
          border: "1px solid var(--border-subtle)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flex: "1 1 260px",
            maxWidth: 380,
            background: "var(--bg-base)",
            border: "1px solid var(--border-subtle)",
            borderRadius: 6,
            padding: "5px 10px",
          }}
        >
          <Search size={14} style={{ color: "var(--text-muted)" }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Szukaj szablonu obróbki..."
            style={{
              width: "100%",
              background: "transparent",
              border: "none",
              outline: "none",
              color: "var(--text-primary)",
              fontSize: 12.5,
            }}
          />
        </div>

        <button
          type="button"
          onClick={openNewEditor}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "6px 12px",
            borderRadius: 6,
            border: "none",
            background: "#d41d3c",
            color: "#ffffff",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <Plus size={14} /> Nowy szablon obróbki
        </button>
      </div>

      {/* Lista szablonów */}
      {templates === undefined ? (
        <div style={{ padding: 32, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
          Ładowanie szablonów obróbek…
        </div>
      ) : filtered.length === 0 ? (
        <div
          style={{
            padding: "40px 20px",
            textAlign: "center",
            background: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
            borderRadius: 10,
            color: "var(--text-muted)",
            fontSize: 13,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 10,
          }}
        >
          <Wrench size={24} style={{ opacity: 0.45 }} />
          <div>
            {templates.length === 0
              ? "Brak zapisanych szablonów obróbek. Utwórz pierwszy szablon, aby używać go w zamówieniach."
              : "Brak szablonów pasujących do wyszukiwania."}
          </div>
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
            gap: 12,
          }}
        >
          {filtered.map((tpl) => {
            const dims = summarizeCadDimensions(tpl.cadDataJson);
            return (
              <div
                key={tpl._id}
                style={{
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 10,
                  padding: 12,
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                  <div
                    style={{
                      width: 84,
                      height: 60,
                      borderRadius: 6,
                      border: "1px solid var(--border-subtle)",
                      background: "#ffffff",
                      flexShrink: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      overflow: "hidden",
                    }}
                  >
                    {tpl.drawingUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={tpl.drawingUrl}
                        alt={tpl.name}
                        style={{ width: "100%", height: "100%", objectFit: "contain" }}
                      />
                    ) : tpl.cadDataJson ? (
                      <CadMiniPreview cadDataJson={tpl.cadDataJson} />
                    ) : (
                      <ImageIcon size={18} color="#94a3b8" />
                    )}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13.5,
                        fontWeight: 700,
                        color: "var(--text-primary)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {tpl.name}
                    </div>
                    {dims && (
                      <div
                        style={{
                          fontSize: 11.5,
                          fontFamily: "var(--mono)",
                          color: "var(--tone-info, #3b82f6)",
                          marginTop: 3,
                        }}
                      >
                        {dims}
                      </div>
                    )}
                    {tpl.notes && (
                      <div
                        style={{
                          fontSize: 11.5,
                          color: "var(--text-muted)",
                          marginTop: 3,
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {tpl.notes}
                      </div>
                    )}
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "flex-end",
                    gap: 6,
                    borderTop: "1px solid var(--border-subtle)",
                    paddingTop: 8,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => openEditEditor(tpl)}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "4px 10px",
                      borderRadius: 6,
                      border: "1px solid var(--border-subtle)",
                      background: "var(--bg-base)",
                      color: "var(--text-primary)",
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    <Edit3 size={12} /> Edytuj
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDelete({ id: tpl._id, name: tpl.name })}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      padding: "4px 10px",
                      borderRadius: 6,
                      border: "1px solid rgba(239, 68, 68, 0.25)",
                      background: "rgba(239, 68, 68, 0.08)",
                      color: "#ef4444",
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    <Trash2 size={12} /> Usuń
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal edytora CAD szablonu */}
      {isModalOpen && (
        <div
          onClick={() => {
            if (!saving) closeEditor();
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
            padding: 18,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 1160,
              height: "88vh",
              background: "var(--bg-surface)",
              border: "1px solid var(--border-default)",
              borderRadius: 12,
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
              boxShadow: "0 24px 60px rgba(0, 0, 0, 0.6)",
            }}
          >
            <div
              style={{
                padding: "12px 18px",
                borderBottom: "1px solid var(--border-subtle)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, flexWrap: "wrap" }}>
                <span style={{ fontSize: 14.5, fontWeight: 700, color: "var(--text-primary)" }}>
                  {editingId ? "Edytuj szablon obróbki" : "Nowy szablon obróbki"}
                </span>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="Nazwa szablonu (np. Obróbka attyki) *"
                  style={{
                    flex: "1 1 240px",
                    maxWidth: 320,
                    background: "var(--bg-base)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 6,
                    padding: "6px 10px",
                    color: "var(--text-primary)",
                    fontSize: 12.5,
                    fontWeight: 600,
                    outline: "none",
                  }}
                />
                <input
                  type="text"
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  placeholder="Uwagi / opis domyślny (opcjonalnie)"
                  style={{
                    flex: "1.4 1 260px",
                    background: "var(--bg-base)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 6,
                    padding: "6px 10px",
                    color: "var(--text-primary)",
                    fontSize: 12.5,
                    outline: "none",
                  }}
                />
              </div>

              <button
                type="button"
                disabled={saving}
                onClick={closeEditor}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 6,
                  border: "none",
                  background: "transparent",
                  color: "var(--text-muted)",
                  cursor: saving ? "not-allowed" : "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ flex: 1, minHeight: 0, padding: 12, display: "flex", flexDirection: "column" }}>
              <PaintEditor
                onApply={handleCadSave}
                initialData={draftInitialCad}
                resetKey={editorResetKey}
                exportFormat="png"
                applyLabel={saving ? "Zapisywanie…" : "Zapisz szablon"}
              />
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={pendingDelete !== null}
        title="Usuń szablon obróbki"
        description={
          <>
            Czy na pewno chcesz usunąć szablon{" "}
            <strong>„{pendingDelete?.name}”</strong>?
          </>
        }
        confirmLabel={deleting ? "Usuwanie…" : "Tak, usuń"}
        variant="danger"
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (!deleting) setPendingDelete(null);
        }}
      />
    </div>
  );
}
