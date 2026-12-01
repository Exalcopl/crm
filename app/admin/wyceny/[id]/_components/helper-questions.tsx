"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { hexToTypeStyle } from "../../../_lib/quotes";

type AnswerType = "text" | "boolean" | "number";

type Question = {
  _id: Id<"projectTypeQuestions">;
  text: string;
  answerType: AnswerType;
  units?: string[];
  isRequired: boolean;
  order: number;
};

type Group = {
  projectType: {
    _id: Id<"projectTypes">;
    name: string;
    color: string;
    categoryCode: string;
  };
  questions: Question[];
};

type Answer = {
  _id?: Id<"quoteAnswers">;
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
}: {
  question: Question;
  answer: Answer | undefined;
  onChange: (next: Answer) => void;
}) {
  if (question.answerType === "text") {
    return (
      <input
        type="text"
        value={answer?.textValue ?? ""}
        onChange={(e) => onChange({ ...answer, textValue: e.target.value })}
        placeholder="Wpisz odpowiedź…"
        style={{
          width: 220,
          background: "var(--bg-base)",
          border: "1px solid var(--border-subtle)",
          color: "var(--text-primary)",
          borderRadius: 6,
          padding: "5px 10px",
          fontSize: 13,
          outline: "none",
          fontFamily: "inherit",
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
                cursor: "pointer",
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
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "stretch" }}>
      <input
        type="number"
        inputMode="decimal"
        value={answer?.numberValue ?? ""}
        onChange={(e) => {
          const raw = e.target.value;
          const num = raw === "" ? undefined : Number(raw);
          onChange({
            ...answer,
            numberValue: Number.isFinite(num) ? num : undefined,
          });
        }}
        placeholder="0"
        style={{
          width: 120,
          background: "var(--bg-base)",
          border: "1px solid var(--border-subtle)",
          color: "var(--text-primary)",
          borderRadius: 6,
          padding: "6px 10px",
          fontSize: 13,
          outline: "none",
        }}
      />
      {units.length === 1 ? (
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            padding: "0 10px",
            border: "1px solid var(--border-subtle)",
            borderRadius: 6,
            color: "var(--text-secondary)",
            background: "var(--bg-base)",
            fontSize: 12,
          }}
        >
          {units[0]}
        </span>
      ) : units.length > 1 ? (
        <select
          value={answer?.numberUnit ?? ""}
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
            padding: "6px 8px",
            fontSize: 13,
            outline: "none",
          }}
        >
          <option value="">jedn.</option>
          {units.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

function answerIsEmpty(answerType: AnswerType, a: Answer | undefined) {
  if (!a) return true;
  if (answerType === "text") return !a.textValue || a.textValue.trim() === "";
  if (answerType === "boolean") return a.booleanValue === undefined;
  if (answerType === "number")
    return a.numberValue === undefined || Number.isNaN(a.numberValue);
  return true;
}

export function countAnsweredQuestions(
  groups: Group[],
  answers: Record<string, Answer>
): { answered: number; total: number; requiredMissing: number } {
  let total = 0;
  let answered = 0;
  let requiredMissing = 0;
  for (const g of groups) {
    for (const q of g.questions) {
      total++;
      const a = answers[q._id as unknown as string];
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
  const data = useQuery(api.quoteAnswers.listByQuote, { quoteId });
  const upsert = useMutation(api.quoteAnswers.upsert);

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

export function HelperQuestionsSection({
  quoteId,
}: {
  quoteId: Id<"quotes">;
}) {
  const { data, drafts, handleChange } = useHelperQuestions(quoteId);

  if (data === undefined) {
    return (
      <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Ładowanie pytań…</div>
    );
  }

  const groups = data.groups as Group[];
  if (groups.length === 0) {
    return (
      <div style={{ color: "var(--text-muted)", fontSize: 13 }}>
        Brak pytań pomocniczych — typy projektów tej wyceny nie mają zdefiniowanych pytań.
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {groups.map((g) => {
        const s = hexToTypeStyle(g.projectType.color);
        return (
          <div key={g.projectType._id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                borderBottom: `1px solid ${s.border}`,
                paddingBottom: 6,
              }}
            >
              <span
                className="kanban-chip kanban-chip-type"
                style={{
                  background: s.bg,
                  color: s.fg,
                  borderColor: s.border,
                }}
              >
                <span className="kanban-chip-dot" style={{ background: s.fg }} />
                {g.projectType.name}
              </span>
              <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                {g.questions.length} {g.questions.length === 1 ? "pytanie" : "pytań"}
              </span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {g.questions.map((q) => {
                const key = q._id as unknown as string;
                const draft = drafts[key];
                const empty = answerIsEmpty(q.answerType, draft);
                return (
                  <div
                    key={q._id}
                    style={{
                      display: "flex",
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ fontSize: 13, color: "var(--text-primary)", flex: 1, minWidth: 120 }}>
                      {q.text}
                      {q.isRequired && empty && (
                        <span
                          style={{
                            marginLeft: 6,
                            fontSize: 11,
                            color: "#fbbf24",
                            whiteSpace: "nowrap",
                          }}
                        >
                          ⚠ wymagane
                        </span>
                      )}
                    </div>
                    <AnswerInput
                      question={q}
                      answer={draft}
                      onChange={(next) => handleChange(q, next)}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function HelperQuestionsView({
  quoteId,
  onGoToDetails,
}: {
  quoteId: Id<"quotes">;
  onGoToDetails?: () => void;
}) {
  const { data, drafts, handleChange } = useHelperQuestions(quoteId);

  if (data === undefined) {
    return (
      <div style={{ maxWidth: 960, margin: "0 auto", padding: "24px 16px", color: "var(--text-muted)", fontSize: 13 }}>
        Ładowanie pytań pomocniczych…
      </div>
    );
  }

  const groups = data.groups as Group[];
  if (groups.length === 0) {
    return (
      <div
        style={{
          maxWidth: 680,
          margin: "24px auto",
          padding: 28,
          borderRadius: 12,
          border: "1px solid var(--border-subtle)",
          background: "var(--bg-surface, #161b22)",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: 12,
        }}
      >
        <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text-primary)" }}>
          Brak pytań pomocniczych dla tej wyceny
        </div>
        <div style={{ fontSize: 13, color: "var(--text-muted)", lineHeight: 1.5 }}>
          Wybrany typ projektu nie ma zdefiniowanych pytań pomocniczych lub wycena nie ma jeszcze przypisanego typu projektu.
        </div>
        {onGoToDetails && (
          <button
            type="button"
            className="fluent-btn fluent-btn-primary"
            onClick={onGoToDetails}
            style={{ marginTop: 4 }}
          >
            Przejdź do Szczegółów (wybierz typ projektu)
          </button>
        )}
      </div>
    );
  }

  const { answered, total, requiredMissing } = countAnsweredQuestions(groups, drafts);
  const progressPct = total > 0 ? Math.round((answered / total) * 100) : 0;

  return (
    <div style={{ maxWidth: 960, margin: "0 auto", padding: "8px 0 32px", display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Nagłówek + pasek postępu */}
      <div
        style={{
          padding: "16px 20px",
          borderRadius: 12,
          border: "1px solid var(--border-subtle)",
          background: "var(--bg-surface, #161b22)",
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text-primary)" }}>
              Pytania pomocnicze
            </div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
              Uzupełniono <strong style={{ color: "var(--text-primary)" }}>{answered}</strong> z{" "}
              <strong style={{ color: "var(--text-primary)" }}>{total}</strong> pytań ({progressPct}%)
            </div>
          </div>
          <div>
            {requiredMissing > 0 ? (
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                  fontWeight: 600,
                  padding: "4px 10px",
                  borderRadius: 999,
                  background: "rgba(251, 191, 36, 0.14)",
                  color: "#fbbf24",
                  border: "1px solid rgba(251, 191, 36, 0.35)",
                }}
              >
                ⚠ Brakuje {requiredMissing} {requiredMissing === 1 ? "wymaganej odpowiedzi" : "wymaganych odpowiedzi"}
              </span>
            ) : (
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                  fontWeight: 600,
                  padding: "4px 10px",
                  borderRadius: 999,
                  background: "rgba(16, 185, 129, 0.14)",
                  color: "#34d399",
                  border: "1px solid rgba(16, 185, 129, 0.35)",
                }}
              >
                ✓ Wszystkie wymagane uzupełnione
              </span>
            )}
          </div>
        </div>
        <div
          style={{
            height: 6,
            borderRadius: 999,
            background: "rgba(255,255,255,0.08)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              width: `${progressPct}%`,
              height: "100%",
              background: requiredMissing > 0 ? "#f59e0b" : "#10b981",
              transition: "width 0.25s ease",
            }}
          />
        </div>
      </div>

      {/* Karty wg typu projektu */}
      {groups.map((g) => {
        const s = hexToTypeStyle(g.projectType.color);
        const groupStats = countAnsweredQuestions([g], drafts);
        return (
          <div
            key={g.projectType._id}
            style={{
              padding: "16px 20px",
              borderRadius: 12,
              border: "1px solid var(--border-subtle)",
              background: "var(--bg-surface, #161b22)",
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                borderBottom: `1px solid ${s.border}`,
                paddingBottom: 10,
                gap: 8,
              }}
            >
              <span
                className="kanban-chip kanban-chip-type"
                style={{
                  background: s.bg,
                  color: s.fg,
                  borderColor: s.border,
                }}
              >
                <span className="kanban-chip-dot" style={{ background: s.fg }} />
                {g.projectType.name}
              </span>
              <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                {groupStats.answered}/{groupStats.total} uzupełnionych
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {g.questions.map((q) => {
                const key = q._id as unknown as string;
                const draft = drafts[key];
                const empty = answerIsEmpty(q.answerType, draft);
                return (
                  <div
                    key={q._id}
                    style={{
                      display: "flex",
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 16,
                      padding: "10px 12px",
                      borderRadius: 8,
                      background: "rgba(255,255,255,0.02)",
                      border: "1px solid rgba(255,255,255,0.06)",
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ fontSize: 13.5, color: "var(--text-primary)", flex: 1, minWidth: 220 }}>
                      {q.text}
                      {q.isRequired && empty && (
                        <span
                          style={{
                            marginLeft: 8,
                            fontSize: 11,
                            color: "#fbbf24",
                            whiteSpace: "nowrap",
                          }}
                        >
                          ⚠ wymagane
                        </span>
                      )}
                    </div>
                    <AnswerInput
                      question={q}
                      answer={draft}
                      onChange={(next) => handleChange(q, next)}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
