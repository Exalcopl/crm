"use client";

import { useState, useSyncExternalStore } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Calendar, Check, Copy, Eye, EyeOff, KeyRound, RefreshCw, ExternalLink, Dices, ShieldCheck } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { StageKind } from "@/app/admin/_components/gantt-stage-utils";

const STAGE_OPTIONS: Array<{ id: StageKind; label: string; color: string }> = [
  { id: "kompletacja", label: "Kompletacja", color: "#eab308" },
  { id: "production", label: "Produkcja", color: "#ea580c" },
  { id: "readyForRelease", label: "Gotowe do wydania", color: "#0d9488" },
  { id: "delivery", label: "Odbiór", color: "#0284c7" },
  { id: "assembly", label: "Montaż", color: "#059669" },
];

function generateReadablePassword(length = 8): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export function ClientGanttShareCard({ clientId }: { clientId: Id<"clients"> }) {
  const settings = useQuery(api.clientGantt.getShareSettings, { clientId });
  const saveSettings = useMutation(api.clientGantt.saveShareSettings);
  const regenerateToken = useMutation(api.clientGantt.regenerateShareToken);

  const [passwordInput, setPasswordInput] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [savingToggle, setSavingToggle] = useState(false);
  const [savingStages, setSavingStages] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );

  if (settings === undefined) {
    return (
      <section className="client-detail-card">
        <div className="client-detail-card-head">
          <h2 className="client-detail-card-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Calendar size={16} />
            Udostępnianie harmonogramu klientowi
          </h2>
        </div>
        <div style={{ padding: "14px 18px", fontSize: 13, color: "var(--text-muted, #8b949e)" }}>
          Ładowanie ustawień dostępu…
        </div>
      </section>
    );
  }

  if (settings === null) return null;

  const relativePath = settings.token ? `/harmonogram-klienta/${settings.token}` : null;
  const fullUrl = relativePath ? (origin ? `${origin}${relativePath}` : relativePath) : null;

  async function handleToggleEnabled() {
    if (!settings || savingToggle) return;
    setSavingToggle(true);
    try {
      const next = !settings.enabled;
      await saveSettings({ clientId, enabled: next });
      toast.success(
        next
          ? "Włączono dostęp klienta do harmonogramu."
          : "Wyłączono dostęp klienta do harmonogramu.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Nie udało się zmienić statusu dostępu.");
    } finally {
      setSavingToggle(false);
    }
  }

  async function handleSavePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!settings || savingPassword) return;
    const trimmed = passwordInput.trim();
    if (trimmed.length < 4) {
      toast.error("Hasło musi mieć co najmniej 4 znaki.");
      return;
    }
    setSavingPassword(true);
    try {
      await saveSettings({
        clientId,
        enabled: settings.enabled,
        password: trimmed,
      });
      setPasswordInput("");
      toast.success("Zapisano hasło do harmonogramu klienta.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się zapisać hasła.");
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleRegenerateLink() {
    if (regenerating) return;
    setRegenerating(true);
    try {
      await regenerateToken({ clientId });
      toast.success("Wygenerowano nowy link. Poprzedni link przestał działać.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się wygenerować nowego linku.");
    } finally {
      setRegenerating(false);
    }
  }

  async function handleCopyLink() {
    if (!fullUrl) return;
    try {
      await navigator.clipboard.writeText(fullUrl);
      toast.success("Skopiowano link do schowka.");
    } catch {
      toast.error("Nie udało się skopiować linku.");
    }
  }

  async function handleToggleStage(stageId: StageKind) {
    if (!settings || savingStages) return;
    const current = settings.visibleStages;
    const next = current.includes(stageId)
      ? current.filter((s) => s !== stageId)
      : STAGE_OPTIONS.map((o) => o.id).filter((id) => id === stageId || current.includes(id));

    setSavingStages(true);
    try {
      await saveSettings({
        clientId,
        enabled: settings.enabled,
        visibleStages: next,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się zapisać widocznych etapów.");
    } finally {
      setSavingStages(false);
    }
  }

  async function handleSelectAllStages() {
    if (!settings || savingStages) return;
    setSavingStages(true);
    try {
      await saveSettings({
        clientId,
        enabled: settings.enabled,
        visibleStages: STAGE_OPTIONS.map((o) => o.id),
      });
      toast.success("Zaznaczono wszystkie etapy.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się zapisać widocznych etapów.");
    } finally {
      setSavingStages(false);
    }
  }

  return (
    <section className="client-detail-card" style={{ marginBottom: 16 }}>
      <div
        className="client-detail-card-head"
        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Calendar size={16} style={{ color: "var(--tone-info)" }} />
          <h2 className="client-detail-card-title" style={{ margin: 0 }}>
            Udostępnianie harmonogramu klientowi
          </h2>
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              padding: "2px 8px",
              borderRadius: 999,
              background: settings.enabled ? "rgba(16, 185, 129, 0.14)" : "rgba(139, 148, 158, 0.14)",
              color: settings.enabled ? "#34d399" : "var(--text-muted)",
              border: `1px solid ${settings.enabled ? "rgba(16, 185, 129, 0.35)" : "rgba(139, 148, 158, 0.3)"}`,
            }}
          >
            {settings.enabled ? "Dostęp włączony" : "Dostęp wyłączony"}
          </span>
        </div>

        <button
          type="button"
          disabled={savingToggle}
          onClick={() => void handleToggleEnabled()}
          style={{
            padding: "6px 12px",
            borderRadius: 6,
            fontSize: 12,
            fontWeight: 600,
            cursor: savingToggle ? "not-allowed" : "pointer",
            border: settings.enabled ? "1px solid rgba(248, 81, 73, 0.35)" : "1px solid rgba(16, 185, 129, 0.45)",
            background: settings.enabled ? "rgba(248, 81, 73, 0.1)" : "rgba(16, 185, 129, 0.15)",
            color: settings.enabled ? "var(--tone-danger)" : "var(--tone-success)",
          }}
        >
          {savingToggle ? "Zapisywanie…" : settings.enabled ? "Wyłącz dostęp" : "Włącz dostęp"}
        </button>
      </div>

      <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
        <p style={{ margin: 0, fontSize: 12.5, color: "var(--text-muted, #8b949e)" }}>
          Klient po otwarciu linku i podaniu hasła zobaczy wyłącznie swoje zlecenia widoczne na harmonogramie (tryb tylko do odczytu, bez logowania do panelu CRM).
        </p>

        {settings.enabled && !settings.hasPassword && (
          <div
            style={{
              padding: "8px 12px",
              borderRadius: 6,
              background: "rgba(245, 158, 11, 0.12)",
              border: "1px solid rgba(245, 158, 11, 0.35)",
              color: "var(--tone-warning)",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            Dostęp jest włączony, ale nie ustawiono jeszcze hasła — ustaw hasło poniżej, aby klient mógł się zalogować.
          </div>
        )}

        {/* Link row */}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-muted, #8b949e)" }}>
            Link do harmonogramu klienta
          </span>
          {fullUrl && relativePath ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <input
                type="text"
                readOnly
                value={fullUrl}
                onFocus={(e) => e.currentTarget.select()}
                style={{
                  flex: "1 1 280px",
                  minWidth: 0,
                  padding: "7px 10px",
                  borderRadius: 6,
                  border: "1px solid var(--border-subtle, #30363d)",
                  background: "var(--bg-subtle, #0d1117)",
                  color: "var(--text-primary, #f0f6fc)",
                  fontFamily: "var(--mono, monospace)",
                  fontSize: 12,
                }}
              />
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "7px 12px",
                  borderRadius: 6,
                  border: "1px solid rgba(56, 189, 248, 0.4)",
                  background: "rgba(56, 189, 248, 0.14)",
                  color: "var(--tone-info)",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <Copy size={13} />
                Kopiuj link
              </button>
              <a
                href={relativePath}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "7px 11px",
                  borderRadius: 6,
                  border: "1px solid var(--border-subtle, #30363d)",
                  background: "var(--bg-elevated, #21262d)",
                  color: "var(--text-primary, #e6edf3)",
                  fontSize: 12,
                  fontWeight: 600,
                  textDecoration: "none",
                }}
              >
                <ExternalLink size={13} />
                Otwórz
              </a>
              <button
                type="button"
                disabled={regenerating}
                onClick={() => void handleRegenerateLink()}
                title="Wygeneruj nowy link (unieważnia stary link oraz obecne sesje klienta)"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "7px 11px",
                  borderRadius: 6,
                  border: "1px solid var(--border-subtle, #30363d)",
                  background: "var(--bg-elevated, #21262d)",
                  color: "var(--text-muted, #c9d1d9)",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: regenerating ? "not-allowed" : "pointer",
                }}
              >
                <RefreshCw size={13} />
                {regenerating ? "Generowanie…" : "Wygeneruj nowy link"}
              </button>
            </div>
          ) : (
            <div style={{ fontSize: 12.5, color: "var(--text-muted, #8b949e)" }}>
              Link zostanie wygenerowany automatycznie po włączeniu dostępu lub ustawieniu hasła.
            </div>
          )}
        </div>

        {/* Password form */}
        <form onSubmit={(e) => void handleSavePassword(e)} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-muted, #8b949e)" }}>
              Hasło dostępu
            </span>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: 11,
                fontWeight: 600,
                color: settings.hasPassword ? "var(--tone-success)" : "var(--tone-warning)",
              }}
            >
              {settings.hasPassword ? (
                <>
                  <ShieldCheck size={12} />
                  Hasło ustawione
                </>
              ) : (
                <>
                  <KeyRound size={12} />
                  Brak hasła
                </>
              )}
            </span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 320 }}>
              <input
                type={showPassword ? "text" : "password"}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder={settings.hasPassword ? "Wpisz nowe hasło (min. 4 znaki)…" : "Ustaw hasło (min. 4 znaki)…"}
                autoComplete="new-password"
                style={{
                  width: "100%",
                  padding: "7px 34px 7px 10px",
                  borderRadius: 6,
                  border: "1px solid var(--border-subtle, #30363d)",
                  background: "var(--bg-subtle, #0d1117)",
                  color: "var(--text-primary, #f0f6fc)",
                  fontSize: 12.5,
                }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Ukryj hasło" : "Pokaż hasło"}
                style={{
                  position: "absolute",
                  right: 8,
                  top: "50%",
                  transform: "translateY(-50%)",
                  background: "transparent",
                  border: "none",
                  color: "var(--text-muted, #8b949e)",
                  cursor: "pointer",
                  padding: 2,
                  display: "inline-flex",
                }}
              >
                {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setPasswordInput(generateReadablePassword(8));
                setShowPassword(true);
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "7px 11px",
                borderRadius: 6,
                border: "1px solid var(--border-subtle, #30363d)",
                background: "var(--bg-elevated, #21262d)",
                color: "var(--text-primary, #e6edf3)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <Dices size={13} />
              Losuj hasło
            </button>

            <button
              type="submit"
              disabled={savingPassword || passwordInput.trim().length < 4}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "7px 14px",
                borderRadius: 6,
                border: "none",
                background:
                  savingPassword || passwordInput.trim().length < 4
                    ? "var(--bg-elevated)"
                    : "var(--accent-primary, #d41d3c)",
                color:
                  savingPassword || passwordInput.trim().length < 4
                    ? "var(--text-dim)"
                    : "#ffffff",
                fontSize: 12,
                fontWeight: 600,
                cursor:
                  savingPassword || passwordInput.trim().length < 4
                    ? "not-allowed"
                    : "pointer",
              }}
            >
              {savingPassword ? "Zapisywanie…" : settings.hasPassword ? "Zmień hasło" : "Zapisz hasło"}
            </button>
          </div>
        </form>

        {/* Visible Stages Section */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8, borderTop: "1px solid var(--border-subtle, #21262d)", paddingTop: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--text-muted, #8b949e)" }}>
              Widoczne etapy na harmonogramie klienta ({settings.visibleStages.length}/{STAGE_OPTIONS.length})
            </span>
            {settings.visibleStages.length < STAGE_OPTIONS.length && (
              <button
                type="button"
                disabled={savingStages}
                onClick={() => void handleSelectAllStages()}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--tone-info)",
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: savingStages ? "not-allowed" : "pointer",
                  padding: 0,
                }}
              >
                Zaznacz wszystkie
              </button>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {STAGE_OPTIONS.map((opt) => {
              const checked = settings.visibleStages.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={savingStages}
                  aria-pressed={checked}
                  onClick={() => void handleToggleStage(opt.id)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "5px 10px",
                    borderRadius: 999,
                    border: `1px solid ${checked ? opt.color : "var(--border-subtle, #30363d)"}`,
                    background: checked ? `${opt.color}22` : "var(--bg-subtle, #0d1117)",
                    color: checked ? "var(--text-primary, #f0f6fc)" : "var(--text-muted, #8b949e)",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: savingStages ? "not-allowed" : "pointer",
                    opacity: savingStages ? 0.7 : 1,
                    transition: "all 0.15s ease",
                  }}
                >
                  <span
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: 4,
                      border: `1px solid ${checked ? opt.color : "var(--text-faint)"}`,
                      background: checked ? opt.color : "transparent",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "#ffffff",
                    }}
                  >
                    {checked && <Check size={10} strokeWidth={3} />}
                  </span>
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {settings.visibleStages.length === 0 && (
            <div style={{ fontSize: 11.5, color: "var(--tone-warning)" }}>
              Uwaga: żaden etap nie jest zaznaczony — klient zobaczy listę zleceń bez pasków etapów na osi.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
