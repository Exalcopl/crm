"use client";

import React, { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Lock, Loader2 } from "lucide-react";

const SESSION_KEY = "exalco_finanse_pin_unlocked";

export function FinansePinGate({ children }: { children: React.ReactNode }) {
  const verifyPin = useMutation(api.finance.verifyFinansePin);

  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      setUnlocked(sessionStorage.getItem(SESSION_KEY) === "1");
    } catch {
      setUnlocked(false);
    }
  }, []);

  useEffect(() => {
    if (unlocked === false) {
      inputRef.current?.focus();
    }
  }, [unlocked]);

  async function submitPin(value: string) {
    const clean = value.replace(/\D/g, "").slice(0, 4);
    if (clean.length < 4 || checking) return;
    setChecking(true);
    setError(null);
    try {
      const res = await verifyPin({ pin: clean });
      if (res.ok) {
        try {
          sessionStorage.setItem(SESSION_KEY, "1");
        } catch {
          /* ignore */
        }
        setUnlocked(true);
      } else {
        setError(res.error || "Nieprawidłowy kod PIN.");
        setPin("");
        requestAnimationFrame(() => inputRef.current?.focus());
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Nie udało się zweryfikować kodu PIN."
      );
      setPin("");
    } finally {
      setChecking(false);
    }
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const digits = e.target.value.replace(/\D/g, "").slice(0, 4);
    setPin(digits);
    if (error) setError(null);
    if (digits.length === 4) {
      void submitPin(digits);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitPin(pin);
  }

  if (unlocked === null) {
    return (
      <main
        className="fluent-content"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: "60vh",
        }}
      >
        <Loader2
          size={24}
          className="animate-spin"
          style={{ color: "var(--text-muted)" }}
        />
      </main>
    );
  }

  if (unlocked) {
    return <>{children}</>;
  }

  return (
    <main
      className="fluent-content"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        minHeight: "70vh",
      }}
    >
      <form
        onSubmit={handleSubmit}
        style={{
          width: "100%",
          maxWidth: 360,
          background: "var(--bg-surface)",
          border: "1px solid var(--border-default)",
          borderRadius: 12,
          padding: "28px 24px",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 14,
          boxShadow: "0 10px 30px rgba(0, 0, 0, 0.06)",
        }}
      >
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: 12,
            background: "var(--bg-nested)",
            border: "1px solid var(--border-default)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--text-accent)",
          }}
        >
          <Lock size={22} />
        </div>

        <div style={{ textAlign: "center" }}>
          <h1
            style={{
              margin: 0,
              fontSize: 18,
              fontWeight: 700,
              color: "var(--text-primary)",
            }}
          >
            Moduł Finanse
          </h1>
          <p
            style={{
              margin: "6px 0 0",
              fontSize: 12.5,
              color: "var(--text-dim)",
              lineHeight: 1.4,
            }}
          >
            Wprowadź 4-cyfrowy kod PIN, aby otworzyć faktury i płatności.
          </p>
        </div>

        <input
          ref={inputRef}
          type="password"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={4}
          value={pin}
          onChange={handleChange}
          disabled={checking}
          placeholder="••••"
          aria-label="Kod PIN do modułu Finanse"
          style={{
            width: "100%",
            height: 48,
            textAlign: "center",
            fontSize: 24,
            letterSpacing: "0.45em",
            fontFamily: "var(--mono)",
            fontWeight: 700,
            borderRadius: 8,
            border: error
              ? "1px solid rgba(166, 20, 46, 0.55)"
              : "1px solid var(--border-default)",
            background: "var(--bg-input)",
            color: "var(--text-primary)",
            outline: "none",
          }}
        />

        {error && (
          <div
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: "var(--text-accent)",
              textAlign: "center",
            }}
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={pin.length < 4 || checking}
          style={{
            width: "100%",
            height: 40,
            borderRadius: 8,
            border: "none",
            background:
              pin.length < 4 || checking
                ? "var(--bg-elevated)"
                : "var(--accent-primary)",
            color:
              pin.length < 4 || checking
                ? "var(--text-muted)"
                : "var(--text-on-primary)",
            fontSize: 13.5,
            fontWeight: 700,
            cursor: pin.length < 4 || checking ? "not-allowed" : "pointer",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          {checking ? (
            <>
              <Loader2 size={15} className="animate-spin" />
              Sprawdzanie...
            </>
          ) : (
            "Odblokuj"
          )}
        </button>
      </form>
    </main>
  );
}
