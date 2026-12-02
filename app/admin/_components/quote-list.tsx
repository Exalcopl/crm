"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { I } from "../_lib/icons";
import {
  getProjectTypeStyle,
  QUOTE_STATUSES,
  QUOTE_STATUS_COLORS,
  deadlineTone,
  formatDeadline,
  ownerInitials,
  type Quote,
} from "../_lib/quotes";
import {
  resolveOwnerName,
  useOwnerName,
  useOwnerNamesMap,
} from "../_lib/owner-names";

type SortColumn =
  | "id"
  | "client"
  | "projectType"
  | "status"
  | "value"
  | "deadline"
  | "owner";
type SortState = { column: SortColumn; dir: "asc" | "desc" };

export function QuoteListView({
  quotes,
  emptyLabel = "Brak wycen pasujących do filtra.",
  groupByStatus = false,
  onArchive,
  archivingId,
}: {
  quotes: Quote[];
  emptyLabel?: string;
  groupByStatus?: boolean;
  onArchive?: (quote: Quote) => void;
  archivingId?: Id<"quotes"> | null;
}) {
  const [sort, setSort] = useState<SortState>({ column: "deadline", dir: "asc" });
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const ownerMap = useOwnerNamesMap();
  const projectTypes = (useQuery(api.projectTypes.list) ?? []) as Array<{ name: string; color: string }>;

  const sortedQuotes = useMemo(() => {
    const arr = [...quotes];
    arr.sort((a, b) => {
      let cmp = 0;
      switch (sort.column) {
        case "id":
          cmp = a.id.localeCompare(b.id);
          break;
        case "client":
          cmp = a.contact.name.localeCompare(b.contact.name, "pl");
          break;
        case "projectType":
          cmp = a.projectType.join(", ").localeCompare(b.projectType.join(", "), "pl");
          break;
        case "status":
          cmp = QUOTE_STATUSES.indexOf(a.status) - QUOTE_STATUSES.indexOf(b.status);
          break;
        case "value":
          cmp = (a.value ?? -Infinity) - (b.value ?? -Infinity);
          break;
        case "deadline":
          cmp = a.deadline.localeCompare(b.deadline);
          break;
        case "owner":
          cmp = resolveOwnerName(a, ownerMap).localeCompare(
            resolveOwnerName(b, ownerMap),
            "pl",
          );
          break;
      }
      return sort.dir === "asc" ? cmp : -cmp;
    });
    return arr;
  }, [quotes, sort, ownerMap]);

  const toggleSort = (column: SortColumn) => {
    setSort((s) =>
      s.column === column
        ? { column, dir: s.dir === "asc" ? "desc" : "asc" }
        : { column, dir: "asc" },
    );
  };

  const toggleGroup = (statusKey: string, currentQuotesCount: number) => {
    setCollapsedGroups((prev) => {
      const isCurrentlyCollapsed = prev[statusKey] ?? (currentQuotesCount === 0);
      return {
        ...prev,
        [statusKey]: !isCurrentlyCollapsed,
      };
    });
  };

  const allStatuses = useMemo(() => {
    const base =
      sort.column === "status" && sort.dir === "desc"
        ? [...QUOTE_STATUSES].reverse()
        : [...QUOTE_STATUSES];
    const customStatuses = Array.from(new Set(quotes.map((q) => q.status))).filter(
      (s) => !(QUOTE_STATUSES as readonly string[]).includes(s),
    );
    return [...base, ...customStatuses];
  }, [quotes, sort]);

  return (
    <div
      className={`quote-list${onArchive ? " quote-list--with-actions" : ""}`}
      role="table"
      aria-label="Lista wycen"
    >
      <div className="quote-list-header" role="row">
        <SortHeader label="ID" column="id" sort={sort} onSort={toggleSort} />
        <SortHeader label="Klient" column="client" sort={sort} onSort={toggleSort} />
        <SortHeader label="Typ" column="projectType" sort={sort} onSort={toggleSort} />
        <SortHeader label="Status" column="status" sort={sort} onSort={toggleSort} />
        <SortHeader
          label="Wartość"
          column="value"
          sort={sort}
          onSort={toggleSort}
          align="right"
        />
        <SortHeader label="Termin" column="deadline" sort={sort} onSort={toggleSort} />
        <SortHeader
          label="Opiekun"
          column="owner"
          sort={sort}
          onSort={toggleSort}
          align="center"
        />
        {onArchive && (
          <div className="quote-list-header-cell align-right" role="columnheader">
            Akcje
          </div>
        )}
      </div>
      <div className="quote-list-body">
        {sortedQuotes.length === 0 ? (
          <div className="quote-list-empty">{emptyLabel}</div>
        ) : groupByStatus ? (
          allStatuses.map((status) => {
            const groupQuotes = sortedQuotes.filter((q) => q.status === status);
            const statusColor = (QUOTE_STATUS_COLORS as Record<string, string>)[status] ?? "#8b949e";
            const isCollapsed = collapsedGroups[status] ?? (groupQuotes.length === 0);
            const totalValue = groupQuotes.reduce((sum, q) => sum + (q.value ?? 0), 0);
            const hasAnyValue = groupQuotes.some((q) => q.value !== null && q.value !== undefined);

            return (
              <div key={status} className="quote-list-group">
                <button
                  type="button"
                  className="quote-list-group-header"
                  onClick={() => toggleGroup(status, groupQuotes.length)}
                  aria-expanded={!isCollapsed}
                >
                  <div className="quote-list-group-header-left">
                    <span className="quote-list-group-chevron">
                      {isCollapsed ? <I.chevronRight s={13} /> : <I.chevronDown s={13} />}
                    </span>
                    <span
                      className="quote-list-status-dot"
                      style={{ color: statusColor, background: statusColor }}
                    />
                    <span className="quote-list-group-title" style={{ color: statusColor }}>
                      {status}
                    </span>
                    <span className="quote-list-group-count">{groupQuotes.length}</span>
                  </div>
                  {hasAnyValue && (
                    <div className="quote-list-group-header-right">
                      <span className="quote-list-group-total-label">Suma:</span>
                      <span className="quote-list-group-total-val">
                        {totalValue.toLocaleString("pl-PL", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{" "}
                        PLN
                      </span>
                    </div>
                  )}
                </button>
                {!isCollapsed && (
                  groupQuotes.length === 0 ? (
                    <div className="quote-list-group-empty">Brak wycen w tym statusie</div>
                  ) : (
                    groupQuotes.map((q) => (
                      <QuoteListRow
                        key={q.id}
                        quote={q}
                        projectTypes={projectTypes}
                        onArchive={onArchive}
                        isArchiving={archivingId === q._id}
                      />
                    ))
                  )
                )}
              </div>
            );
          })
        ) : (
          sortedQuotes.map((q) => (
            <QuoteListRow
              key={q.id}
              quote={q}
              projectTypes={projectTypes}
              onArchive={onArchive}
              isArchiving={archivingId === q._id}
            />
          ))
        )}
      </div>
    </div>
  );
}

function SortHeader({
  label,
  column,
  sort,
  onSort,
  align,
}: {
  label: string;
  column: SortColumn;
  sort: SortState;
  onSort: (c: SortColumn) => void;
  align?: "right" | "center";
}) {
  const active = sort.column === column;
  return (
    <button
      type="button"
      role="columnheader"
      className={`quote-list-header-cell${active ? " is-active" : ""}${
        align ? ` align-${align}` : ""
      }`}
      onClick={() => onSort(column)}
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <span>{label}</span>
      <span className="quote-list-header-arrow" aria-hidden>
        {active ? (sort.dir === "asc" ? "▲" : "▼") : "▾"}
      </span>
    </button>
  );
}

function QuoteListRow({
  quote,
  projectTypes,
  onArchive,
  isArchiving,
}: {
  quote: Quote;
  projectTypes: Array<{ name: string; color: string }>;
  onArchive?: (quote: Quote) => void;
  isArchiving?: boolean;
}) {
  const router = useRouter();
  const statusColor = QUOTE_STATUS_COLORS[quote.status];
  const tone = deadlineTone(quote.deadline);
  const hasValue = quote.value !== null;
  const ownerName = useOwnerName(quote);
  const go = () => router.push(`/admin/wyceny/${encodeURIComponent(quote.id)}`);
  return (
    <div
      className="quote-list-row"
      role="row"
      tabIndex={0}
      onClick={go}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          go();
        }
      }}
    >
      <div className="quote-list-cell quote-list-cell-id" style={{ display: "block" }}>
        {quote.customLabel ? (
          <>
            <div
              style={{
                fontFamily: "var(--sans, inherit)",
                fontSize: "13.5px",
                fontWeight: 700,
                color: "var(--text-primary)",
                borderLeft: "2.5px solid var(--accent-primary)",
                paddingLeft: "7px",
                lineHeight: 1.3,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
              title={quote.customLabel}
            >
              {quote.customLabel}
            </div>
            <div
              style={{
                fontFamily: "var(--mono)",
                fontSize: "11px",
                fontWeight: 500,
                color: "var(--text-muted)",
                marginTop: 2,
                paddingLeft: "9.5px",
              }}
            >
              {quote.id}
            </div>
          </>
        ) : (
          <span
            style={{
              fontFamily: "var(--mono)",
              fontSize: "12.5px",
              color: "var(--text-secondary)",
            }}
          >
            {quote.id}
          </span>
        )}
      </div>
      <div className="quote-list-cell quote-list-cell-client">{quote.contact.name}</div>
      <div className="quote-list-cell">
        <div className="quote-list-types">
          {quote.projectType.map((t) => {
            const s = getProjectTypeStyle(projectTypes, t);
            return (
              <span
                key={t}
                className="kanban-chip kanban-chip-type"
                style={{
                  background: s.bg,
                  color: s.fg,
                  borderColor: s.border,
                }}
              >
                <span className="kanban-chip-dot" style={{ background: s.fg }} />
                {t}
              </span>
            );
          })}
        </div>
      </div>
      <div className="quote-list-cell">
        <span className="quote-list-status" style={{ color: statusColor }}>
          <span className="quote-list-status-dot" />
          {quote.status}
        </span>
      </div>
      <div className="quote-list-cell quote-list-cell-value align-right">
        {hasValue ? (
          <>
            <span className="quote-list-value-num">
              {quote.value!.toLocaleString("pl-PL", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
            <span className="quote-list-value-unit">PLN</span>
          </>
        ) : (
          <span className="quote-list-value-empty">— brak —</span>
        )}
      </div>
      <div className="quote-list-cell">
        <span className={`kanban-chip kanban-chip-deadline tone-${tone}`}>
          <I.cal s={11} />
          {formatDeadline(quote.deadline)}
        </span>
      </div>
      <div className="quote-list-cell quote-list-cell-owner align-center">
        <span
          className="kanban-card-owner-avatar"
          title={ownerName}
          aria-label={ownerName}
        >
          {ownerInitials(ownerName)}
        </span>
      </div>
      {onArchive && (
        <div
          className="quote-list-cell align-right"
          onClick={(e) => e.stopPropagation()}
        >
          {quote.status === "Zrobione" && (
            <button
              type="button"
              className="kanban-card-archive-btn"
              style={{ marginTop: 0, width: "auto", padding: "4px 8px", whiteSpace: "nowrap" }}
              disabled={isArchiving}
              onClick={() => onArchive(quote)}
              title="Przenieś wycenę do archiwum"
            >
              <I.archive s={12} />
              {isArchiving ? "Archiwizowanie..." : "Archiwizuj"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
