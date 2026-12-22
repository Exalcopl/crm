"use client";

import { useEffect, useState } from "react";
import { useAction } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import { toast } from "sonner";

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ConvexError) {
    return typeof err.data === "string" ? err.data : JSON.stringify(err.data);
  }
  return err instanceof Error ? err.message : fallback;
}

type AspspItem = {
  name: string;
  country: string;
  logo: string | null;
  psuTypes: string[];
  sandbox: boolean;
};

export function ConnectBankModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const listAspsps = useAction(api.enableBanking.listAspsps);
  const startAuth = useAction(api.enableBanking.startAuth);

  const [country, setCountry] = useState<string>("PL");
  const [search, setSearch] = useState("");
  const [psuType, setPsuType] = useState<"business" | "personal">("business");
  const [aspsps, setAspsps] = useState<AspspItem[]>([]);
  const [loadedCountry, setLoadedCountry] = useState<string | null>(null);
  const [connectingName, setConnectingName] = useState<string | null>(null);

  const loading = isOpen && loadedCountry !== country;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    listAspsps({ country: country === "ALL" ? undefined : country })
      .then((items) => {
        if (!cancelled) {
          setAspsps(items);
          setLoadedCountry(country);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadedCountry(country);
          toast.error(getErrorMessage(err, "Nie udało się pobrać listy banków."));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, country, listAspsps]);

  if (!isOpen) return null;

  const filtered = aspsps.filter((a) =>
    a.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  async function handleConnect(aspsp: AspspItem) {
    try {
      setConnectingName(aspsp.name);
      const callbackUrl = `${window.location.origin}/admin/finanse/callback`;
      const res = await startAuth({
        aspspName: aspsp.name,
        aspspCountry: aspsp.country,
        psuType,
        redirectUrlOverride: callbackUrl,
      });
      window.location.assign(res.url);
    } catch (err) {
      toast.error(getErrorMessage(err, "Nie udało się rozpocząć autoryzacji."));
      setConnectingName(null);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        className="fluent-card"
        style={{
          width: "100%",
          maxWidth: 620,
          maxHeight: "85vh",
          display: "flex",
          flexDirection: "column",
          padding: 20,
          background: "var(--surface, #fff)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 14,
          }}
        >
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 600 }}>Połącz rachunek bankowy</h3>
            <p style={{ fontSize: 12, color: "var(--text-muted, #605e5c)" }}>
              W trybie Sandbox wybierz np. Mock ASPSP lub bank testowy.
            </p>
          </div>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Zamknij
          </button>
        </div>

        <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
          <select
            className="fluent-input"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            style={{ width: 140 }}
          >
            <option value="PL">Polska (PL)</option>
            <option value="ALL">Wszystkie kraje</option>
          </select>

          <select
            className="fluent-input"
            value={psuType}
            onChange={(e) => setPsuType(e.target.value as "business" | "personal")}
            style={{ width: 160 }}
          >
            <option value="business">Konto firmowe</option>
            <option value="personal">Konto osobiste</option>
          </select>

          <input
            type="text"
            className="fluent-input"
            placeholder="Szukaj banku (np. Mock, mBank, ING)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, minWidth: 180 }}
          />
        </div>

        <div style={{ overflowY: "auto", flex: 1, borderTop: "1px solid var(--border, #e5e7eb)" }}>
          {loading ? (
            <div style={{ padding: 24, textAlign: "center", fontSize: 13 }}>
              Ładowanie listy banków z Enable Banking...
            </div>
          ) : filtered.length === 0 ? (
            <div style={{ padding: 24, textAlign: "center", fontSize: 13 }}>
              Brak banków spełniających kryteria. Zmień kraj na „Wszystkie kraje” aby zobaczyć Mock ASPSP.
            </div>
          ) : (
            filtered.map((a) => (
              <div
                key={`${a.country}-${a.name}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "10px 8px",
                  borderBottom: "1px solid var(--border, #e5e7eb)",
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ fontWeight: 500, fontSize: 13 }}>
                    {a.name}{" "}
                    <span style={{ fontSize: 11, opacity: 0.65 }}>({a.country})</span>
                    {a.sandbox && (
                      <span
                        style={{
                          marginLeft: 6,
                          fontSize: 10,
                          padding: "1px 6px",
                          borderRadius: 4,
                          background: "#fef3c7",
                          color: "#92400e",
                        }}
                      >
                        SANDBOX
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={connectingName !== null}
                  onClick={() => handleConnect(a)}
                >
                  {connectingName === a.name ? "Przekierowanie..." : "Połącz"}
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
