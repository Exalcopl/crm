"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAction } from "convex/react";
import { api } from "@/convex/_generated/api";

function CallbackInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const completeAuthSession = useAction(api.enableBanking.completeAuthSession);
  const startedRef = useRef(false);

  const errorParam = searchParams.get("error");
  const errorDesc = searchParams.get("error_description");
  const code = searchParams.get("code");
  const state = searchParams.get("state") ?? undefined;

  const initialError = errorParam
    ? errorDesc || `Bank zwrócił błąd autoryzacji: ${errorParam}`
    : !code
      ? "Brak parametru 'code' w adresie powrotu z banku."
      : null;

  const [asyncResult, setAsyncResult] = useState<{
    status: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (initialError || !code || startedRef.current) return;
    startedRef.current = true;

    completeAuthSession({ code, state })
      .then((res) => {
        setAsyncResult({
          status: "success",
          message: `Połączono konto bankowe (liczba rachunków: ${res.accountsCount}). Przekierowanie do zakładki Finanse...`,
        });
        setTimeout(() => {
          router.replace("/admin/finanse");
        }, 1200);
      })
      .catch((err) => {
        setAsyncResult({
          status: "error",
          message:
            err instanceof Error
              ? err.message
              : "Nie udało się utworzyć sesji Enable Banking.",
        });
      });
  }, [code, completeAuthSession, initialError, router, state]);

  const status = initialError
    ? "error"
    : asyncResult?.status ?? "loading";
  const message =
    initialError ?? asyncResult?.message ?? "Finalizowanie połączenia z bankiem...";

  return (
    <div style={{ padding: "40px 24px", maxWidth: 560, margin: "0 auto" }}>
      <div className="fluent-card" style={{ padding: 24 }}>
        <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }}>
          Autoryzacja Enable Banking
        </h2>
        <p
          style={{
            fontSize: 14,
            color:
              status === "error"
                ? "var(--danger, #c4314b)"
                : status === "success"
                  ? "var(--success, #107c10)"
                  : "var(--text-muted, #605e5c)",
            marginBottom: 20,
          }}
        >
          {message}
        </p>
        <Link href="/admin/finanse" className="btn-primary">
          Wróć do Finansów
        </Link>
      </div>
    </div>
  );
}

export default function EnableBankingCallbackPage() {
  return (
    <Suspense
      fallback={
        <div style={{ padding: "40px 24px", textAlign: "center" }}>
          Finalizowanie połączenia z bankiem...
        </div>
      }
    >
      <CallbackInner />
    </Suspense>
  );
}
