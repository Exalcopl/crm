"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { I } from "../_lib/icons";
import {
  getProjectTypeStyle,
  QUOTE_STATUSES,
  QUOTE_STATUS_COLORS,
  ownerInitials,
  type Quote,
  type QuoteStatus,
} from "../_lib/quotes";
import { OwnerNamesProvider, useOwnerName } from "../_lib/owner-names";
import { RibbonBtn, RibbonGroup, RibbonToggleGroup } from "../_components/ribbon";
import {
  ProjectTypeFilterStrip,
  computeProjectTypeCounts,
  type ProjectTypeFilter,
} from "../_components/project-type-filter";
import { QuoteListView } from "../_components/quote-list";
import { UserFilterBar } from "../_components/user-filter-bar";
import { KanbanCustomLabel } from "../_components/kanban-custom-label";

type WycenyViewMode = "kanban" | "lista";

function WycenyRibbon({
  view,
  onViewChange,
  groupByStatus,
  onToggleGroupByStatus,
  onNewQuote,
  onArchive,
}: {
  view: WycenyViewMode;
  onViewChange: (v: WycenyViewMode) => void;
  groupByStatus?: boolean;
  onToggleGroupByStatus?: () => void;
  onNewQuote: () => void;
  onArchive: () => void;
}) {
  return (
    <div className="fluent-ribbon">
      <RibbonGroup label="Główna">
        <RibbonBtn
          icon={<I.plus s={22} />}
          label="Nowa wycena"
          primary
          onClick={onNewQuote}
        />
        <RibbonBtn
          icon={<I.archive s={22} />}
          label="Archiwum"
          onClick={onArchive}
        />
      </RibbonGroup>
      <RibbonGroup label="Widok">
        <RibbonToggleGroup
          value={view}
          onChange={onViewChange}
          options={[
            { value: "kanban", label: "Kanban" },
            { value: "lista", label: "Lista" },
          ]}
        />
        {view === "lista" && onToggleGroupByStatus && (
          <RibbonBtn
            icon={<I.layers s={22} />}
            label={groupByStatus ? "Rozgrupuj" : "Grupuj wg statusu"}
            active={groupByStatus}
            onClick={onToggleGroupByStatus}
          />
        )}
      </RibbonGroup>
    </div>
  );
}

function WycenyView({
  view,
  groupByStatus = true,
}: {
  view: WycenyViewMode;
  groupByStatus?: boolean;
}) {
  const convexQuotes = useQuery(api.quotes.listSummary) ?? [];
  const projectTypes = (useQuery(api.projectTypes.list) ?? []) as Array<{ name: string; color: string }>;
  const setStatusMutation = useMutation(api.quotes.setStatus);
  const archiveQuoteMutation = useMutation(api.quotes.archive);
  const restoreQuoteMutation = useMutation(api.quotes.restore);
  const [archivingId, setArchivingId] = useState<Id<"quotes"> | null>(null);
  const [localQuotes, setLocalQuotes] = useState<Quote[]>([]);
  const isDraggingRef = useRef(false);

  useEffect(() => {
    if (!isDraggingRef.current) setLocalQuotes(convexQuotes as unknown as Quote[]);
  }, [convexQuotes]);

  const [filter, setFilter] = useState<ProjectTypeFilter>("Wszystkie");
  const typeNames = useMemo(() => projectTypes.map((t) => t.name), [projectTypes]);
  const counts = useMemo(() => computeProjectTypeCounts(localQuotes, typeNames), [localQuotes, typeNames]);

  const allUsersRaw = useQuery(api.users.listAllAssignable) ?? [];
  const currentUserId = allUsersRaw.find((u: any) => u.isCurrentUser)?._id;
  const allUsers = useMemo(() => {
    return [...allUsersRaw].sort((a, b) => {
      if (a.isCurrentUser) return -1;
      if (b.isCurrentUser) return 1;
      return (a.name || a.email || "").localeCompare(b.name || b.email || "");
    });
  }, [allUsersRaw]);

  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);

  const filteredQuotes = useMemo(() => {
    if (filter === "Wszystkie") return localQuotes;
    return localQuotes.filter((q) => q.projectType.includes(filter));
  }, [localQuotes, filter]);

  const finalFilteredQuotes = useMemo(() => {
    if (selectedUserIds.length === 0) return filteredQuotes;
    return filteredQuotes.filter((q) => q.ownerId && selectedUserIds.includes(q.ownerId));
  }, [filteredQuotes, selectedUserIds]);

  function handleStatusChange(id: Id<"quotes">, status: QuoteStatus) {
    void setStatusMutation({ id, status });
  }

  async function handleArchiveQuote(quote: Quote) {
    setArchivingId(quote._id);
    try {
      await archiveQuoteMutation({ id: quote._id });
      const label = quote.customLabel || quote.id;
      toast.success(`Zarchiwizowano wycenę ${label}`, {
        action: {
          label: "Cofnij",
          onClick: () => {
            void restoreQuoteMutation({ id: quote._id })
              .then(() => toast.success("Przywrócono wycenę z archiwum"))
              .catch((err: unknown) =>
                toast.error(
                  err instanceof Error ? err.message : "Nie udało się przywrócić wyceny",
                ),
              );
          },
        },
      });
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : "Nie udało się zarchiwizować wyceny",
      );
    } finally {
      setArchivingId(null);
    }
  }

  return (
    <OwnerNamesProvider quotes={localQuotes}>
      <ProjectTypeFilterStrip allTypes={projectTypes} value={filter} counts={counts} onChange={setFilter} />
      <UserFilterBar
        users={allUsers as { _id: string; name: string | null; email: string | null }[]}
        selectedUserIds={selectedUserIds}
        currentUserId={currentUserId as string | undefined}
        onToggle={(id) => {
          setSelectedUserIds((prev) => {
            if (prev.includes(id)) {
              return prev.filter((pid) => pid !== id);
            } else {
              return [...prev, id];
            }
          });
        }}
        label="Filtruj przypisane wyceny"
        variant="chip"
      />
      {view === "kanban" ? (
        <WycenyKanbanBoard
          quotes={localQuotes}
          setQuotes={setLocalQuotes}
          filteredQuotes={finalFilteredQuotes}
          projectTypes={projectTypes}
          onStatusChange={handleStatusChange}
          onArchive={handleArchiveQuote}
          archivingId={archivingId}
          onDragStart={() => { isDraggingRef.current = true; }}
          onDragEnd={() => { isDraggingRef.current = false; }}
        />
      ) : (
        <QuoteListView
          quotes={finalFilteredQuotes}
          groupByStatus={groupByStatus}
          onArchive={handleArchiveQuote}
          archivingId={archivingId}
        />
      )}
    </OwnerNamesProvider>
  );
}

function WycenyKanbanBoard({
  quotes,
  setQuotes,
  filteredQuotes,
  projectTypes,
  onStatusChange,
  onArchive,
  archivingId,
  onDragStart,
  onDragEnd,
}: {
  quotes: Quote[];
  setQuotes: (updater: Quote[] | ((prev: Quote[]) => Quote[])) => void;
  filteredQuotes: Quote[];
  projectTypes: Array<{ name: string; color: string }>;
  onStatusChange: (id: Id<"quotes">, status: QuoteStatus) => void;
  onArchive: (quote: Quote) => void;
  archivingId: Id<"quotes"> | null;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const dndId = useId();
  const [activeId, setActiveId] = useState<string | null>(null);
  const originalStatusRef = useRef<QuoteStatus | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const byStatus = useMemo(() => {
    const map: Record<QuoteStatus, Quote[]> = {
      "Do zrobienia": [],
      "Kontakt z klientem": [],
      "Pomiary i uzgodnienia": [],
      Zrobione: [],
    };
    filteredQuotes.forEach((q) => map[q.status].push(q));
    return map;
  }, [filteredQuotes]);

  const groupMetaMap = useMemo(() => {
    const map = new Map<string, { count: number; codes: string[] }>();
    for (const q of quotes) {
      if (!q.groupId) continue;
      const entry = map.get(q.groupId) ?? { count: 0, codes: [] };
      entry.count += 1;
      entry.codes.push(q.id);
      map.set(q.groupId, entry);
    }
    return map;
  }, [quotes]);

  const activeQuote = activeId ? quotes.find((q) => q.id === activeId) ?? null : null;

  const findContainer = (id: string): QuoteStatus | undefined => {
    if ((QUOTE_STATUSES as readonly string[]).includes(id)) return id as QuoteStatus;
    return quotes.find((q) => q.id === id)?.status;
  };

  function handleDragStart(e: DragStartEvent) {
    const actId = String(e.active.id);
    setActiveId(actId);
    onDragStart();
    const found = quotes.find((q) => q.id === actId);
    if (found) {
      originalStatusRef.current = found.status;
    }
  }

  function handleDragOver(e: DragOverEvent) {
    const { active, over } = e;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    const activeContainer = findContainer(activeId);
    const overContainer = findContainer(overId);
    if (!activeContainer || !overContainer) return;
    if (activeContainer === overContainer) return;

    setQuotes((prev) => {
      const next = prev.filter((q) => q.id !== activeId);
      const moved = prev.find((q) => q.id === activeId);
      if (!moved) return prev;
      const updated: Quote = { ...moved, status: overContainer };

      const overIsColumn = (QUOTE_STATUSES as readonly string[]).includes(overId);
      if (overIsColumn) {
        return [...next, updated];
      }
      const overIndex = next.findIndex((q) => q.id === overId);
      if (overIndex === -1) return [...next, updated];
      return [...next.slice(0, overIndex), updated, ...next.slice(overIndex)];
    });
  }

  function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    setActiveId(null);
    onDragEnd();

    const originalStatus = originalStatusRef.current;
    originalStatusRef.current = null;

    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);

    // When overId === activeId dnd-kit sometimes reports the card as its own
    // drop target after handleDragOver already moved it to the new column in
    // local state. findContainer(activeId) then returns the already-updated
    // status, so we can still detect a column change and call the mutation.
    const container = findContainer(overId);
    if (!container) return;

    const movedQuote = quotes.find((q) => q.id === activeId);
    if (movedQuote && originalStatus && originalStatus !== container) {
      onStatusChange(movedQuote._id, container);
    }

    // Early-out AFTER the mutation so same-card drops skip only the reorder.
    if (activeId === overId) return;

    setQuotes((prev) => {
      const inContainer = prev.filter((q) => q.status === container);
      const others = prev.filter((q) => q.status !== container);
      const oldIndex = inContainer.findIndex((q) => q.id === activeId);
      const newIndex = inContainer.findIndex((q) => q.id === overId);
      if (oldIndex === -1 || newIndex === -1) return prev;
      const reordered = arrayMove(inContainer, oldIndex, newIndex);
      return [...others, ...reordered];
    });
  }

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={() => { setActiveId(null); onDragEnd(); originalStatusRef.current = null; }}
    >
      <div className="kanban-board">
        {QUOTE_STATUSES.map((status) => (
          <KanbanColumn
            key={status}
            status={status}
            color={QUOTE_STATUS_COLORS[status]}
            quotes={byStatus[status]}
            projectTypes={projectTypes}
            groupMetaMap={groupMetaMap}
            onArchive={onArchive}
            archivingId={archivingId}
          />
        ))}
      </div>
      <DragOverlay dropAnimation={{ duration: 220, easing: "cubic-bezier(0.18, 0.67, 0.6, 1.22)" }}>
        {activeQuote ? (
          <KanbanCardView
            quote={activeQuote}
            projectTypes={projectTypes}
            groupInfo={activeQuote.groupId ? groupMetaMap.get(activeQuote.groupId) : undefined}
            overlay
          />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function KanbanColumn({
  status,
  color,
  quotes,
  projectTypes,
  groupMetaMap,
  onArchive,
  archivingId,
}: {
  status: QuoteStatus;
  color: string;
  quotes: Quote[];
  projectTypes: Array<{ name: string; color: string }>;
  groupMetaMap: Map<string, { count: number; codes: string[] }>;
  onArchive: (quote: Quote) => void;
  archivingId: Id<"quotes"> | null;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const ids = quotes.map((q) => q.id);
  return (
    <div className="kanban-column">
      <div className="kanban-column-header" style={{ color }}>
        {status} ({quotes.length})
      </div>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className={`kanban-column-body${isOver ? " is-over" : ""}`}
        >
          {quotes.map((q) => (
            <SortableKanbanCard
              key={q.id}
              quote={q}
              projectTypes={projectTypes}
              groupInfo={q.groupId ? groupMetaMap.get(q.groupId) : undefined}
              onArchive={onArchive}
              isArchiving={archivingId === q._id}
            />
          ))}
        </div>
      </SortableContext>
    </div>
  );
}

function SortableKanbanCard({
  quote,
  projectTypes,
  groupInfo,
  onArchive,
  isArchiving,
}: {
  quote: Quote;
  projectTypes: Array<{ name: string; color: string }>;
  groupInfo?: { count: number; codes: string[] };
  onArchive: (quote: Quote) => void;
  isArchiving: boolean;
}) {
  const router = useRouter();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: quote.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      className={`kanban-card${isDragging ? " is-dragging" : ""}`}
      role="button"
      tabIndex={0}
      onClick={() => {
        if (isDragging) return;
        router.push(`/admin/wyceny/${encodeURIComponent(quote.id)}`);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          router.push(`/admin/wyceny/${encodeURIComponent(quote.id)}`);
        }
      }}
    >
      <KanbanCardContent
        quote={quote}
        projectTypes={projectTypes}
        groupInfo={groupInfo}
        onArchive={onArchive}
        isArchiving={isArchiving}
      />
    </div>
  );
}

function KanbanCardView({
  quote,
  projectTypes,
  groupInfo,
  overlay,
}: {
  quote: Quote;
  projectTypes: Array<{ name: string; color: string }>;
  groupInfo?: { count: number; codes: string[] };
  overlay?: boolean;
}) {
  return (
    <div className={`kanban-card${overlay ? " is-overlay" : ""}`}>
      <KanbanCardContent quote={quote} projectTypes={projectTypes} groupInfo={groupInfo} overlay={overlay} />
    </div>
  );
}

function KanbanCardContent({
  quote,
  projectTypes,
  groupInfo,
  overlay,
  onArchive,
  isArchiving,
}: {
  quote: Quote;
  projectTypes: Array<{ name: string; color: string }>;
  groupInfo?: { count: number; codes: string[] };
  overlay?: boolean;
  onArchive?: (quote: Quote) => void;
  isArchiving?: boolean;
}) {
  const primaryType = quote.projectType[0];
  const primaryStyle = primaryType ? getProjectTypeStyle(projectTypes, primaryType) : null;
  const hasValue = quote.value !== null;
  const ownerName = useOwnerName(quote);
  const customLabel = quote.customLabel;
  return (
    <>
      <div
        className="kanban-card-rail"
        style={
          primaryStyle
            ? {
                background: hasValue
                  ? `linear-gradient(90deg, ${primaryStyle.border}, transparent)`
                  : `repeating-linear-gradient(90deg, ${primaryStyle.border} 0 6px, transparent 6px 12px)`,
                opacity: hasValue ? 0.9 : 0.55,
              }
            : undefined
        }
      />
      <div className="kanban-card-head kanban-card-head--order">
        {customLabel ? (
          <KanbanCustomLabel text={customLabel} disabled={overlay} />
        ) : (
          <span className="kanban-card-id kanban-card-id--subtle">{quote.id}</span>
        )}
        <div
          className="kanban-card-owner"
          style={{ flexShrink: 0 }}
          title={ownerName}
          aria-label={ownerName}
        >
          <span className="kanban-card-owner-avatar">
            {ownerInitials(ownerName)}
          </span>
        </div>
      </div>
      {customLabel && (
        <div className="kanban-card-id kanban-card-id--subtle kanban-card-id--below">
          {quote.id}
        </div>
      )}
      <div className={`kanban-card-client${customLabel ? " kanban-card-client--secondary" : ""}`}>
        {quote.contact.name}
      </div>
      {quote.groupId && (
        <div style={{ marginTop: 4, display: "flex", alignItems: "center" }}>
          <span
            title={`Powiązane wyceny (${groupInfo?.count ?? 1}): ${groupInfo?.codes.join(", ") ?? quote.id}`}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              maxWidth: "100%",
              padding: "2px 7px",
              borderRadius: 999,
              fontSize: 10.5,
              fontWeight: 600,
              color: "#79c0ff",
              background: "rgba(56, 139, 253, 0.14)",
              border: "1px solid rgba(56, 139, 253, 0.35)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            <I.link s={10} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
              {quote.groupName || "Powiązane"}
            </span>
            {groupInfo && groupInfo.count > 1 && (
              <span style={{ opacity: 0.85, flexShrink: 0 }}>({groupInfo.count})</span>
            )}
          </span>
        </div>
      )}
      <div className="kanban-card-footer">
        {hasValue ? (
          <div className="kanban-card-value">
            <span className="kanban-card-value-num">
              {quote.value!.toLocaleString("pl-PL", {
                minimumFractionDigits: 0,
                maximumFractionDigits: 0,
              })}
            </span>
            <span className="kanban-card-value-unit">PLN</span>
          </div>
        ) : (
          <button
            type="button"
            className="kanban-card-value-empty"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
            }}
          >
            <span className="kanban-card-value-empty-icon" aria-hidden>
              <I.plus s={10} sw={2.2} />
            </span>
            <span className="kanban-card-value-empty-label">brak kwoty</span>
          </button>
        )}
      </div>
      {quote.status === "Zrobione" && !overlay && onArchive && (
        <button
          type="button"
          className="kanban-card-archive-btn"
          disabled={isArchiving}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onArchive(quote);
          }}
          title="Przenieś wycenę do archiwum"
        >
          <I.archive s={12} />
          {isArchiving ? "Archiwizowanie..." : "Archiwizuj"}
        </button>
      )}
    </>
  );
}

export default function WycenyPage() {
  const router = useRouter();
  const [wycenyView, setWycenyView] = useState<WycenyViewMode>("kanban");
  const [groupByStatus, setGroupByStatus] = useState<boolean>(true);

  return (
    <>
      <WycenyRibbon
        view={wycenyView}
        onViewChange={setWycenyView}
        groupByStatus={groupByStatus}
        onToggleGroupByStatus={() => setGroupByStatus((prev) => !prev)}
        onNewQuote={() => router.push("/admin/wyceny/nowa")}
        onArchive={() => router.push("/admin/archiwum")}
      />
      <main className="fluent-content">
        <WycenyView view={wycenyView} groupByStatus={groupByStatus} />
      </main>
    </>
  );
}

