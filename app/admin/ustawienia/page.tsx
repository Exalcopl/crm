"use client";

import { useState, useEffect } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { toast } from "sonner";
import { I } from "../_lib/icons";
import { usePermissions } from "../_lib/permissions";
import { ConfirmModal } from "@/components/ui/confirm-modal";

export default function UstawieniaPage() {
  const { user, isLoading } = usePermissions();

  // OCR settings
  const currentProvider = useQuery(api.systemSettings.getOcrProvider);
  const setProvider = useMutation(api.systemSettings.setOcrProvider);
  const [selectedProvider, setSelectedProvider] = useState<"anthropic" | "gemini">("anthropic");
  const [savingOcr, setSavingOcr] = useState(false);
  const [ocrMessage, setOcrMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // Notification settings
  const notifSettings = useQuery(api.notifications.getSettings);
  const updateNotifSettings = useMutation(api.notifications.updateSettings);
  const clearAllNotifs = useMutation(api.notifications.clearAllForAdmin);

  const [enableNewQuote, setEnableNewQuote] = useState(false);
  const [enableNewOrder, setEnableNewOrder] = useState(false);
  const [enablePartnerNoteReply, setEnablePartnerNoteReply] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [savingNotif, setSavingNotif] = useState(false);
  const [clearingNotifs, setClearingNotifs] = useState(false);
  const [showClearNotifsModal, setShowClearNotifsModal] = useState(false);
  const [notifMessage, setNotifMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  // Sync state with db queries
  useEffect(() => {
    if (currentProvider) {
      setSelectedProvider(currentProvider as "anthropic" | "gemini");
    }
  }, [currentProvider]);

  useEffect(() => {
    if (notifSettings) {
      setEnableNewQuote(notifSettings.enabledTypes.includes("new_quote"));
      setEnableNewOrder(notifSettings.enabledTypes.includes("new_order"));
      setEnablePartnerNoteReply(notifSettings.enabledTypes.includes("partner_note_reply"));
      setSoundEnabled(notifSettings.soundEnabled);
    }
  }, [notifSettings]);

  const isAdmin = user && (user.role?.name === "admin" || user.role?.name === "super_admin");

  if (isLoading) {
    return (
      <main className="fluent-content" style={{ display: "flex", justifyContent: "center", padding: "100px", color: "var(--text-muted)" }}>
        Wczytywanie ustawień…
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="fluent-content" style={{ padding: "40px", color: "var(--text-muted)", textAlign: "center" }}>
        Brak uprawnień do przeglądania ustawień systemowych.
      </main>
    );
  }

  async function handleSaveOcr() {
    setSavingOcr(true);
    setOcrMessage(null);
    try {
      await setProvider({ provider: selectedProvider });
      setOcrMessage({ text: "Zapisano ustawienia dostawcy OCR AI.", type: "success" });
      toast.success(`Przełączono dostawcę AI OCR na ${selectedProvider === "anthropic" ? "Anthropic Claude" : "Google Gemini"}`);
    } catch (e: any) {
      const errMsg = e.message || "Błąd zapisu ustawień AI.";
      setOcrMessage({ text: errMsg, type: "error" });
      toast.error(errMsg);
    } finally {
      setSavingOcr(false);
    }
  }

  async function handleSaveNotif() {
    setSavingNotif(true);
    setNotifMessage(null);

    const enabledTypes: string[] = [];
    if (enableNewQuote) enabledTypes.push("new_quote");
    if (enableNewOrder) enabledTypes.push("new_order");
    if (enablePartnerNoteReply) enabledTypes.push("partner_note_reply");

    try {
      await updateNotifSettings({
        enabledTypes,
        soundEnabled,
      });
      setNotifMessage({ text: "Zapisano konfigurację powiadomień.", type: "success" });
      toast.success("Zapisano ustawienia powiadomień.");
    } catch (e: any) {
      const errMsg = e.message || "Błąd zapisu powiadomień.";
      setNotifMessage({ text: errMsg, type: "error" });
      toast.error(errMsg);
    } finally {
      setSavingNotif(false);
    }
  }

  function handleClearAllNotifs() {
    setShowClearNotifsModal(true);
  }

  async function confirmClearAllNotifs() {
    if (clearingNotifs) return;
    setClearingNotifs(true);
    setNotifMessage(null);
    try {
      const res = await clearAllNotifs();
      setEnableNewQuote(false);
      setEnableNewOrder(false);
      setEnablePartnerNoteReply(true);
      const msg = `Wyczyszczono ${res.deletedCount} powiadomień dla wszystkich użytkowników. Aktywne: wyłącznie wiadomości od ADK.`;
      setNotifMessage({ text: msg, type: "success" });
      toast.success(msg);
      setShowClearNotifsModal(false);
    } catch (e: any) {
      const errMsg = e.message || "Błąd podczas czyszczenia powiadomień.";
      setNotifMessage({ text: errMsg, type: "error" });
      toast.error(errMsg);
    } finally {
      setClearingNotifs(false);
    }
  }

  return (
    <main className="fluent-content" style={{ padding: "24px", overflowY: "auto" }}>
      <div style={{ maxWidth: "680px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "24px", paddingBottom: "40px" }}>
        <h1 style={{ fontSize: "22px", fontWeight: 700, margin: 0, color: "var(--text-primary)" }}>
          Ustawienia Systemowe
        </h1>

        {/* Card 1: System Powiadomień */}
        <div
          className="fluent-card"
          style={{
            padding: "20px",
            display: "flex",
            flexDirection: "column",
            gap: "20px",
            background: "var(--bg-surface, #141b2d)",
            border: "1px solid var(--border-default, rgba(255,255,255,0.08))",
            borderRadius: "8px",
          }}
        >
          <div>
            <h2 style={{ fontSize: "16px", fontWeight: 600, margin: 0, color: "var(--text-primary)" }}>
              🔔 Konfiguracja Elementów Powiadomień
            </h2>
            <p style={{ fontSize: "13px", color: "var(--text-muted)", marginTop: "4px", marginBottom: 0, lineHeight: 1.5 }}>
              Wybierz typy zdarzeń, dla których generowane będą powiadomienia czasu rzeczywistego w nagłówku.
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {/* Option: Nowa wiadomość od ADK */}
            <label
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "14px",
                borderRadius: "8px",
                background: "var(--overlay-subtle)",
                border: "1px solid var(--overlay-border)",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <span style={{ fontSize: "20px" }}>💬</span>
                <div>
                  <div style={{ fontWeight: 600, fontSize: "14px", color: "var(--text-primary)" }}>
                    Powiadomienia o nowej wiadomości od ADK
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "2px" }}>
                    Generuj powiadomienie w nagłówku dla wszystkich użytkowników CRM po otrzymaniu wiadomości od ADK
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={enablePartnerNoteReply}
                onChange={(e) => setEnablePartnerNoteReply(e.target.checked)}
                style={{ width: "18px", height: "18px", accentColor: "#d41d3c", cursor: "pointer" }}
              />
            </label>

            {/* Option: Nowa Wycena */}
            <label
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "14px",
                borderRadius: "8px",
                background: "var(--overlay-subtle)",
                border: "1px solid var(--overlay-border)",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <span style={{ fontSize: "20px" }}>📄</span>
                <div>
                  <div style={{ fontWeight: 600, fontSize: "14px", color: "var(--text-primary)" }}>
                    Powiadomienia o nowej wycenie
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "2px" }}>
                    Generuj powiadomienie w nagłówku przy utworzeniu nowej wyceny
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={enableNewQuote}
                onChange={(e) => setEnableNewQuote(e.target.checked)}
                style={{ width: "18px", height: "18px", accentColor: "#d41d3c", cursor: "pointer" }}
              />
            </label>

            {/* Option: Nowe Zlecenie */}
            <label
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "14px",
                borderRadius: "8px",
                background: "var(--overlay-subtle)",
                border: "1px solid var(--overlay-border)",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <span style={{ fontSize: "20px" }}>📦</span>
                <div>
                  <div style={{ fontWeight: 600, fontSize: "14px", color: "var(--text-primary)" }}>
                    Powiadomienia o nowym zleceniu
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "2px" }}>
                    Generuj powiadomienie w nagłówku przy utworzeniu lub konwersji nowego zlecenia
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={enableNewOrder}
                onChange={(e) => setEnableNewOrder(e.target.checked)}
                style={{ width: "18px", height: "18px", accentColor: "#d41d3c", cursor: "pointer" }}
              />
            </label>

            {/* Option: Audio Chime */}
            <label
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "14px",
                borderRadius: "8px",
                background: "var(--overlay-subtle)",
                border: "1px solid var(--overlay-border)",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <span style={{ fontSize: "20px" }}>🔊</span>
                <div>
                  <div style={{ fontWeight: 600, fontSize: "14px", color: "var(--text-primary)" }}>
                    Sygnał dźwiękowy (Audio chime)
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "2px" }}>
                    Odtwarzaj subtelny dźwięk systemowy przy odnotowaniu nowego powiadomienia
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={soundEnabled}
                onChange={(e) => setSoundEnabled(e.target.checked)}
                style={{ width: "18px", height: "18px", accentColor: "#d41d3c", cursor: "pointer" }}
              />
            </label>
          </div>

          {notifMessage && (
            <div
              style={{
                padding: "12px",
                borderRadius: "6px",
                fontSize: "13px",
                background: notifMessage.type === "success" ? "rgba(34, 160, 107, 0.1)" : "rgba(239, 68, 68, 0.1)",
                border: notifMessage.type === "success" ? "1px solid rgba(34, 160, 107, 0.2)" : "1px solid rgba(239, 68, 68, 0.2)",
                color: notifMessage.type === "success" ? "var(--tone-success)" : "var(--tone-danger)",
              }}
            >
              {notifMessage.text}
            </div>
          )}

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={handleClearAllNotifs}
              disabled={clearingNotifs || savingNotif}
              style={{
                background: "rgba(239, 68, 68, 0.12)",
                color: "var(--tone-danger)",
                padding: "10px 14px",
                border: "1px solid rgba(239, 68, 68, 0.35)",
                borderRadius: "6px",
                fontWeight: 600,
                fontSize: "13px",
                cursor: "pointer",
                transition: "opacity 150ms ease",
              }}
            >
              {clearingNotifs ? "Czyszczenie…" : "Wyczyść wszystkie powiadomienia (wszyscy)"}
            </button>
            <button
              type="button"
              onClick={handleSaveNotif}
              disabled={savingNotif || clearingNotifs}
              style={{
                background: "#d41d3c",
                color: "#ffffff",
                padding: "10px 18px",
                border: "none",
                borderRadius: "6px",
                fontWeight: 700,
                fontSize: "13px",
                cursor: "pointer",
                transition: "opacity 150ms ease",
              }}
            >
              {savingNotif ? "Zapisywanie…" : "Zapisz konfigurację powiadomień"}
            </button>
          </div>
        </div>

        {/* Card 2: OCR */}
        <div
          className="fluent-card"
          style={{
            padding: "20px",
            display: "flex",
            flexDirection: "column",
            gap: "20px",
            background: "var(--bg-surface, #141b2d)",
            border: "1px solid var(--border-default, rgba(255,255,255,0.08))",
            borderRadius: "8px",
          }}
        >
          <div>
            <h2 style={{ fontSize: "16px", fontWeight: 600, margin: 0, color: "var(--text-secondary)" }}>
              🤖 Konfiguracja Silnika AI OCR (Rozpoznawanie Dokumentów)
            </h2>
            <p style={{ fontSize: "13px", color: "var(--text-muted)", marginTop: "4px", marginBottom: 0, lineHeight: 1.5 }}>
              Wybierz aktywnego dostawcę silnika AI/LLM do analizowania i wyciągania tabel z plików ofert, wycen i dokumentów RW.
            </p>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {/* Anthropic Claude */}
            <div
              onClick={() => setSelectedProvider("anthropic")}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "12px",
                padding: "14px",
                borderRadius: "8px",
                background: selectedProvider === "anthropic" ? "rgba(212, 29, 60, 0.08)" : "var(--overlay-subtle)",
                border: selectedProvider === "anthropic" ? "1.5px solid #d41d3c" : "1px solid var(--overlay-border)",
                cursor: "pointer",
                transition: "all 150ms ease",
              }}
            >
              <input
                type="radio"
                name="ocr_provider"
                checked={selectedProvider === "anthropic"}
                onChange={() => setSelectedProvider("anthropic")}
                style={{ accentColor: "#d41d3c", marginTop: "3px", cursor: "pointer" }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: "14px", color: "var(--text-primary)", display: "flex", alignItems: "center", gap: "8px" }}>
                  <span>Anthropic Claude API (Sonnet 3.5 / Haiku)</span>
                  {selectedProvider === "anthropic" && (
                    <span style={{ fontSize: "10px", background: "#d41d3c", color: "#fff", padding: "2px 6px", borderRadius: "4px", fontWeight: 700 }}>AKTYWNY</span>
                  )}
                </div>
                <div style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "4px" }}>
                  Wysoka precyzja analizy dokumentów tabelarycznych i skanów. Wymaga klucza <code style={{ color: "#d41d3c" }}>ANTHROPIC_API_KEY</code> w środowisku Convex.
                </div>
              </div>
            </div>

            {/* Google Gemini */}
            <div
              onClick={() => setSelectedProvider("gemini")}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "12px",
                padding: "14px",
                borderRadius: "8px",
                background: selectedProvider === "gemini" ? "rgba(59, 130, 246, 0.08)" : "var(--overlay-subtle)",
                border: selectedProvider === "gemini" ? "1.5px solid #3b82f6" : "1px solid var(--overlay-border)",
                cursor: "pointer",
                transition: "all 150ms ease",
              }}
            >
              <input
                type="radio"
                name="ocr_provider"
                checked={selectedProvider === "gemini"}
                onChange={() => setSelectedProvider("gemini")}
                style={{ accentColor: "#3b82f6", marginTop: "3px", cursor: "pointer" }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: "14px", color: "var(--text-primary)", display: "flex", alignItems: "center", gap: "8px" }}>
                  <span>Google Gemini API (AI Studio - Free Tier)</span>
                  {selectedProvider === "gemini" && (
                    <span style={{ fontSize: "10px", background: "#3b82f6", color: "#fff", padding: "2px 6px", borderRadius: "4px", fontWeight: 700 }}>AKTYWNY</span>
                  )}
                </div>
                <div style={{ fontSize: "12px", color: "var(--text-muted)", marginTop: "4px" }}>
                  Wykorzystuje model <code style={{ color: "#3b82f6" }}>gemini-1.5-flash</code> z darmowym limitem. Wymaga klucza <code style={{ color: "#3b82f6" }}>GEMINI_API_KEY</code> w środowisku Convex.
                </div>
              </div>
            </div>
          </div>

          {ocrMessage && (
            <div
              style={{
                padding: "12px",
                borderRadius: "6px",
                fontSize: "13px",
                background: ocrMessage.type === "success" ? "rgba(34, 160, 107, 0.1)" : "rgba(239, 68, 68, 0.1)",
                border: ocrMessage.type === "success" ? "1px solid rgba(34, 160, 107, 0.2)" : "1px solid rgba(239, 68, 68, 0.2)",
                color: ocrMessage.type === "success" ? "var(--tone-success)" : "var(--tone-danger)",
              }}
            >
              {ocrMessage.text}
            </div>
          )}

          <button
            type="button"
            onClick={handleSaveOcr}
            disabled={savingOcr}
            style={{
              background: "#d41d3c",
              color: "#ffffff",
              padding: "10px 18px",
              border: "none",
              borderRadius: "6px",
              fontWeight: 700,
              fontSize: "13px",
              cursor: "pointer",
              alignSelf: "flex-end",
              transition: "opacity 150ms ease",
            }}
          >
            {savingOcr ? "Zapisywanie…" : "Zapisz ustawienia OCR"}
          </button>
        </div>
      </div>

      <ConfirmModal
        open={showClearNotifsModal}
        title="Wyczyść wszystkie powiadomienia"
        description="Czy na pewno usunąć WSZYSTKIE powiadomienia dla wszystkich użytkowników i zostawić wyłącznie powiadomienia od ADK?"
        confirmLabel="Tak, wyczyść"
        loading={clearingNotifs}
        onCancel={() => {
          if (!clearingNotifs) setShowClearNotifsModal(false);
        }}
        onConfirm={confirmClearAllNotifs}
      />
    </main>
  );
}
