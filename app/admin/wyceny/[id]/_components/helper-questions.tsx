"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { hexToTypeStyle } from "../../../_lib/quotes";

type AnswerType = "text" | "boolean" | "number";

type Question = {
  _id: Id<"questionListItems">;
  text: string;
  answerType: AnswerType;
  units?: string[];
  isRequired: boolean;
  order: number;
};

type Group = {
  list: {
    _id: Id<"questionLists">;
    name: string;
    color: string;
    description?: string;
  };
  questions: Question[];
};

type ActiveListOption = {
  _id: Id<"questionLists">;
  name: string;
  color: string;
  description?: string;
  activeQuestionsCount: number;
};

type Answer = {
  _id?: Id<"quoteQuestionAnswers">;
  textValue?: string;
  booleanValue?: boolean;
  numberValue?: number;
  numberUnit?: string;
};

const DEBOUNCE_MS = 600;

function AnswerInput({
  question,
  answer,
  onChange,
  fluid = false,
  disabled = false,
}: {
  question: Question;
  answer: Answer | undefined;
  onChange: (next: Answer) => void;
  fluid?: boolean;
  disabled?: boolean;
}) {
  if (question.answerType === "text") {
    return (
      <input
        type="text"
        value={answer?.textValue ?? ""}
        onChange={(e) => onChange({ ...answer, textValue: e.target.value })}
        placeholder="Wpisz odpowiedź…"
        disabled={disabled}
        style={{
          width: fluid ? 380 : 220,
          maxWidth: fluid ? "100%" : undefined,
          background: "var(--bg-base)",
          border: "1px solid var(--border-subtle)",
          color: "var(--text-primary)",
          borderRadius: 6,
          padding: "5px 10px",
          fontSize: 13,
          outline: "none",
          fontFamily: "inherit",
          opacity: disabled ? 0.6 : 1,
        }}
      />
    );
  }

  if (question.answerType === "boolean") {
    const val = answer?.booleanValue;
    return (
      <div style={{ display: "flex", gap: 6 }}>
        {([
          { v: true, label: "TAK" },
          { v: false, label: "NIE" },
        ] as const).map((opt) => {
          const active = val === opt.v;
          return (
            <button
              key={opt.label}
              type="button"
              disabled={disabled}
              onClick={() =>
                onChange({
                  ...answer,
                  booleanValue: active ? undefined : opt.v,
                })
              }
              style={{
                padding: "5px 14px",
                fontSize: 12,
                fontWeight: 600,
                letterSpacing: 0.4,
                borderRadius: 6,
                cursor: disabled ? "not-allowed" : "pointer",
                opacity: disabled ? 0.6 : 1,
                border: active
                  ? opt.v
                    ? "1px solid rgba(63,185,80,0.6)"
                    : "1px solid rgba(248,81,73,0.6)"
                  : "1px solid var(--border-subtle)",
                background: active
                  ? opt.v
                    ? "rgba(63,185,80,0.15)"
                    : "rgba(248,81,73,0.15)"
                  : "transparent",
                color: active
                  ? opt.v
                    ? "#56d364"
                    : "#ffb4af"
                  : "var(--text-secondary)",
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  // number
  const units = question.units ?? [];
  const selectedUnit = answer?.numberUnit ?? (units.length === 1 ? units[0] : "");
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
      <input
        type="number"
        step="any"
        value={answer?.numberValue === undefined ? "" : String(answer.numberValue)}
        disabled={disabled}
        onChange={(e) => {
          const raw = e.target.value;
          const num = raw === "" ? undefined : Number(raw);
          onChange({
            ...answer,
            numberValue: num !== undefined && Number.isNaN(num) ? undefined : num,
            numberUnit:
              num === undefined
                ? undefined
                : answer?.numberUnit ?? (units.length === 1 ? units[0] : undefined),
          });
        }}
        placeholder="0"
        style={{
          width: fluid ? 140 : 110,
          background: "var(--bg-base)",
          border: "1px solid var(--border-subtle)",
          color: "var(--text-primary)",
          borderRadius: 6,
          padding: "5px 10px",
          fontSize: 13,
          outline: "none",
          fontFamily: "inherit",
          opacity: disabled ? 0.6 : 1,
        }}
      />
      {units.length === 1 && (
        <span style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 500 }}>
          {units[0]}
        </span>
      )}
      {units.length > 1 && (
        <select
          value={selectedUnit}
          disabled={disabled}
          onChange={(e) =>
            onChange({
              ...answer,
              numberUnit: e.target.value || undefined,
            })
          }
          style={{
            background: "var(--bg-base)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-primary)",
            borderRadius: 6,
            padding: "5px 8px",
            fontSize: 12,
            outline: "none",
            fontFamily: "inherit",
          }}
        >
          <option value="">— jedn. —</option>
          {units.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

function answerIsEmpty(answerType: AnswerType, a: Answer | undefined): boolean {
  if (!a) return true;
  if (answerType === "text") return !a.textValue || a.textValue.trim().length === 0;
  if (answerType === "boolean") return a.booleanValue === undefined;
  return a.numberValue === undefined;
}

export function countAnsweredQuestions(
  groups: ReadonlyArray<{ questions: ReadonlyArray<{ _id: unknown; answerType: AnswerType; isRequired: boolean }> }>,
  answers: Record<string, Answer | undefined>,
): { answered: number; total: number; requiredMissing: number } {
  let answered = 0;
  let total = 0;
  let requiredMissing = 0;
  for (const g of groups) {
    for (const q of g.questions) {
      total++;
      const a = answers[q._id as string];
      const empty = answerIsEmpty(q.answerType, a);
      if (!empty) {
        answered++;
      } else if (q.isRequired) {
        requiredMissing++;
      }
    }
  }
  return { answered, total, requiredMissing };
}

function useHelperQuestions(quoteId: Id<"quotes">) {
  const data = useQuery(api.quoteQuestionAnswers.listByQuote, { quoteId });
  const upsert = useMutation(api.quoteQuestionAnswers.upsert);

  const [edits, setEdits] = useState<Record<string, Answer>>({});
  const timersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const lastSentRef = useRef<Record<string, string>>({});

  const drafts = useMemo<Record<string, Answer>>(() => {
    const serverAnswers = (data?.answers ?? {}) as Record<string, Answer>;
    return { ...serverAnswers, ...edits };
  }, [data, edits]);

  const flush = useCallback(
    (question: Question, answer: Answer) => {
      const key = question._id as unknown as string;
      const payload: Parameters<typeof upsert>[0] = {
        quoteId,
        questionId: question._id,
        answerType: question.answerType,
        textValue:
          question.answerType === "text"
            ? answer.textValue?.trim() || undefined
            : undefined,
        booleanValue:
          question.answerType === "boolean" ? answer.booleanValue : undefined,
        numberValue:
          question.answerType === "number" ? answer.numberValue : undefined,
        numberUnit:
          question.answerType === "number" ? answer.numberUnit : undefined,
      };
      const sig = JSON.stringify(payload);
      if (lastSentRef.current[key] === sig) return;
      lastSentRef.current[key] = sig;
      void upsert(payload);
    },
    [quoteId, upsert],
  );

  function handleChange(question: Question, next: Answer) {
    const key = question._id as unknown as string;
    setEdits((prev) => ({ ...prev, [key]: next }));
    const existing = timersRef.current[key];
    if (existing) clearTimeout(existing);
    timersRef.current[key] = setTimeout(() => {
      flush(question, next);
    }, DEBOUNCE_MS);
  }

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const t of Object.values(timers)) clearTimeout(t);
    };
  }, []);

  return { data, drafts, handleChange };
}

const CARD_STYLE: CSSProperties = {
  background: "var(--bg-surface)",
  border: "1px solid var(--border-subtle)",
  borderRadius: 10,
};

function ListPickerDropdown({
  availableLists,
  attachedIds,
  onToggle,
}: {
  availableLists: ActiveListOption[];
  attachedIds: Set<string>;
  onToggle: (listId: Id<"questionLists">, currentlyAttached: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("mousedown", onClick);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="fluent-btn fluent-btn-ghost"
        style={{
          fontSize: 12,
          padding: "5px 12px",
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          border: "1px solid var(--border-subtle)",
        }}
      >
        <span>+ Wybierz listy pytań</span>
      </button>

      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            left: 0,
            minWidth: 290,
            maxWidth: 360,
            background: "var(--bg-surface)",
            border: "1px solid var(--border-default)",
            borderRadius: 8,
            boxShadow: "0 12px 32px rgba(0,0,0,0.45)",
            padding: 8,
            zIndex: 40,
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)", padding: "4px 6px" }}>
            Dostępne listy pytań
          </div>
          {availableLists.length === 0 ? (
            <div style={{ fontSize: 12, color: "var(--text-muted)", padding: "8px 6px" }}>
              Brak aktywnych list.{" "}
              <Link href="/admin/konfiguracje?tab=listy-pytan" style={{ color: "var(--tone-info)", textDecoration: "underline" }}>
                Utwórz w Konfiguracjach
              </Link>
            </div>
          ) : (
            availableLists.map((l) => {
              const checked = attachedIds.has(l._id as unknown as string);
              return (
                <button
                  key={l._id}
                  type="button"
                  onClick={() => onToggle(l._id, checked)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "7px 8px",
                    borderRadius: 6,
                    border: "none",
                    background: checked ? "rgba(59,130,246,0.12)" : "transparent",
                    color: "var(--text-primary)",
                    cursor: "pointer",
                    textAlign: "left",
                    width: "100%",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    readOnly
                    style={{ pointerEvents: "none" }}
                  />
                  <span
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: "50%",
                      background: l.color,
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ flex: 1, fontSize: 12.5, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {l.name}
                  </span>
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    {l.activeQuestionsCount}
                  </span>
                </button>
              );
            })
          )}
          <div style={{ borderTop: "1px solid var(--border-subtle)", marginTop: 4, paddingTop: 6, paddingLeft: 6 }}>
            <Link
              href="/admin/konfiguracje?tab=listy-pytan"
              style={{ fontSize: 11, color: "var(--tone-info)", textDecoration: "none" }}
            >
              Zarządzaj listami w Konfiguracjach →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Pełny widok zakładki „Pytania” — wybór jednej lub wielu list pytań oraz uzupełnianie odpowiedzi.
 */
export function HelperQuestionsView({
  quoteId,
  archived = false,
}: {
  quoteId: Id<"quotes">;
  archived?: boolean;
  onGoToDetails?: () => void;
}) {
  const { data, drafts, handleChange } = useHelperQuestions(quoteId);
  const availableLists = (useQuery(api.questionLists.listActive) ?? []) as ActiveListOption[];
  const attachList = useMutation(api.quoteQuestionAnswers.attachList);
  const detachList = useMutation(api.quoteQuestionAnswers.detachList);

  async function handleToggleList(listId: Id<"questionLists">, currentlyAttached: boolean) {
    if (archived) return;
    try {
      if (currentlyAttached) {
        await detachList({ quoteId, listId });
      } else {
        await attachList({ quoteId, listId });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Nie udało się zaktualizować list pytań");
    }
  }

  if (data === undefined) {
    return (
      <div style={{ ...CARD_STYLE, padding: 32, color: "var(--text-muted)", fontSize: 13 }}>
        Ładowanie pytań…
      </div>
    );
  }

  const groups = data.groups as Group[];
  const attachedIds = new Set(
    ((data.attachedListIds ?? []) as Id<"questionLists">[]).map((id) => id as unknown as string),
  );

  // Stan pusty: brak przypiętych list pytań do tej wyceny
  if (groups.length === 0) {
    return (
      <div
        style={{
          ...CARD_STYLE,
          padding: "36px 28px",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
          gap: 14,
          width: "100%",
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text-primary)" }}>
          Wybierz listy pytań do tej wyceny
        </div>
        <div style={{ fontSize: 13, color: "var(--text-muted)", maxWidth: 520, lineHeight: 1.5 }}>
          Możesz przypiąć jedną lub kilka list pytań. Kliknij wybraną listę poniżej, aby dodać ją do tej wyceny.
        </div>

        {availableLists.length === 0 ? (
          <div style={{ marginTop: 8, display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
            <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
              Nie masz jeszcze żadnych aktywnych list pytań w systemie.
            </div>
            <Link
              href="/admin/konfiguracje?tab=listy-pytan"
              className="fluent-btn fluent-btn-primary"
            >
              Przejdź do Konfiguracji i utwórz listę pytań
            </Link>
          </div>
        ) : (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "center",
              gap: 10,
              marginTop: 6,
              maxWidth: 720,
            }}
          >
            {availableLists.map((l) => {
              const s = hexToTypeStyle(l.color);
              return (
                <button
                  key={l._id}
                  type="button"
                  disabled={archived}
                  onClick={() => void handleToggleList(l._id, false)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "9px 14px",
                    borderRadius: 8,
                    border: `1px solid ${s.border}`,
                    background: s.bg,
                    color: s.fg,
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: archived ? "not-allowed" : "pointer",
                    opacity: archived ? 0.5 : 1,
                    transition: "transform 0.12s ease",
                  }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: s.fg }} />
                  <span>+ {l.name}</span>
                  <span style={{ fontSize: 11, opacity: 0.8 }}>
                    ({l.activeQuestionsCount})
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const { answered, total, requiredMissing } = countAnsweredQuestions(groups, drafts);
  const progressPct = total > 0 ? Math.round((answered / total) * 100) : 0;
  const progressColor = requiredMissing > 0 ? "#f59e0b" : "#10b981";

  return (
    <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 16, paddingBottom: 32 }}>
      {/* Pasek podsumowania + selektor list */}
      <div
        style={{
          ...CARD_STYLE,
          position: "sticky",
          top: 0,
          zIndex: 5,
          padding: "14px 20px",
          display: "flex",
          flexDirection: "column",
          gap: 10,
          boxShadow: "0 6px 18px rgba(0,0,0,0.25)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text-primary)" }}>
            Pytania pomocnicze
          </div>

          {!archived && (
            <ListPickerDropdown
              availableLists={availableLists}
              attachedIds={attachedIds}
              onToggle={(id, attached) => void handleToggleList(id, attached)}
            />
          )}

          <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
            Uzupełniono{" "}
            <strong style={{ color: "var(--text-primary)" }}>
              {answered} / {total}
            </strong>{" "}
            ({progressPct}%)
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {groups.map((g) => {
              const s = hexToTypeStyle(g.list.color);
              const st = countAnsweredQuestions([g], drafts);
              return (
                <span
                  key={g.list._id}
                  className="kanban-chip kanban-chip-type"
                  style={{ background: s.bg, color: s.fg, borderColor: s.border }}
                >
                  <span className="kanban-chip-dot" style={{ background: s.fg }} />
                  {g.list.name} · {st.answered}/{st.total}
                </span>
              );
            })}
          </div>

          <div style={{ marginLeft: "auto" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12,
                fontWeight: 600,
                padding: "4px 10px",
                borderRadius: 999,
                background: requiredMissing > 0 ? "rgba(251,191,36,0.14)" : "rgba(16,185,129,0.14)",
                color: requiredMissing > 0 ? "var(--tone-warning)" : "var(--tone-success)",
                border: `1px solid ${requiredMissing > 0 ? "rgba(251,191,36,0.35)" : "rgba(16,185,129,0.35)"}`,
              }}
            >
              {requiredMissing > 0
                ? `⚠ Brakuje ${requiredMissing} ${requiredMissing === 1 ? "wymaganej odpowiedzi" : "wymaganych odpowiedzi"}`
                : "✓ Wszystkie wymagane uzupełnione"}
            </span>
          </div>
        </div>

        <div style={{ height: 6, borderRadius: 999, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
          <div
            style={{
              width: `${progressPct}%`,
              height: "100%",
              background: progressColor,
              transition: "width 0.25s ease",
            }}
          />
        </div>
      </div>

      {/* Karty wybranych list pytań */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 16,
          width: "100%",
        }}
      >
        {groups.map((g) => {
          const s = hexToTypeStyle(g.list.color);
          const st = countAnsweredQuestions([g], drafts);
          return (
            <div
              key={g.list._id}
              style={{
                ...CARD_STYLE,
                borderTop: `3px solid ${s.fg}`,
                padding: "20px 24px",
                display: "flex",
                flexDirection: "column",
                gap: 12,
                width: "100%",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  paddingBottom: 12,
                  borderBottom: "1px solid var(--border-subtle)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span
                    className="kanban-chip kanban-chip-type"
                    style={{ background: s.bg, color: s.fg, borderColor: s.border }}
                  >
                    <span className="kanban-chip-dot" style={{ background: s.fg }} />
                    {g.list.name}
                  </span>
                  {g.list.description && (
                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      {g.list.description}
                    </span>
                  )}
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    {st.answered}/{st.total} uzupełnionych
                  </span>
                  {!archived && (
                    <button
                      type="button"
                      onClick={() => void handleToggleList(g.list._id, true)}
                      title="Odepnij listę od wyceny"
                      style={{
                        background: "transparent",
                        border: "1px solid var(--border-subtle)",
                        borderRadius: 6,
                        color: "var(--text-muted)",
                        fontSize: 11,
                        padding: "3px 8px",
                        cursor: "pointer",
                      }}
                    >
                      Odepnij
                    </button>
                  )}
                </div>
              </div>

              {g.questions.length === 0 ? (
                <div style={{ fontSize: 12.5, color: "var(--text-muted)", padding: "8px 0" }}>
                  Ta lista nie ma aktywnych pytań.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {g.questions.map((q, idx) => {
                    const key = q._id as unknown as string;
                    const draft = drafts[key];
                    const empty = answerIsEmpty(q.answerType, draft);
                    return (
                      <div
                        key={q._id}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "minmax(0, 1fr) auto",
                          alignItems: "center",
                          gap: 20,
                          padding: "12px 16px",
                          borderRadius: 8,
                          background: empty ? "var(--overlay-subtle)" : "rgba(16,185,129,0.05)",
                          border: `1px solid ${
                            q.isRequired && empty ? "rgba(251,191,36,0.3)" : "rgba(255,255,255,0.06)"
                          }`,
                        }}
                      >
                        <div
                          style={{
                            fontSize: 14,
                            color: "var(--text-primary)",
                            lineHeight: 1.45,
                            display: "flex",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: 8,
                          }}
                        >
                          <span style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600, minWidth: 22 }}>
                            {idx + 1}.
                          </span>
                          {!empty && <span style={{ color: "var(--tone-success)", fontWeight: 700 }}>✓</span>}
                          <span>{q.text}</span>
                          {q.isRequired && empty && (
                            <span style={{ fontSize: 11, color: "var(--tone-warning)", whiteSpace: "nowrap" }}>
                              ⚠ wymagane
                            </span>
                          )}
                        </div>
                        <div style={{ display: "flex", justifyContent: "flex-end", minWidth: 0 }}>
                          <AnswerInput
                            question={q}
                            answer={draft}
                            fluid
                            disabled={archived}
                            onChange={(next) => handleChange(q, next)}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
