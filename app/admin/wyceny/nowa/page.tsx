"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useAction } from "convex/react";
import { APIProvider, useMapsLibrary } from "@vis.gl/react-google-maps";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { I } from "../../_lib/icons";
import {
  getProjectTypeStyle,
  QUOTE_STATUSES,
  QUOTE_STATUS_COLORS,
  ownerInitials,
  type ContactInfo,
  type QuoteStatus,
} from "../../_lib/quotes";
import type { Client } from "../../_lib/clients";
import { RibbonBtn, RibbonGroup } from "../../_components/ribbon";

function clientFromDoc(c: Doc<"clients">): Client {
  return {
    id: c._id,
    name: c.name,
    street: c.street,
    postalCity: c.postalCity,
    phone: c.phoneRaw,
    email: c.email,
    type: c.type,
    nip: c.nip,
    contactPerson: c.contactPerson,
  };
}

function trimOrUndefined(v: string): string | undefined {
  const t = v.trim();
  return t.length > 0 ? t : undefined;
}

type RankedClient = { client: Client; count: number; saved: boolean };

// ─── Komponent główny ────────────────────────────────────────────────────────

export default function NowaWycenaPage() {
  const router = useRouter();
  const createQuoteBatch = useMutation(api.quotes.createBatch);
  const convexQuotes = useQuery(api.quotes.list) ?? [];
  const activeProjectTypes = (useQuery(api.projectTypes.listActive) ?? []) as Array<{ _id: string; name: string; color: string }>;
  const convexClients = (useQuery(api.clients.list) ?? []) as Doc<"clients">[];

  const allClients = useMemo<RankedClient[]>(() => {
    const map = new Map<string, RankedClient>();
    for (const c of convexClients) {
      map.set(c.name, { client: clientFromDoc(c), count: 0, saved: true });
    }
    for (const q of convexQuotes) {
      const name = q.contact.name.trim();
      if (!name) continue;
      const existing = map.get(name);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(name, {
          client: {
            id: `virtual-${name}`,
            name,
            street: q.contact.street,
            postalCity: q.contact.postalCity,
            phone: q.contact.phone,
            email: q.contact.email,
          },
          count: 1,
          saved: false,
        });
      }
    }
    return [...map.values()].sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.client.name.localeCompare(b.client.name);
    });
  }, [convexClients, convexQuotes]);

  const frequentClients = useMemo(() => allClients.slice(0, 6), [allClients]);

  type AssignableUser = { _id: Id<"users">; name: string | null; email: string | null };
  const assignableUsers =
    (useQuery(api.users.listAssignable, {}) as AssignableUser[] | undefined) ?? [];

  // ─── Klient ─────────────────────────────────────────────────────────────────
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [clientQuery, setClientQuery] = useState("");
  const [showNewClientForm, setShowNewClientForm] = useState(false);
  const [forceNewClient, setForceNewClient] = useState(false);

  const [name, setName] = useState("");
  const [street, setStreet] = useState("");
  const [postalCity, setPostalCity] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");

  const [clientType, setClientType] = useState<"individual" | "business">("individual");
  const [nip, setNip] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [nipLoading, setNipLoading] = useState(false);
  const [nipError, setNipError] = useState<string | null>(null);

  const fetchNipData = useAction(api.clients.fetchNipData);

  async function handleFetchNip() {
    const cleanNip = nip.replace(/\D/g, "");
    if (cleanNip.length !== 10) {
      setNipError("NIP musi mieć 10 cyfr");
      return;
    }
    setNipLoading(true);
    setNipError(null);
    try {
      const data = await fetchNipData({ nip: cleanNip });
      setName(data.name || "");
      setStreet(data.street || "");
      setPostalCity(data.postalCity || "");
    } catch (err: any) {
      setNipError(typeof err?.data === "string" ? err.data : err?.message || "Błąd pobierania");
    } finally {
      setNipLoading(false);
    }
  }

  // ─── Typy projektu (multi-select) ───────────────────────────────────────────
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [groupName, setGroupName] = useState("");
  const [customLabelsByType, setCustomLabelsByType] = useState<Record<string, string>>({});

  // ─── Wycena ──────────────────────────────────────────────────────────────────
  const [status, setStatus] = useState<QuoteStatus>("Do zrobienia");
  const [ownerId, setOwnerId] = useState<Id<"users"> | null>(null);

  // ─── Lokalizacja inwestycji ──────────────────────────────────────────────────
  const [investmentAddress, setInvestmentAddress] = useState("");
  const [investmentPlaceId, setInvestmentPlaceId] = useState<string | undefined>(undefined);
  const [investmentLat, setInvestmentLat] = useState<number | undefined>(undefined);
  const [investmentLng, setInvestmentLng] = useState<number | undefined>(undefined);
  const [investmentNotes, setInvestmentNotes] = useState("");
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";

  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  function toggleProjectType(typeName: string) {
    setSelectedTypes((prev) =>
      prev.includes(typeName) ? prev.filter((t) => t !== typeName) : [...prev, typeName],
    );
  }

  type MatchedClient = { _id: Id<"clients">; name: string } | null;
  const matchedClient =
    (useQuery(
      api.clients.findMatchPublic,
      !selectedClient && !forceNewClient && (phone.trim() || name.trim())
        ? { name: name.trim(), phone: phone.trim() || undefined }
        : "skip",
    ) as MatchedClient | undefined) ?? null;

  const searchResults = useMemo<RankedClient[]>(() => {
    const q = clientQuery.trim().toLowerCase();
    if (!q) return [];
    return allClients
      .filter((entry) => {
        const c = entry.client;
        return [c.name, c.phone, c.email, c.postalCity, c.street]
          .filter(Boolean)
          .some((v) => v!.toLowerCase().includes(q));
      })
      .slice(0, 6);
  }, [clientQuery, allClients]);

  function applyClient(c: Client) {
    setSelectedClient(c);
    setShowNewClientForm(false);
    setClientQuery("");
    setName(c.name);
    setStreet(c.street ?? "");
    setPostalCity(c.postalCity ?? "");
    setPhone(c.phone ?? "");
    setEmail(c.email ?? "");
    setClientType(c.type ?? "individual");
    setNip(c.nip ?? "");
    setContactPerson(c.contactPerson ?? "");
    setNipError(null);
  }

  function clearClient() {
    setSelectedClient(null);
    setName("");
    setStreet("");
    setPostalCity("");
    setPhone("");
    setEmail("");
    setClientType("individual");
    setNip("");
    setContactPerson("");
    setNipError(null);
    setInvestmentAddress("");
    setInvestmentPlaceId(undefined);
    setInvestmentLat(undefined);
    setInvestmentLng(undefined);
    setInvestmentNotes("");
  }

  function startNewClient(initialName?: string) {
    setSelectedClient(null);
    setShowNewClientForm(true);
    setName(initialName ?? "");
    setStreet("");
    setPostalCity("");
    setPhone("");
    setEmail("");
    setClientType("individual");
    setNip("");
    setContactPerson("");
    setNipError(null);
    setInvestmentAddress("");
    setInvestmentPlaceId(undefined);
    setInvestmentLat(undefined);
    setInvestmentLng(undefined);
    setInvestmentNotes("");
  }

  const nameValid = name.trim().length > 0;
  const ownerValid = ownerId !== null;
  const projectTypeValid = selectedTypes.length > 0;
  const nipValid = clientType === "individual" || nip.replace(/\D/g, "").length === 10;
  const canSubmit = nameValid && ownerValid && projectTypeValid && nipValid;

  function handleCancel() {
    router.push("/admin/wyceny");
  }

  async function submitForm() {
    setTouched(true);
    if (!canSubmit) return;
    if (submitting) return;

    const contact: ContactInfo = {
      name: name.trim(),
      street: trimOrUndefined(street),
      postalCity: trimOrUndefined(postalCity),
      phone: trimOrUndefined(phone),
      email: trimOrUndefined(email),
      clientType,
      nip: clientType === "business" ? nip.trim() : undefined,
      contactPerson: clientType === "business" ? contactPerson.trim() : undefined,
    };

    try {
      setSubmitting(true);
      const result = await createQuoteBatch({
        contact,
        status,
        ownerId,
        groupName: selectedTypes.length > 1 ? groupName.trim() || undefined : undefined,
        entries: selectedTypes.map((t) => ({
          projectType: t,
          customLabel: customLabelsByType[t]?.trim() || undefined,
        })),
        investment: (investmentAddress.trim() || investmentNotes.trim())
          ? {
              address: investmentAddress.trim() || undefined,
              placeId: investmentPlaceId,
              lat: investmentLat,
              lng: investmentLng,
              notes: investmentNotes.trim() || undefined,
            }
          : undefined,
      });

      if (result.created.length === 1) {
        const single = result.created[0];
        toast.success(`Utworzono wycenę ${single.code}`);
        router.push("/admin/wyceny");
      } else {
        toast.success(
          `Utworzono ${result.created.length} powiązanych wycen${result.groupName ? ` (${result.groupName})` : ""}`,
          {
            duration: 10000,
            description: (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                {result.created.map((item) => (
                  <button
                    key={item._id}
                    type="button"
                    onClick={() => router.push(`/admin/wyceny/${encodeURIComponent(item.code)}`)}
                    style={{
                      padding: "2px 8px",
                      borderRadius: 5,
                      border: "1px solid rgba(88, 166, 255, 0.45)",
                      background: "rgba(88, 166, 255, 0.14)",
                      color: "#79c0ff",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {item.code} ({item.projectType})
                  </button>
                ))}
              </div>
            ),
          },
        );
        router.push("/admin/wyceny");
      }
    } catch (err) {
      console.error("Błąd zapisu wyceny:", err);
      toast.error(err instanceof Error ? err.message : "Błąd podczas zapisywania wyceny");
      setSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitForm();
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") handleCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Render ──────────────────────────────────────────────────────────────────

  return (
    <>
      <div className="fluent-ribbon">
        <RibbonGroup label="Nawigacja">
          <RibbonBtn icon={<I.arrowLeft s={22} />} label="Wróć do listy" onClick={handleCancel} />
        </RibbonGroup>
        <RibbonGroup label="Akcje">
          <RibbonBtn
            icon={<I.save s={22} sw={2.2} />}
            label={
              submitting
                ? "Zapisywanie…"
                : selectedTypes.length > 1
                  ? `Zapisz (${selectedTypes.length})`
                  : "Zapisz"
            }
            primary
            disabled={submitting || (touched && !canSubmit)}
            onClick={submitForm}
          />
        </RibbonGroup>
      </div>

      <main className="fluent-content">
        <form className="quote-new-v2" onSubmit={handleSubmit}>
          <header className="quote-new-v2-header">
            <div className="quote-new-v2-header-icon">
              <I.plus s={20} sw={2.2} />
            </div>
            <div>
              <h1 className="quote-new-v2-title">Nowa wycena</h1>
              <p className="quote-new-v2-subtitle">
                Wybierz klienta oraz jeden lub kilka typów projektu — dla każdego typu powstanie osobna, powiązana wycena z własnym numerem i folderem SharePoint.
              </p>
            </div>
          </header>

          <div className="quote-new-v2-grid">

            {/* ─── Klient ─────────────────────────────────────────────────── */}
            <FormBox
              title="Klient"
              icon={<I.user s={14} />}
              required
              span={12}
              tag={
                selectedClient ? (
                  <span className="quote-new-v2-tag is-ok"><I.check s={10} sw={2.6} /> wybrany</span>
                ) : matchedClient ? (
                  <span className="quote-new-v2-tag"><I.search s={10} /> rozpoznano</span>
                ) : null
              }
              action={
                selectedClient || showNewClientForm || matchedClient ? (
                  <button type="button" className="quote-new-v2-linkbtn" onClick={() => { setShowNewClientForm(false); clearClient(); setForceNewClient(false); }}>
                    {selectedClient || showNewClientForm ? "Wybierz innego" : "Wymuś nowego"}
                  </button>
                ) : null
              }
            >
              {matchedClient && !selectedClient && !showNewClientForm && !forceNewClient ? (
                <div className="quote-new-v2-matched-banner">
                  <div className="quote-new-v2-matched-icon"><I.check s={16} sw={2.4} /></div>
                  <div className="quote-new-v2-matched-body">
                    <div className="quote-new-v2-matched-title">Rozpoznano klienta: <strong>{matchedClient.name}</strong></div>
                    <div className="quote-new-v2-matched-text">Wycena zostanie dołączona do tego klienta</div>
                  </div>
                </div>
              ) : selectedClient ? (
                <SelectedClientCard client={selectedClient} />
              ) : showNewClientForm ? (
                <NewClientForm
                  name={name} street={street} postalCity={postalCity} phone={phone} email={email}
                  nameError={touched && !nameValid}
                  clientType={clientType} onClientType={setClientType}
                  nip={nip} onNip={setNip}
                  contactPerson={contactPerson} onContactPerson={setContactPerson}
                  nipError={nipError} nipLoading={nipLoading} onFetchNip={handleFetchNip}
                  onName={setName} onStreet={setStreet} onPostalCity={setPostalCity} onPhone={setPhone} onEmail={setEmail}
                />
              ) : (
                <ClientPicker
                  query={clientQuery} onQuery={setClientQuery}
                  searchResults={searchResults} frequent={frequentClients}
                  onPick={(rc) => applyClient(rc.client)}
                  onCreateNew={() => startNewClient(clientQuery.trim())}
                />
              )}
            </FormBox>

            {/* ─── Typy projektu (multi-select) ───────────────────────────── */}
            <FormBox
              title="Typy projektu"
              icon={<I.layers s={14} />}
              required
              span={8}
              tag={
                <span className="quote-new-v2-hint">
                  {selectedTypes.length > 1
                    ? `wybrano ${selectedTypes.length} — powstanie ${selectedTypes.length} powiązanych wycen`
                    : "możesz zaznaczyć wiele"}
                </span>
              }
            >
              <div className="quote-new-v2-type-grid">
                {activeProjectTypes.map((t) => {
                  const s = getProjectTypeStyle(activeProjectTypes, t.name);
                  const active = selectedTypes.includes(t.name);
                  return (
                    <button
                      type="button"
                      key={t._id}
                      className={`quote-new-v2-type${active ? " is-active" : ""}`}
                      style={active ? { background: s.bg, color: s.fg, borderColor: s.border } : undefined}
                      onClick={() => toggleProjectType(t.name)}
                      aria-pressed={active}
                    >
                      <span className="quote-new-v2-type-dot" style={{ background: s.fg }} />
                      <span>{t.name}</span>
                      {active && <span className="quote-new-v2-type-check"><I.check s={12} sw={2.6} /></span>}
                    </button>
                  );
                })}
              </div>
              {touched && !projectTypeValid && (
                <span className="fluent-field-error">Wybierz co najmniej jeden typ projektu.</span>
              )}

              {selectedTypes.length > 0 && (
                <div
                  style={{
                    marginTop: 16,
                    paddingTop: 14,
                    borderTop: "1px dashed var(--border-subtle)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 12,
                  }}
                >
                  {selectedTypes.length > 1 && (
                    <label className="fluent-field fluent-field-full">
                      <span className="fluent-field-label" style={{ fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <I.link s={12} /> Nazwa grupy / inwestycji (wspólna dla {selectedTypes.length} wycen)
                      </span>
                      <input
                        className="fluent-input"
                        type="text"
                        value={groupName}
                        onChange={(e) => setGroupName(e.target.value)}
                        placeholder={
                          investmentAddress.trim() ||
                          name.trim() ||
                          "np. Inwestycja przy ul. Polnej / Dom Kowalskiego"
                        }
                        style={{ borderLeft: "3px solid #58a6ff" }}
                      />
                      <span className="fluent-field-hint">
                        Jeśli zostawisz puste, nazwa grupy zostanie ustawiona automatycznie na podstawie adresu inwestycji lub nazwy klienta.
                      </span>
                    </label>
                  )}

                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <span className="fluent-field-label" style={{ fontWeight: 600 }}>
                      {selectedTypes.length > 1
                        ? "Tekst własny dla każdej wyceny"
                        : "Tekst własny (etykieta na Kanbanie i w szczegółach)"}
                    </span>
                    {selectedTypes.map((typeName) => {
                      const s = getProjectTypeStyle(activeProjectTypes, typeName);
                      return (
                        <div
                          key={typeName}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                            flexWrap: "wrap",
                          }}
                        >
                          {selectedTypes.length > 1 && (
                            <span
                              className="kanban-chip kanban-chip-type"
                              style={{
                                background: s.bg,
                                color: s.fg,
                                borderColor: s.border,
                                minWidth: 150,
                                justifyContent: "flex-start",
                              }}
                            >
                              <span className="kanban-chip-dot" style={{ background: s.fg }} />
                              {typeName}
                            </span>
                          )}
                          <input
                            className="fluent-input"
                            type="text"
                            value={customLabelsByType[typeName] ?? ""}
                            onChange={(e) =>
                              setCustomLabelsByType((prev) => ({
                                ...prev,
                                [typeName]: e.target.value,
                              }))
                            }
                            placeholder={`np. ${typeName} — opis / budynek`}
                            style={{
                              flex: 1,
                              minWidth: 200,
                              borderLeft: "3px solid var(--accent-primary)",
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </FormBox>

            {/* ─── Opiekun ────────────────────────────────────────────────── */}
            <FormBox title="Opiekun" icon={<I.user s={14} />} required span={4}>
              {assignableUsers.length > 0 ? (
                <div className="quote-new-v2-owner-chips">
                  {assignableUsers.map((u) => {
                    const label = u.name?.trim() || u.email?.trim() || "—";
                    const active = ownerId === u._id;
                    return (
                      <button
                        key={u._id as unknown as string}
                        type="button"
                        className={`quote-new-v2-owner-chip${active ? " is-active" : ""}`}
                        onClick={() => setOwnerId(u._id)}
                      >
                        <span className="kanban-card-owner-avatar">{ownerInitials(label)}</span>
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <span className="fluent-field-hint">Brak użytkowników z rolą admin lub sales.</span>
              )}
              {touched && !ownerValid && (
                <span className="fluent-field-error">Wybierz opiekuna.</span>
              )}
            </FormBox>

            {/* ─── Status ─────────────────────────────────────────────────── */}
            <FormBox title="Status początkowy" icon={<I.flag s={14} />} span={12}>
              <div className="quote-new-v2-status-row">
                {QUOTE_STATUSES.map((s, idx) => {
                  const color = QUOTE_STATUS_COLORS[s];
                  const active = status === s;
                  return (
                    <button
                      type="button"
                      key={s}
                      className={`quote-new-v2-status-step${active ? " is-active" : ""}`}
                      style={active ? { borderColor: color, boxShadow: `inset 0 0 0 1px ${color}` } : undefined}
                      onClick={() => setStatus(s)}
                    >
                      <span className="quote-new-v2-status-dot" style={{ background: color }} />
                      <span className="quote-new-v2-status-label">{s}</span>
                      <span className="quote-new-v2-status-idx">{idx + 1}</span>
                    </button>
                  );
                })}
              </div>
            </FormBox>

            {/* ─── Lokalizacja inwestycji ──────────────────────────────────── */}
            <FormBox title="Lokalizacja inwestycji" icon={<I.pin s={14} />} span={12} tag={<span className="quote-new-v2-hint">opcjonalnie</span>}>
              {apiKey ? (
                <APIProvider apiKey={apiKey}>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    <label className="fluent-field fluent-field-full">
                      <span className="fluent-field-label">Wpisz adres (autouzupełnianie Google Maps)</span>
                      <AdminAddressAutocompleteInput
                        value={investmentAddress}
                        onChangeText={setInvestmentAddress}
                        onSelect={(p) => {
                          setInvestmentAddress(p.address);
                          setInvestmentPlaceId(p.placeId);
                          setInvestmentLat(p.lat);
                          setInvestmentLng(p.lng);
                        }}
                      />
                    </label>
                    <label className="fluent-field fluent-field-full">
                      <span className="fluent-field-label">Notatki do lokalizacji</span>
                      <textarea
                        className="cfg-textarea"
                        value={investmentNotes}
                        onChange={(e) => setInvestmentNotes(e.target.value)}
                        placeholder="np. wjazd od ulicy Polnej, kod do bramy 1234..."
                        rows={2}
                      />
                    </label>
                  </div>
                </APIProvider>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <label className="fluent-field fluent-field-full">
                    <span className="fluent-field-label">Adres inwestycji</span>
                    <input
                      className="fluent-input"
                      type="text"
                      value={investmentAddress}
                      onChange={(e) => setInvestmentAddress(e.target.value)}
                      placeholder="np. ul. Słoneczna 5, Kraków"
                    />
                  </label>
                  <label className="fluent-field fluent-field-full">
                    <span className="fluent-field-label">Notatki do lokalizacji</span>
                    <textarea
                      className="cfg-textarea"
                      value={investmentNotes}
                      onChange={(e) => setInvestmentNotes(e.target.value)}
                      placeholder="np. wjazd od ulicy Polnej, kod do bramy 1234..."
                      rows={2}
                    />
                  </label>
                </div>
              )}
            </FormBox>

          </div>
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </main>
    </>
  );
}

// ─── FormBox ─────────────────────────────────────────────────────────────────

function FormBox({
  title, icon, required, span, tag, action, children,
}: {
  title: string;
  icon: React.ReactNode;
  required?: boolean;
  span: 4 | 6 | 8 | 12;
  tag?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className={`quote-detail-section quote-new-v2-cell quote-new-v2-cell-${span}`}>
      <header className="quote-detail-section-head">
        <div className="quote-detail-section-title">
          <span className="quote-detail-section-icon">{icon}</span>
          <span>{title}</span>
          {required && <span className="quote-new-v2-required">*</span>}
          {tag}
        </div>
        {action && <div className="quote-detail-section-action">{action}</div>}
      </header>
      <div className="quote-detail-section-body quote-new-v2-body">{children}</div>
    </section>
  );
}

// ─── Klient ───────────────────────────────────────────────────────────────────

function SelectedClientCard({ client }: { client: Client }) {
  const hasMeta = client.street || client.postalCity || client.phone || client.email || client.nip || client.contactPerson;
  return (
    <div className="quote-new-v2-selected">
      <div className="quote-new-v2-selected-avatar">
        {client.type === "business" ? "🏢" : ownerInitials(client.name)}
      </div>
      <div className="quote-new-v2-selected-body">
        <div className="quote-new-v2-selected-name">
          {client.name}
          {client.type === "business" && (
            <span style={{ fontSize: "11px", fontWeight: "normal", color: "var(--text-muted)", marginLeft: "6px" }}>
              (Firma)
            </span>
          )}
        </div>
        {hasMeta ? (
          <div className="quote-new-v2-selected-meta">
            {client.nip && <span><strong>NIP:</strong> {client.nip}</span>}
            {client.contactPerson && <span><strong>Osoba kont.:</strong> {client.contactPerson}</span>}
            {client.street && <span>{client.street}</span>}
            {client.postalCity && <span>{client.postalCity}</span>}
            {client.phone && <span className="quote-new-v2-selected-inline"><I.phone s={12} /> {client.phone}</span>}
            {client.email && <span className="quote-new-v2-selected-inline"><I.mail s={12} /> {client.email}</span>}
          </div>
        ) : (
          <div className="quote-new-v2-selected-meta quote-new-v2-selected-empty">Brak dodatkowych danych kontaktowych.</div>
        )}
      </div>
    </div>
  );
}

function ClientPicker({
  query, onQuery, searchResults, frequent, onPick, onCreateNew,
}: {
  query: string;
  onQuery: (v: string) => void;
  searchResults: RankedClient[];
  frequent: RankedClient[];
  onPick: (c: RankedClient) => void;
  onCreateNew: () => void;
}) {
  const trimmed = query.trim();
  return (
    <div className="quote-new-v2-picker">
      <div className="quote-new-v2-search">
        <I.search s={14} />
        <input
          type="text"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Szukaj klienta po nazwie, telefonie, e-mailu…"
          autoFocus
        />
        {query && (
          <button type="button" className="quote-new-v2-search-clear" onClick={() => onQuery("")} aria-label="Wyczyść">×</button>
        )}
      </div>

      {trimmed ? (
        <div className="quote-new-v2-results">
          {searchResults.length === 0 ? (
            <div className="quote-new-v2-empty">Brak klientów pasujących do „{trimmed}"</div>
          ) : (
            searchResults.map((entry) => (
              <button key={entry.client.id} type="button" className="quote-new-v2-result" onClick={() => onPick(entry)}>
                <span className="quote-new-v2-result-avatar">{ownerInitials(entry.client.name)}</span>
                <span className="quote-new-v2-result-body">
                  <span className="quote-new-v2-result-name">{entry.client.name}</span>
                  <span className="quote-new-v2-result-meta">
                    {[entry.client.postalCity, entry.client.phone, entry.client.email].filter(Boolean).join(" · ") || "—"}
                  </span>
                </span>
                {entry.count > 0 && <span className="quote-new-v2-result-badge">{entry.count}×</span>}
                <span className="quote-new-v2-result-add"><I.arrow s={14} sw={2.2} /></span>
              </button>
            ))
          )}
        </div>
      ) : frequent.length > 0 ? (
        <>
          <div className="quote-new-v2-sublabel">
            <span>Najczęściej wybierani</span>
            <span className="quote-new-v2-sublabel-hint">kliknij, aby wybrać</span>
          </div>
          <div className="quote-new-v2-freq-grid">
            {frequent.map((entry) => (
              <button key={entry.client.id} type="button" className="quote-new-v2-freq" onClick={() => onPick(entry)}>
                <span className="quote-new-v2-freq-avatar">{ownerInitials(entry.client.name)}</span>
                <span className="quote-new-v2-freq-body">
                  <span className="quote-new-v2-freq-name">{entry.client.name}</span>
                  <span className="quote-new-v2-freq-meta">{entry.client.postalCity || entry.client.phone || entry.client.email || "—"}</span>
                </span>
                {entry.count > 0 && <span className="quote-new-v2-freq-badge">{entry.count}</span>}
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="quote-new-v2-empty">Brak zapisanych klientów. Dodaj pierwszego poniżej.</div>
      )}

      <button type="button" className="quote-new-v2-create" onClick={onCreateNew}>
        <I.plus s={14} sw={2.2} />
        <span>{trimmed ? `Dodaj nowego klienta „${trimmed}"` : "Dodaj nowego klienta"}</span>
      </button>
    </div>
  );
}

function NewClientForm({
  name, street, postalCity, phone, email, nameError,
  clientType, onClientType, nip, onNip, contactPerson, onContactPerson,
  nipError, nipLoading, onFetchNip,
  onName, onStreet, onPostalCity, onPhone, onEmail,
}: {
  name: string; street: string; postalCity: string; phone: string; email: string;
  nameError: boolean;
  clientType: "individual" | "business";
  onClientType: (v: "individual" | "business") => void;
  nip: string;
  onNip: (v: string) => void;
  contactPerson: string;
  onContactPerson: (v: string) => void;
  nipError: string | null;
  nipLoading: boolean;
  onFetchNip: () => void;
  onName: (v: string) => void; onStreet: (v: string) => void; onPostalCity: (v: string) => void;
  onPhone: (v: string) => void; onEmail: (v: string) => void;
}) {
  const isBusiness = clientType === "business";
  const nipValid = clientType === "individual" || nip.replace(/\D/g, "").length === 10;

  return (
    <div className="quote-new-v2-newclient">
      <div style={{ marginBottom: "16px" }}>
        <span className="fluent-field-label" style={{ display: "block", marginBottom: "6px" }}>Typ klienta</span>
        <div style={{ display: "flex", gap: "8px" }}>
          <button
            type="button"
            className={`fluent-btn ${clientType === "individual" ? "fluent-btn-primary" : "fluent-btn-ghost"}`}
            onClick={() => {
              onClientType("individual");
              onName("");
              onStreet("");
              onPostalCity("");
              onNip("");
            }}
            style={{ padding: "6px 14px", fontSize: "13px" }}
          >
            Osoba prywatna
          </button>
          <button
            type="button"
            className={`fluent-btn ${clientType === "business" ? "fluent-btn-primary" : "fluent-btn-ghost"}`}
            onClick={() => {
              onClientType("business");
              onName("");
              onStreet("");
              onPostalCity("");
              onNip("");
            }}
            style={{ padding: "6px 14px", fontSize: "13px" }}
          >
            Firma
          </button>
        </div>
      </div>

      <div className="quote-new-v2-newclient-grid">
        {isBusiness && (
          <label className="fluent-field fluent-field-full">
            <span className="fluent-field-label">NIP <span className="fluent-field-required">*</span></span>
            <div style={{ display: "flex", gap: "8px" }}>
              <input
                className="fluent-input"
                type="text"
                value={nip}
                onChange={(e) => onNip(e.target.value)}
                placeholder="np. 1234567890"
                maxLength={15}
                style={{ flex: 1 }}
              />
              <button
                type="button"
                className="fluent-btn"
                onClick={onFetchNip}
                disabled={nip.replace(/\D/g, "").length !== 10 || nipLoading}
                style={{ whiteSpace: "nowrap", padding: "0 12px", border: "1px solid var(--border)" }}
              >
                {nipLoading ? "Pobieranie..." : "Pobierz dane"}
              </button>
            </div>
            {nipError && <span className="fluent-field-error" style={{ display: "block", marginTop: "4px" }}>{nipError}</span>}
            {!nipValid && <span className="fluent-field-error" style={{ display: "block", marginTop: "4px" }}>Podaj poprawny 10-cyfrowy NIP.</span>}
          </label>
        )}

        <label className="fluent-field fluent-field-full">
          <span className="fluent-field-label">
            {isBusiness ? "Nazwa firmy" : "Nazwa / imię i nazwisko"}{" "}
            <span className="fluent-field-required">*</span>
          </span>
          <input
            className="fluent-input"
            type="text"
            value={name}
            onChange={(e) => onName(e.target.value)}
            placeholder={isBusiness ? "np. ProBud Inwestycje" : "np. Jan Kowalski"}
            autoFocus
          />
          {nameError && <span className="fluent-field-error">Podaj nazwę lub firmę.</span>}
        </label>

        {isBusiness && (
          <label className="fluent-field fluent-field-full">
            <span className="fluent-field-label">Osoba kontaktowa</span>
            <input
              className="fluent-input"
              type="text"
              value={contactPerson}
              onChange={(e) => onContactPerson(e.target.value)}
              placeholder="np. Jan Kowalski"
            />
          </label>
        )}

        <label className="fluent-field">
          <span className="fluent-field-label">Ulica</span>
          <input className="fluent-input" type="text" value={street} onChange={(e) => onStreet(e.target.value)} placeholder="np. ul. Kwiatowa 12" />
        </label>
        <label className="fluent-field">
          <span className="fluent-field-label">Kod, miasto</span>
          <input className="fluent-input" type="text" value={postalCity} onChange={(e) => onPostalCity(e.target.value)} placeholder="np. 00-001 Warszawa" />
        </label>
        <label className="fluent-field">
          <span className="fluent-field-label">Telefon</span>
          <input className="fluent-input" type="tel" value={phone} onChange={(e) => onPhone(e.target.value)} placeholder="np. +48 600 000 000" />
        </label>
        <label className="fluent-field">
          <span className="fluent-field-label">E-mail</span>
          <input className="fluent-input" type="email" value={email} onChange={(e) => onEmail(e.target.value)} placeholder="np. kontakt@firma.pl" />
        </label>
      </div>
    </div>
  );
}

function AdminAddressAutocompleteInput({
  value,
  onChangeText,
  onSelect,
}: {
  value: string;
  onChangeText: (text: string) => void;
  onSelect: (p: {
    address: string;
    placeId?: string;
    lat?: number;
    lng?: number;
  }) => void;
}) {
  const places = useMapsLibrary("places");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!places || !inputRef.current) return;
    const ac = new places.Autocomplete(inputRef.current, {
      fields: ["place_id", "formatted_address", "geometry", "name"],
      types: ["geocode"],
    });
    const listener = ac.addListener("place_changed", () => {
      const place = ac.getPlace();
      const loc = place.geometry?.location;
      onSelect({
        address: place.formatted_address || place.name || "",
        placeId: place.place_id,
        lat: loc?.lat(),
        lng: loc?.lng(),
      });
    });
    return () => {
      listener.remove();
    };
  }, [places, onSelect]);

  return (
    <input
      ref={inputRef}
      type="text"
      value={value}
      onChange={(e) => onChangeText(e.target.value)}
      placeholder="Wpisz adres inwestycji, np. Słoneczna 5, Kraków"
      className="fluent-input"
      autoComplete="off"
    />
  );
}
