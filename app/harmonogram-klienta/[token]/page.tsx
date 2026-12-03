"use client";

import { use, useEffect, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery } from "convex/react";
import { Calendar, Eye, EyeOff, Lock, ShieldAlert } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { ClientGanttView } from "./_components/client-gantt-view";

const PORTAL_FONT_STYLE: React.CSSProperties = {
  fontFamily: '"Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
};

function getStorageKey(shareToken: string): string {
  return `exalco_client_gantt_session_${shareToken}`;
}

const LOCAL_SESSION_EVENT = "exalco-client-gantt-session-change";

function writeStoredSession(shareToken: string, value: string | null) {
  try {
    const key = getStorageKey(shareToken);
    if (value) {
      window.localStorage.setItem(key, value);
    } else {
      window.localStorage.removeItem(key);
    }
    window.dispatchEvent(new Event(LOCAL_SESSION_EVENT));
  } catch {
    // ignore storage errors
  }
}

export default function ClientGanttPortalPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const sessionToken = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("storage", onStoreChange);
      window.addEventListener(LOCAL_SESSION_EVENT, onStoreChange);
      return () => {
        window.removeEventListener("storage", onStoreChange);
        window.removeEventListener(LOCAL_SESSION_EVENT, onStoreChange);
      };
    },
    () => {
      try {
        return window.localStorage.getItem(getStorageKey(token)) || null;
      } catch {
        return null;
      }
    },
    () => undefined,
  );

  const sessionReady = sessionToken !== undefined;

  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const meta = useQuery(api.clientGantt.getPublicMeta, { shareToken: token });
  const schedule = useQuery(
    api.clientGantt.getSchedule,
    sessionReady && sessionToken ? { shareToken: token, sessionToken } : "skip",
  );
  const authenticate = useMutation(api.clientGantt.authenticate);
  const logoutMut = useMutation(api.clientGantt.logout);

  // Clear invalid/revoked session from storage if backend rejects it
  useEffect(() => {
    if (schedule && schedule.authorized === false && sessionToken) {
      writeStoredSession(token, null);
    }
  }, [schedule, sessionToken, token]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const trimmed = password.trim();
    if (!trimmed) {
      setAuthError("Wpisz hasło dostępu.");
      return;
    }

    setSubmitting(true);
    setAuthError(null);
    try {
      const res = await authenticate({ shareToken: token, password: trimmed });
      if (!res.ok) {
        setAuthError(res.error);
        return;
      }
      setPassword("");
      writeStoredSession(token, res.sessionToken);
    } catch {
      setAuthError("Wystąpił błąd podczas logowania. Spróbuj ponownie.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogout() {
    const current = sessionToken;
    writeStoredSession(token, null);
    if (current) {
      try {
        await logoutMut({ sessionToken: current });
      } catch {
        // ignore logout network errors
      }
    }
  }

  if (meta === undefined || !sessionReady) {
    return (
      <div
        style={{
          ...PORTAL_FONT_STYLE,
          minHeight: "100vh",
          background: "#0d1117",
          color: "#8b949e",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 13,
        }}
      >
        Ładowanie harmonogramu…
      </div>
    );
  }

  if (meta.status !== "ready") {
    const message =
      meta.status === "disabled"
        ? "Dostęp do tego harmonogramu został tymczasowo wyłączony."
        : meta.status === "no_password"
          ? "Harmonogram nie ma jeszcze skonfigurowanego hasła dostępu."
          : "Link do harmonogramu jest nieprawidłowy lub wygasł.";

    return (
      <div
        style={{
          ...PORTAL_FONT_STYLE,
          minHeight: "100vh",
          background: "#0d1117",
          color: "#c9d1d9",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 20,
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: 420,
            background: "#161b22",
            border: "1px solid #30363d",
            borderRadius: 12,
            padding: 28,
            textAlign: "center",
            boxShadow: "0 20px 50px rgba(0, 0, 0, 0.5)",
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: "rgba(248, 81, 73, 0.12)",
              border: "1px solid rgba(248, 81, 73, 0.3)",
              color: "#f85149",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 14,
            }}
          >
            <ShieldAlert size={22} />
          </div>
          <h1 style={{ margin: "0 0 8px", fontSize: 18, fontWeight: 700, color: "#f0f6fc" }}>
            Harmonogram niedostępny
          </h1>
          <p style={{ margin: 0, fontSize: 13, color: "#8b949e", lineHeight: 1.5 }}>{message}</p>
        </div>
      </div>
    );
  }

  if (sessionToken && schedule === undefined) {
    return (
      <div
        style={{
          ...PORTAL_FONT_STYLE,
          minHeight: "100vh",
          background: "#0d1117",
          color: "#8b949e",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 13,
        }}
      >
        Wczytywanie zleceń…
      </div>
    );
  }

  if (sessionToken && schedule?.authorized) {
    return (
      <ClientGanttView
        clientName={schedule.clientName}
        visibleStages={schedule.visibleStages}
        orders={schedule.orders}
        onLogout={() => void handleLogout()}
      />
    );
  }

  return (
    <div
      style={{
        ...PORTAL_FONT_STYLE,
        minHeight: "100vh",
        background: "#0d1117",
        color: "#c9d1d9",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 400,
          background: "#161b22",
          border: "1px solid #30363d",
          borderRadius: 12,
          padding: 28,
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.55)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              background: "rgba(212, 29, 60, 0.14)",
              border: "1px solid rgba(212, 29, 60, 0.35)",
              color: "#d41d3c",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <Calendar size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#8b949e", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              Harmonogram realizacji
            </div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "#f0f6fc", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {meta.clientName}
            </div>
          </div>
        </div>

        <p style={{ margin: "0 0 18px", fontSize: 13, color: "#8b949e", lineHeight: 1.45 }}>
          Wpisz hasło otrzymane od opiekuna, aby zobaczyć harmonogram swoich zleceń.
        </p>

        <form onSubmit={(e) => void handleLogin(e)} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ position: "relative" }}>
            <Lock
              size={14}
              style={{
                position: "absolute",
                left: 11,
                top: "50%",
                transform: "translateY(-50%)",
                color: "#8b949e",
              }}
            />
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (authError) setAuthError(null);
              }}
              placeholder="Hasło dostępu"
              autoFocus
              autoComplete="current-password"
              style={{
                width: "100%",
                padding: "10px 38px 10px 34px",
                borderRadius: 8,
                border: `1px solid ${authError ? "#f85149" : "#30363d"}`,
                background: "#0d1117",
                color: "#f0f6fc",
                fontSize: 13.5,
                outline: "none",
              }}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Ukryj hasło" : "Pokaż hasło"}
              style={{
                position: "absolute",
                right: 10,
                top: "50%",
                transform: "translateY(-50%)",
                background: "transparent",
                border: "none",
                color: "#8b949e",
                cursor: "pointer",
                padding: 2,
                display: "inline-flex",
              }}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>

          {authError && (
            <div style={{ fontSize: 12, color: "#f85149", fontWeight: 500 }}>{authError}</div>
          )}

          <button
            type="submit"
            disabled={submitting}
            style={{
              width: "100%",
              padding: "10px 14px",
              borderRadius: 8,
              border: "none",
              background: "#d41d3c",
              color: "#ffffff",
              fontSize: 13.5,
              fontWeight: 700,
              cursor: submitting ? "not-allowed" : "pointer",
              opacity: submitting ? 0.7 : 1,
            }}
          >
            {submitting ? "Logowanie…" : "Pokaż harmonogram"}
          </button>
        </form>
      </div>
    </div>
  );
}
