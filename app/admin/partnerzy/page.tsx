"use client";

import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { I } from "../_lib/icons";
import { RibbonBtn, RibbonGroup } from "../_components/ribbon";
import { ConfirmModal } from "@/components/ui/confirm-modal";

// ─── Stałe ─────────────────────────────────────────────────────────────────────
const VAT_RATES = [0, 5, 8, 23];

function formatDate(ts: number) {
  return new Date(ts).toLocaleDateString("pl-PL", { day: "2-digit", month: "short", year: "numeric" });
}

// ─── Modal z nowym kluczem API ─────────────────────────────────────────────────
function ApiKeyModal({ apiKey, onClose }: { apiKey: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  function copyKey() {
    navigator.clipboard.writeText(apiKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,0.75)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ background: "var(--bg-surface)", border: "1px solid #f85149", borderRadius: 10, width: 520, padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: "var(--text-primary)" }}>🔑 Twój klucz API</div>

        <div style={{ background: "rgba(248, 81, 73, 0.08)", border: "1px solid #f85149", borderRadius: 6, padding: "10px 14px", fontSize: 12, color: "var(--tone-danger)" }}>
          ⚠️ <strong>Skopiuj klucz teraz.</strong> Ze względów bezpieczeństwa nie będzie on widoczny po zamknięciu tego okna.
        </div>

        <div style={{ background: "var(--bg-base)", borderRadius: 6, padding: "12px 14px", display: "flex", alignItems: "center", gap: 10 }}>
          <code style={{ flex: 1, fontSize: 13, color: "var(--tone-success)", wordBreak: "break-all" as const, fontFamily: "monospace" }}>
            {apiKey}
          </code>
          <button
            type="button"
            onClick={copyKey}
            style={{ background: copied ? "#3fb950" : "var(--bg-elevated)", border: "1px solid var(--border-subtle)", color: copied ? "var(--bg-base)" : "var(--text-primary)", borderRadius: 5, padding: "6px 12px", cursor: "pointer", fontSize: 12, fontWeight: 600, flexShrink: 0, transition: "all 0.2s" }}
          >
            {copied ? "✓ Skopiowano" : "Kopiuj"}
          </button>
        </div>

        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
          <strong style={{ color: "var(--text-primary)" }}>Użycie:</strong>
          <pre style={{ background: "var(--bg-base)", borderRadius: 6, padding: "10px 12px", marginTop: 8, fontSize: 11, color: "var(--text-primary)", overflow: "auto" }}>
{`curl -X POST https://[convex-url]/api/partner/orders \\
  -H "X-Api-Key: ${apiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"valueNetto": 12500.00}'`}
          </pre>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="button" className="fluent-btn fluent-btn-primary fluent-btn-sm" onClick={onClose}>
            Rozumiem, zamknij
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Formularz tworzenia / edycji Partnera ─────────────────────────────────────
function PartnerForm({
  initial,
  onSave,
  onCancel,
}: {
  initial?: {
    _id?: Id<"partners">;
    name: string;
    clientId: Id<"clients">;
    clientName: string;
    projectType: string[];
    margin: number;
    webhookUrl?: string;
    webhookSecret?: string;
  };
  onSave: (data: any) => Promise<void>;
  onCancel: () => void;
}) {
  const clients = useQuery(api.clients.list, {}) ?? [];
  const projectTypes = useQuery(api.projectTypes.listActive) ?? [];

  const [form, setForm] = useState({
    name: initial?.name ?? "",
    clientId: initial?.clientId ?? ("" as any),
    projectType: initial?.projectType[0] ?? "",
    margin: initial?.margin ?? 0,
    webhookUrl: initial?.webhookUrl ?? "",
    webhookSecret: initial?.webhookSecret ?? "",
  });
  const [busy, setBusy] = useState(false);

  const selectedClient = clients.find((c: any) => c._id === form.clientId);

  async function handleSave() {
    if (!form.name.trim()) { toast.error("Podaj nazwę Partnera"); return; }
    if (!form.clientId) { toast.error("Wybierz klienta CRM"); return; }
    if (!form.projectType) { toast.error("Wybierz typ projektu"); return; }

    setBusy(true);
    try {
      const projectType = [form.projectType];
      await onSave({
        name: form.name.trim(),
        clientId: form.clientId,
        clientName: selectedClient?.name ?? form.name,
        projectType,
        margin: form.margin,
        webhookUrl: form.webhookUrl.trim() || null,
        webhookSecret: form.webhookSecret.trim() || null,
      });
    } finally {
      setBusy(false);
    }
  }

  const inputStyle: React.CSSProperties = {
    background: "var(--bg-base)", border: "1px solid var(--border-subtle)", color: "var(--text-primary)",
    borderRadius: 6, padding: "7px 10px", fontSize: 13, width: "100%", fontFamily: "inherit",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <label style={{ fontSize: 12, color: "var(--text-muted)", display: "flex", flexDirection: "column", gap: 4 }}>
        Nazwa Partnera *
        <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} style={inputStyle} disabled={busy} placeholder="np. Firma ABC Sp. z o.o." />
      </label>

      <label style={{ fontSize: 12, color: "var(--text-muted)", display: "flex", flexDirection: "column", gap: 4 }}>
        Powiązany Klient CRM *
        <select value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value as any })} style={inputStyle} disabled={busy}>
          <option value="">— Wybierz klienta —</option>
          {clients.map((c: any) => (
            <option key={c._id} value={c._id}>{c.name}</option>
          ))}
        </select>
        {selectedClient && (
          <span style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 2 }}>
            {selectedClient.email && `✉ ${selectedClient.email}`}
            {selectedClient.phoneRaw && ` · 📞 ${selectedClient.phoneRaw}`}
          </span>
        )}
      </label>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 120px", gap: 12 }}>
        <label style={{ fontSize: 12, color: "var(--text-muted)", display: "flex", flexDirection: "column", gap: 4 }}>
          Typ projektu *
          <select
            value={form.projectType}
            onChange={(e) => setForm({ ...form, projectType: e.target.value })}
            style={inputStyle}
            disabled={busy}
          >
            <option value="">— Wybierz typ projektu —</option>
            {projectTypes.map((pt: any) => (
              <option key={pt._id} value={pt.name}>{pt.name}</option>
            ))}
          </select>
          {projectTypes.length === 0 && (
            <span style={{ fontSize: 11, color: "var(--tone-danger)", marginTop: 2 }}>
              Brak aktywnych typów projektów. Dodaj je w Konfigurator → Typy projektów.
            </span>
          )}
        </label>
        <label style={{ fontSize: 12, color: "var(--text-muted)", display: "flex", flexDirection: "column", gap: 4 }}>
          Marża (%) *
          <input
            type="number"
            min="0"
            step="0.1"
            value={form.margin}
            onChange={(e) => setForm({ ...form, margin: parseFloat(e.target.value) || 0 })}
            style={inputStyle}
            disabled={busy}
            placeholder="np. 10"
          />
        </label>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <label style={{ fontSize: 12, color: "var(--text-muted)", display: "flex", flexDirection: "column", gap: 4 }}>
          Adres URL Webhooka (opcjonalnie)
          <input
            type="text"
            value={form.webhookUrl}
            onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })}
            style={inputStyle}
            disabled={busy}
            placeholder="https://api.partner.com/webhook"
          />
        </label>
        <label style={{ fontSize: 12, color: "var(--text-muted)", display: "flex", flexDirection: "column", gap: 4 }}>
          Klucz HMAC Webhooka (opcjonalnie)
          <input
            type="text"
            value={form.webhookSecret}
            onChange={(e) => setForm({ ...form, webhookSecret: e.target.value })}
            style={inputStyle}
            disabled={busy}
            placeholder="Klucz podpisujący powiadomienia"
          />
        </label>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
        <button type="button" className="fluent-btn fluent-btn-ghost fluent-btn-sm" onClick={onCancel} disabled={busy}>Anuluj</button>
        <button type="button" className="fluent-btn fluent-btn-primary fluent-btn-sm" onClick={handleSave} disabled={busy}>
          {busy ? "Zapisywanie…" : (initial?._id ? "Zapisz zmiany" : "Utwórz Partnera")}
        </button>
      </div>
    </div>
  );
}

// ─── Główna strona ──────────────────────────────────────────────────────────────
export default function PartnerzyPage() {
  const router = useRouter();
  const partners = useQuery(api.partners.list) ?? [];

  const createPartner = useMutation(api.partners.create);
  const updatePartner = useMutation(api.partners.update);
  const removePartner = useMutation(api.partners.remove);
  const regenerateKey = useMutation(api.partners.regenerateApiKey);

  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<Id<"partners"> | null>(null);
  const [newApiKey, setNewApiKey] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<
    { type: "regenerate" | "delete"; id: Id<"partners"> } | null
  >(null);
  const [actionLoading, setActionLoading] = useState(false);

  const editingPartner = editId ? partners.find((p: any) => p._id === editId) : null;

  const convexSiteUrl = process.env.NEXT_PUBLIC_CONVEX_SITE_URL || 
    process.env.NEXT_PUBLIC_CONVEX_URL?.replace(".convex.cloud", ".convex.site") || 
    "https://twoja-domena.convex.site";

  async function handleCreate(data: any) {
    try {
      const result = await createPartner(data);
      toast.success("Partner utworzony. Zapisz swój klucz API!");
      setShowForm(false);
      setNewApiKey(result.apiKey);
    } catch (e: any) {
      toast.error(e.message || "Błąd tworzenia Partnera");
    }
  }

  async function handleUpdate(data: any) {
    if (!editId) return;
    try {
      await updatePartner({ id: editId, ...data });
      toast.success("Dane Partnera zaktualizowane");
      setEditId(null);
    } catch (e: any) {
      toast.error(e.message || "Błąd aktualizacji");
    }
  }

  async function handleToggleActive(id: Id<"partners">, current: boolean) {
    try {
      await updatePartner({ id, isActive: !current });
      toast.success(!current ? "Partner aktywowany" : "Partner dezaktywowany");
    } catch (e: any) {
      toast.error(e.message || "Błąd zmiany statusu");
    }
  }

  function handleRegenerate(id: Id<"partners">) {
    setPendingAction({ type: "regenerate", id });
  }

  function handleDelete(id: Id<"partners">) {
    setPendingAction({ type: "delete", id });
  }

  async function confirmPendingAction() {
    if (!pendingAction || actionLoading) return;
    setActionLoading(true);
    try {
      if (pendingAction.type === "regenerate") {
        const result = await regenerateKey({ id: pendingAction.id });
        setNewApiKey(result.apiKey);
        toast.success("Klucz API zregenerowany. Skopiuj nowy klucz!");
      } else {
        await removePartner({ id: pendingAction.id });
        toast.success("Partner usunięty");
      }
      setPendingAction(null);
    } catch (e: any) {
      toast.error(
        e.message ||
          (pendingAction.type === "regenerate" ? "Błąd regeneracji klucza" : "Błąd usuwania")
      );
    } finally {
      setActionLoading(false);
    }
  }

  return (
    <>
      {/* Modal klucza API */}
      {newApiKey && <ApiKeyModal apiKey={newApiKey} onClose={() => setNewApiKey(null)} />}

      <ConfirmModal
        open={pendingAction !== null}
        title={pendingAction?.type === "regenerate" ? "Zregeneruj klucz API" : "Usuń Partnera"}
        description={
          pendingAction?.type === "regenerate"
            ? "Czy na pewno chcesz zregenerować klucz API? Stary klucz przestanie działać natychmiast."
            : "Czy na pewno chcesz usunąć tego Partnera? Jego klucz API przestanie działać."
        }
        confirmLabel={pendingAction?.type === "regenerate" ? "Tak, zregeneruj" : "Tak, usuń"}
        loading={actionLoading}
        onCancel={() => {
          if (!actionLoading) setPendingAction(null);
        }}
        onConfirm={confirmPendingAction}
      />

      {/* Ribbon */}
      <div className="fluent-ribbon">
        <RibbonGroup label="Nawigacja">
          <RibbonBtn icon={<I.arrowLeft s={22} />} label="Wróć" onClick={() => router.back()} />
        </RibbonGroup>
        <RibbonGroup label="Partnerzy">
          <RibbonBtn icon={<I.plus s={22} />} label="Nowy Partner" onClick={() => { setShowForm(true); setEditId(null); }} />
        </RibbonGroup>
        <RibbonGroup label="API">
          <RibbonBtn
            icon={<I.doc s={22} />}
            label="Dokumentacja"
            onClick={() => window.open("https://docs.convex.dev/", "_blank")}
          />
        </RibbonGroup>
      </div>

      <main className="fluent-content" style={{ padding: "20px 24px" }}>
        {/* Nagłówek */}
        <div style={{ marginBottom: 20 }}>
          <h1 style={{ fontSize: 20, fontWeight: 700, color: "var(--text-primary)", margin: 0 }}>Partnerzy API</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "4px 0 0" }}>
            Zewnętrzni partnerzy tworzący zlecenia przez API. {partners.length} partnerów.
          </p>
        </div>

        {/* Endpoint info */}
        <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: 8, padding: "14px 18px", marginBottom: 20, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: "var(--text-primary)", marginBottom: 4 }}>Adresy URL Partner API</div>
          
          <div style={{ display: "flex", alignItems: "center", gap: 12, justifyContent: "space-between" }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 3 }}>Tworzenie zlecenia (POST)</div>
              <code style={{ fontSize: 12, color: "var(--tone-info)", fontFamily: "monospace" }}>
                {convexSiteUrl}/api/partner/orders
              </code>
            </div>
            <div style={{ fontSize: 11, color: "var(--text-muted)", textAlign: "right" }}>
              Nagłówek: <code style={{ color: "var(--text-primary)" }}>X-Api-Key</code>
            </div>
          </div>

          <div style={{ borderTop: "1px solid var(--bg-elevated)", paddingTop: 8, display: "flex", alignItems: "center", gap: 12, justifyContent: "space-between" }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 3 }}>Przesyłanie plików (POST)</div>
              <code style={{ fontSize: 12, color: "var(--tone-info)", fontFamily: "monospace" }}>
                {convexSiteUrl}/api/partner/orders/upload-file
              </code>
            </div>
            <div style={{ fontSize: 11, color: "var(--text-muted)", textAlign: "right" }}>
              Nagłówek: <code style={{ color: "var(--text-primary)" }}>X-Api-Key</code>
            </div>
          </div>

          <div style={{ borderTop: "1px solid var(--bg-elevated)", paddingTop: 8, display: "flex", alignItems: "center", gap: 12, justifyContent: "space-between" }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 3 }}>Dodawanie notatek (POST)</div>
              <code style={{ fontSize: 12, color: "var(--tone-info)", fontFamily: "monospace" }}>
                {convexSiteUrl}/api/partner/orders/add-note
              </code>
            </div>
            <div style={{ fontSize: 11, color: "var(--text-muted)", textAlign: "right" }}>
              Nagłówek: <code style={{ color: "var(--text-primary)" }}>X-Api-Key</code>
            </div>
          </div>
        </div>

        {/* Formularz */}
        {(showForm || editId) && (
          <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: 8, padding: 18, marginBottom: 20 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: "var(--text-primary)", marginBottom: 14 }}>
              {editId ? "Edytuj Partnera" : "Nowy Partner"}
            </div>
            <PartnerForm
              initial={editingPartner ? {
                _id: editingPartner._id,
                name: editingPartner.name,
                clientId: editingPartner.clientId,
                clientName: editingPartner.clientName,
                projectType: editingPartner.projectType,
                margin: editingPartner.margin,
                webhookUrl: editingPartner.webhookUrl,
                webhookSecret: editingPartner.webhookSecret,
              } : undefined}
              onSave={editId ? handleUpdate : handleCreate}
              onCancel={() => { setShowForm(false); setEditId(null); }}
            />
          </div>
        )}

        {/* Brak partnerów */}
        {partners.length === 0 && !showForm && (
          <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: 8, padding: 40, textAlign: "center" }}>
            <div style={{ fontSize: 36, marginBottom: 12 }}>🤝</div>
            <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)", marginBottom: 6 }}>Brak Partnerów</div>
            <div style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 16 }}>
              Dodaj pierwszego Partnera, aby wygenerować klucz API i umożliwić tworzenie zleceń z zewnątrz.
            </div>
            <button type="button" className="fluent-btn fluent-btn-primary" onClick={() => setShowForm(true)}>
              + Nowy Partner
            </button>
          </div>
        )}

        {/* Lista partnerów */}
        {partners.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {partners.map((partner: any) => (
              <div
                key={partner._id}
                style={{
                  background: "var(--bg-surface)",
                  border: `1px solid ${partner.isActive ? "var(--border-subtle)" : "var(--bg-elevated)"}`,
                  borderRadius: 8,
                  padding: "14px 18px",
                  display: "flex",
                  alignItems: "center",
                  gap: 16,
                  opacity: partner.isActive ? 1 : 0.6,
                }}
              >
                {/* Status dot */}
                <div style={{
                  width: 10, height: 10, borderRadius: "50%", flexShrink: 0,
                  background: partner.isActive ? "#3fb950" : "var(--text-dim)",
                  boxShadow: partner.isActive ? "0 0 6px #3fb950" : "none",
                }} />

                {/* Dane partnera */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" as const }}>
                    <span style={{ fontSize: 14, fontWeight: 600, color: "var(--text-primary)" }}>{partner.name}</span>
                    {!partner.isActive && (
                      <span style={{ fontSize: 10, color: "var(--text-dim)", border: "1px solid var(--border-subtle)", borderRadius: 3, padding: "1px 5px" }}>NIEAKTYWNY</span>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 16, marginTop: 4, flexWrap: "wrap" as const }}>
                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      👤 <strong style={{ color: "var(--text-primary)" }}>{partner.clientName}</strong>
                    </span>
                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      📁 {partner.projectType.join(", ")}
                    </span>
                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      📈 Marża: {partner.margin}%
                    </span>
                    {partner.ordersCount !== undefined && partner.ordersCount > 0 && (
                      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                        📋 {partner.ordersCount} zleceń
                      </span>
                    )}
                    {partner.webhookUrl && (
                      <span style={{ fontSize: 12, color: "var(--tone-success)" }}>
                        🔗 Webhook: <code style={{ color: "var(--tone-success)" }}>{partner.webhookUrl}</code>
                      </span>
                    )}
                    {partner.lastUsedAt && (
                      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                        Ostatnie użycie: {formatDate(partner.lastUsedAt)}
                      </span>
                    )}
                  </div>
                  <div style={{ marginTop: 5 }}>
                    <code style={{ fontSize: 11, color: "var(--tone-info)", fontFamily: "monospace", background: "var(--bg-base)", padding: "2px 6px", borderRadius: 3 }}>
                      {partner.apiKeyPrefix}…
                    </code>
                    <span style={{ fontSize: 11, color: "var(--text-dim)", marginLeft: 6 }}>
                      od {formatDate(partner.createdAt)}
                    </span>
                  </div>
                </div>

                {/* Akcje */}
                <div style={{ display: "flex", gap: 6, flexShrink: 0, flexWrap: "wrap" as const, justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    title="Edytuj"
                    onClick={() => { setEditId(partner._id); setShowForm(false); }}
                    style={{ background: "transparent", border: "1px solid var(--border-subtle)", color: "var(--text-muted)", borderRadius: 5, padding: "4px 10px", cursor: "pointer", fontSize: 12 }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#58a6ff"; e.currentTarget.style.color = "#58a6ff"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border-subtle)"; e.currentTarget.style.color = "var(--text-muted)"; }}
                  >
                    Edytuj
                  </button>
                  <button
                    type="button"
                    title="Regeneruj klucz API"
                    onClick={() => handleRegenerate(partner._id)}
                    style={{ background: "transparent", border: "1px solid var(--border-subtle)", color: "var(--text-muted)", borderRadius: 5, padding: "4px 10px", cursor: "pointer", fontSize: 12 }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#d29922"; e.currentTarget.style.color = "#d29922"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border-subtle)"; e.currentTarget.style.color = "var(--text-muted)"; }}
                  >
                    🔄 Regeneruj klucz
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleActive(partner._id, partner.isActive)}
                    style={{ background: "transparent", border: "1px solid var(--border-subtle)", color: "var(--text-muted)", borderRadius: 5, padding: "4px 10px", cursor: "pointer", fontSize: 12 }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = partner.isActive ? "#f85149" : "#3fb950"; e.currentTarget.style.color = partner.isActive ? "#f85149" : "#3fb950"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border-subtle)"; e.currentTarget.style.color = "var(--text-muted)"; }}
                  >
                    {partner.isActive ? "Dezaktywuj" : "Aktywuj"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(partner._id)}
                    style={{ background: "transparent", border: "1px solid var(--border-subtle)", color: "var(--text-muted)", borderRadius: 5, padding: "4px 10px", cursor: "pointer", fontSize: 12 }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#f85149"; e.currentTarget.style.color = "#f85149"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border-subtle)"; e.currentTarget.style.color = "var(--text-muted)"; }}
                  >
                    Usuń
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
