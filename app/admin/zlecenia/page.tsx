"use client";

import { useState, useMemo, useEffect, useRef, useId, type CSSProperties } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { I } from "../_lib/icons";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import Link from "next/link";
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
import {
  getProjectTypeStyle,
  formatDeadline,
  ownerInitials,
} from "../_lib/quotes";
import {
  computeProjectTypeCounts,
  type ProjectTypeFilter,
} from "../_components/project-type-filter";
import { BoardToolbar, type BoardViewMode } from "../_components/board-toolbar";
import { KanbanCustomLabel } from "../_components/kanban-custom-label";
import {
  needsPartnerAcceptance,
  PARTNER_ACCEPTANCE_REQUIRED_ERROR,
} from "@/convex/_lib/partnerAcceptance";

type OrderStatus = "nowe" | "kompletacja" | "produkcja" | "montaz" | "gotowe";

const STATUS_CONFIG: Record<OrderStatus, { label: string; color: string; bg: string }> = {
  nowe: { label: "Nowe", color: "#58a6ff", bg: "rgba(88, 166, 255, 0.15)" },
  kompletacja: { label: "W kompletacji", color: "#f0883e", bg: "rgba(240, 136, 62, 0.15)" },
  produkcja: { label: "W produkcji", color: "#58a6ff", bg: "rgba(88, 166, 255, 0.15)" },
  montaz: { label: "Do montażu", color: "#d29922", bg: "rgba(210, 153, 34, 0.15)" },
  gotowe: { label: "Zrealizowane", color: "#3fb950", bg: "rgba(63, 185, 80, 0.15)" },
};

const LEGACY_STATUS_LABELS: Record<string, { label: string; color: string; bg: string }> = {
  ...STATUS_CONFIG,
  akceptacja: { label: "Akceptacja", color: "#8250df", bg: "rgba(130, 80, 223, 0.15)" },
};

function toBoardStatus(status: string): OrderStatus | undefined {
  if (status === "akceptacja") return "nowe";
  if (status in STATUS_CONFIG) return status as OrderStatus;
  return undefined;
}

function formatCurrency(val: number) {
  return val.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " zł";
}

function localTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function compareOrdersByProductionDate(
  a: { productionStartDate?: string; productionEndDate?: string; _creationTime?: number },
  b: { productionStartDate?: string; productionEndDate?: string; _creationTime?: number },
  todayStr: string,
): number {
  const aStart = a.productionStartDate || a.productionEndDate || null;
  const aEnd = a.productionEndDate || a.productionStartDate || null;
  const bStart = b.productionStartDate || b.productionEndDate || null;
  const bEnd = b.productionEndDate || b.productionStartDate || null;

  const getBucket = (end: string | null): number => {
    if (!end) return 2;
    return end >= todayStr ? 0 : 1;
  };

  const aBucket = getBucket(aEnd);
  const bBucket = getBucket(bEnd);
  if (aBucket !== bBucket) return aBucket - bBucket;

  if (aBucket === 0 && aEnd && bEnd && aStart && bStart) {
    const aEffStart = aStart > todayStr ? aStart : todayStr;
    const bEffStart = bStart > todayStr ? bStart : todayStr;
    if (aEffStart !== bEffStart) return aEffStart.localeCompare(bEffStart);
    if (aEnd !== bEnd) return aEnd.localeCompare(bEnd);
    if (aStart !== bStart) return aStart.localeCompare(bStart);
  } else if (aBucket === 1 && aEnd && bEnd) {
    if (aEnd !== bEnd) return bEnd.localeCompare(aEnd);
    if (aStart && bStart && aStart !== bStart) return bStart.localeCompare(aStart);
  }

  return (b._creationTime ?? 0) - (a._creationTime ?? 0);
}

export default function ZleceniaPage() {
  const router = useRouter();
  const [view, setView] = useState<BoardViewMode>("kanban");
  const convexOrders = useQuery(api.orders.list) ?? [];
  const quotes = useQuery(api.quotes.listSummary) ?? [];
  const projectTypes = (useQuery(api.projectTypes.list) ?? []) as Array<{ name: string; color: string }>;
  const allUsersRaw = useQuery(api.users.listAllAssignable) ?? [];
  const checklistProgressMap = useQuery(api.orderPreProdSteps.progressByOrder) ?? {};
  
  const updateOrderStatus = useMutation(api.orders.updateStatus);
  const archiveOrder = useMutation(api.orders.archive);
  const restoreOrder = useMutation(api.orders.restore);
  const [archivingId, setArchivingId] = useState<Id<"orders"> | null>(null);

  const [localOrders, setLocalOrders] = useState<any[]>([]);
  const isDraggingRef = useRef(false);

  useEffect(() => {
    if (!isDraggingRef.current) {
      const todayStr = localTodayIso();
      setLocalOrders(
        [...convexOrders].sort((a, b) => compareOrdersByProductionDate(a, b, todayStr)),
      );
    }
  }, [convexOrders]);

  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);

  const currentUserId = allUsersRaw.find((u: any) => u.isCurrentUser)?._id;
  const allUsers = useMemo(() => {
    return [...allUsersRaw].sort((a, b) => {
      if (a.isCurrentUser) return -1;
      if (b.isCurrentUser) return 1;
      return (a.name || a.email || "").localeCompare(b.name || b.email || "");
    });
  }, [allUsersRaw]);

  const quotesMap = useMemo(() => new Map(quotes.map((q) => [q._id, q])), [quotes]);
  const usersMap = useMemo(() => new Map<Id<"users">, string>(allUsersRaw.map((u: any) => [u._id, u.name || u.email || ""])), [allUsersRaw]);

  const [filter, setFilter] = useState<ProjectTypeFilter>("Wszystkie");

  const ordersWithTypes = useMemo(() => {
    return localOrders.map((o) => {
      const q = o.quoteId ? quotesMap.get(o.quoteId) : undefined;
      return {
        ...o,
        projectType: o.projectType || q?.projectType || [],
      };
    });
  }, [localOrders, quotesMap]);

  const typeNames = useMemo(() => projectTypes.map((t) => t.name), [projectTypes]);
  const counts = useMemo(() => computeProjectTypeCounts(ordersWithTypes, typeNames), [ordersWithTypes, typeNames]);

  const filteredOrders = useMemo(() => {
    return ordersWithTypes.filter((o) => {
      const matchesUser = selectedUserIds.length === 0 || (o.ownerId && selectedUserIds.includes(o.ownerId));
      const matchesType = filter === "Wszystkie" || o.projectType.includes(filter);

      return matchesUser && matchesType;
    });
  }, [ordersWithTypes, selectedUserIds, filter]);

  async function handleStatusChange(id: Id<"orders">, status: OrderStatus) {
    try {
      await updateOrderStatus({ id, status });
      toast.success("Zmieniono status zlecenia");
    } catch (err: any) {
      toast.error(err.message || "Błąd podczas zmiany statusu");
    }
  }

  async function handleArchiveOrder(order: any) {
    setArchivingId(order._id);
    try {
      await archiveOrder({ id: order._id });
      const label = order.customLabel || quotesMap.get(order.quoteId)?.customLabel || order.orderNumber;
      toast.success(`Zarchiwizowano zlecenie ${label}`, {
        action: {
          label: "Cofnij",
          onClick: () => {
            void restoreOrder({ id: order._id })
              .then(() => toast.success("Przywrócono zlecenie z archiwum"))
              .catch((err: any) => toast.error(err.message || "Nie udało się przywrócić zlecenia"));
          },
        },
      });
    } catch (err: any) {
      toast.error(err.message || "Błąd podczas archiwizacji zlecenia");
    } finally {
      setArchivingId(null);
    }
  }

  return (
    <>
      <BoardToolbar
        projectTypes={projectTypes}
        selectedCategory={filter}
        categoryCounts={counts}
        onCategoryChange={setFilter}
        users={allUsers as { _id: string; name?: string | null; email?: string | null }[]}
        selectedUserIds={selectedUserIds}
        currentUserId={currentUserId}
        onToggleUser={(id) => {
          setSelectedUserIds((prev) =>
            prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id],
          );
        }}
        onClearUsers={() => setSelectedUserIds([])}
        filteredCount={filteredOrders.length}
        totalCount={ordersWithTypes.length}
        itemLabelSingular="zlecenie"
        itemLabelPluralFew="zlecenia"
        itemLabelPluralMany="zleceń"
        view={view}
        onViewChange={setView}
        newActionLabel="Nowe zlecenie"
        onNewAction={() => router.push("/admin/zlecenia/nowe")}
        onArchive={() => router.push("/admin/archiwum?tab=zlecenia")}
      />
      <main
        className={`fluent-content board-main ${
          view === "kanban" ? "board-main--kanban" : "board-main--list"
        }`}
      >
        {view === "kanban" ? (
          <ZleceniaKanbanBoard
            orders={localOrders}
            setOrders={setLocalOrders}
            filteredOrders={filteredOrders}
            onStatusChange={handleStatusChange}
            onArchive={handleArchiveOrder}
            archivingId={archivingId}
            projectTypes={projectTypes}
            quotesMap={quotesMap}
            usersMap={usersMap}
            checklistProgressMap={checklistProgressMap}
            onDragStart={() => { isDraggingRef.current = true; }}
            onDragEnd={() => { isDraggingRef.current = false; }}
          />
        ) : (
          <div>
            <div className="qvm-items-wrap" style={{ border: "1px solid var(--border-subtle)", borderRadius: 8, overflow: "hidden" }}>
              <table className="qvm-items-table">
                <thead>
                  <tr>
                    <th className="qvm-th">Numer zlecenia</th>
                    <th className="qvm-th">Klient</th>
                    <th className="qvm-th">Wartość netto</th>
                    <th className="qvm-th">Produkcja</th>
                    <th className="qvm-th">Status</th>
                    <th className="qvm-th" style={{ width: 100 }}>Akcja</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>
                        Brak zleceń do wyświetlenia
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((order) => (
                      <tr key={order._id} className="qvm-tr">
                        <td className="qvm-td" style={{ fontWeight: 600 }}>
                          {(() => {
                            const q = quotesMap.get(order.quoteId);
                            const label = order.customLabel || q?.customLabel;
                            if (label) {
                              return (
                                <Link
                                  href={`/admin/zlecenia/${order._id}`}
                                  style={{ textDecoration: "none", display: "block" }}
                                >
                                  <div
                                    style={{
                                      fontSize: "13.5px",
                                      fontWeight: 700,
                                      color: "var(--text-primary)",
                                      borderLeft: "2.5px solid var(--accent-primary)",
                                      paddingLeft: "7px",
                                      lineHeight: 1.3,
                                    }}
                                  >
                                    {label}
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
                                    {order.orderNumber}
                                  </div>
                                </Link>
                              );
                            }
                            return (
                              <Link
                                href={`/admin/zlecenia/${order._id}`}
                                style={{
                                  fontFamily: "var(--mono)",
                                  fontSize: "12.5px",
                                  color: "var(--text-secondary)",
                                  textDecoration: "none",
                                }}
                              >
                                {order.orderNumber}
                              </Link>
                            );
                          })()}
                        </td>
                        <td className="qvm-td">
                          <div>{order.clientName}</div>
                          <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{order.clientPhone || order.clientEmail}</div>
                        </td>
                        <td className="qvm-td">{formatCurrency(order.valueNetto)}</td>

                        <td className="qvm-td" style={{ fontSize: 11 }}>
                          {order.productionStartDate || order.productionEndDate ? (
                            `${order.productionStartDate ? formatDeadline(order.productionStartDate) : "—"} do ${order.productionEndDate ? formatDeadline(order.productionEndDate) : "—"}`
                          ) : order.deadline ? (
                            formatDeadline(order.deadline)
                          ) : "—"}
                        </td>
                        <td className="qvm-td">
                          {(() => {
                            const cfg = LEGACY_STATUS_LABELS[order.status] ?? {
                              label: order.status,
                              color: "var(--text-muted)",
                              bg: "rgba(139, 148, 158, 0.15)",
                            };
                            const isLocked = needsPartnerAcceptance(order);
                            return (
                              <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                <span
                                  style={{
                                    padding: "2px 8px",
                                    borderRadius: 99,
                                    fontSize: 11,
                                    fontWeight: 600,
                                    background: cfg.bg,
                                    color: cfg.color,
                                  }}
                                >
                                  {cfg.label}
                                </span>
                                {isLocked && (
                                  <span
                                    className="kanban-card-lock-badge kanban-card-lock-badge--inline"
                                    title={PARTNER_ACCEPTANCE_REQUIRED_ERROR}
                                  >
                                    <I.lock s={10} />
                                    Wymaga akceptacji
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="qvm-td">
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            {(() => {
                              const isLocked = needsPartnerAcceptance(order);
                              const selectVal = order.status === "akceptacja" ? "nowe" : order.status;
                              return (
                                <select
                                  value={selectVal}
                                  disabled={isLocked}
                                  title={isLocked ? PARTNER_ACCEPTANCE_REQUIRED_ERROR : "Zmień status zlecenia"}
                                  onChange={(e) => void handleStatusChange(order._id, e.target.value as OrderStatus)}
                                  style={{
                                    padding: "4px 8px",
                                    background: "var(--bg-input)",
                                    border: "1px solid var(--border-subtle)",
                                    borderRadius: 4,
                                    color: "var(--text-primary)",
                                    outline: "none",
                                    fontSize: 12,
                                    cursor: isLocked ? "not-allowed" : "pointer",
                                    opacity: isLocked ? 0.55 : 1,
                                  }}
                                >
                                  {Object.entries(STATUS_CONFIG).map(([k, val]) => (
                                    <option key={k} value={k}>
                                      {val.label}
                                    </option>
                                  ))}
                                </select>
                              );
                            })()}
                            {order.status === "gotowe" && (
                              <button
                                type="button"
                                className="kanban-card-archive-btn"
                                style={{ marginTop: 0, width: "auto", padding: "4px 8px", whiteSpace: "nowrap" }}
                                disabled={archivingId === order._id}
                                onClick={() => void handleArchiveOrder(order)}
                                title="Przenieś zlecenie do archiwum"
                              >
                                <I.archive s={12} />
                                {archivingId === order._id ? "Archiwizowanie..." : "Archiwizuj"}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </>
  );
}

type ChecklistProgressMap = Record<string, { done: number; total: number }>;

function ZleceniaKanbanBoard({
  orders,
  setOrders,
  filteredOrders,
  onStatusChange,
  onArchive,
  archivingId,
  projectTypes,
  quotesMap,
  usersMap,
  checklistProgressMap,
  onDragStart,
  onDragEnd,
}: {
  orders: any[];
  setOrders: (updater: any[] | ((prev: any[]) => any[])) => void;
  filteredOrders: any[];
  onStatusChange: (id: Id<"orders">, status: OrderStatus) => void;
  onArchive: (order: any) => void;
  archivingId: Id<"orders"> | null;
  projectTypes: any[];
  quotesMap: Map<string, any>;
  usersMap: Map<string, string>;
  checklistProgressMap: ChecklistProgressMap;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const dndId = useId();
  const [activeId, setActiveId] = useState<string | null>(null);
  const originalStatusRef = useRef<OrderStatus | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const byStatus = useMemo(() => {
    const map: Record<OrderStatus, any[]> = {
      nowe: [],
      kompletacja: [],
      produkcja: [],
      montaz: [],
      gotowe: [],
    };
    filteredOrders.forEach((o) => {
      const col = toBoardStatus(o.status);
      if (col) {
        map[col].push(o);
      }
    });
    return map;
  }, [filteredOrders]);

  const activeOrder = activeId ? orders.find((o) => o._id === activeId) ?? null : null;

  const findContainer = (id: string): OrderStatus | undefined => {
    const statuses = Object.keys(STATUS_CONFIG) as OrderStatus[];
    if (statuses.includes(id as OrderStatus)) return id as OrderStatus;
    const found = orders.find((o) => o._id === id);
    return found ? toBoardStatus(found.status) : undefined;
  };

  function handleDragStart(e: DragStartEvent) {
    const actId = String(e.active.id);
    const found = orders.find((o) => o._id === actId);
    if (found && needsPartnerAcceptance(found)) {
      toast.warning(PARTNER_ACCEPTANCE_REQUIRED_ERROR);
      return;
    }
    setActiveId(actId);
    onDragStart();
    if (found) {
      originalStatusRef.current = toBoardStatus(found.status) ?? null;
    }
  }

  function handleDragOver(e: DragOverEvent) {
    const { active, over } = e;
    if (!over) return;
    const activeId = String(active.id);
    const movedCheck = orders.find((o) => o._id === activeId);
    if (movedCheck && needsPartnerAcceptance(movedCheck)) return;
    const overId = String(over.id);
    const activeContainer = findContainer(activeId);
    const overContainer = findContainer(overId);
    if (!activeContainer || !overContainer) return;
    if (activeContainer === overContainer) return;

    setOrders((prev) => {
      const next = prev.filter((o) => o._id !== activeId);
      const moved = prev.find((o) => o._id === activeId);
      if (!moved || needsPartnerAcceptance(moved)) return prev;
      const updated = { ...moved, status: overContainer };

      const statuses = Object.keys(STATUS_CONFIG) as OrderStatus[];
      const overIsColumn = statuses.includes(overId as OrderStatus);
      if (overIsColumn) {
        return [...next, updated];
      }
      const overIndex = next.findIndex((o) => o._id === overId);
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

    const movedOrder = orders.find((o) => o._id === activeId);
    if (movedOrder && needsPartnerAcceptance(movedOrder)) {
      toast.warning(PARTNER_ACCEPTANCE_REQUIRED_ERROR);
      return;
    }

    const container = findContainer(overId);
    if (!container) return;

    if (movedOrder && originalStatus && originalStatus !== container) {
      onStatusChange(movedOrder._id, container);
    }

    if (activeId === overId) return;

    setOrders((prev) => {
      const inContainer = prev.filter((o) => toBoardStatus(o.status) === container);
      const others = prev.filter((o) => toBoardStatus(o.status) !== container);
      const oldIndex = inContainer.findIndex((o) => o._id === activeId);
      const newIndex = inContainer.findIndex((o) => o._id === overId);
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
      onDragCancel={() => {
        setActiveId(null);
        onDragEnd();
        originalStatusRef.current = null;
      }}
    >
      <div
        className="kanban-board kanban-board--fullheight"
        style={{ "--kanban-cols": 5, "--kanban-col-min": "225px" } as CSSProperties}
      >
        {(Object.keys(STATUS_CONFIG) as OrderStatus[]).map((status) => (
          <KanbanColumn
            key={status}
            status={status}
            color={STATUS_CONFIG[status].color}
            orders={byStatus[status]}
            projectTypes={projectTypes}
            quotesMap={quotesMap}
            usersMap={usersMap}
            checklistProgressMap={checklistProgressMap}
            onArchive={onArchive}
            archivingId={archivingId}
          />
        ))}
      </div>
      <DragOverlay dropAnimation={{ duration: 220, easing: "cubic-bezier(0.18, 0.67, 0.6, 1.22)" }}>
        {activeOrder ? (
          <KanbanCardView
            order={activeOrder}
            projectTypes={projectTypes}
            quotesMap={quotesMap}
            usersMap={usersMap}
            checklistProgress={checklistProgressMap[activeOrder._id]}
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
  orders,
  projectTypes,
  quotesMap,
  usersMap,
  checklistProgressMap,
  onArchive,
  archivingId,
}: {
  status: OrderStatus;
  color: string;
  orders: any[];
  projectTypes: any[];
  quotesMap: Map<string, any>;
  usersMap: Map<string, string>;
  checklistProgressMap: ChecklistProgressMap;
  onArchive: (order: any) => void;
  archivingId: Id<"orders"> | null;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const ids = orders.map((o) => o._id);
  return (
    <div className="kanban-column">
      <div className="kanban-column-header" style={{ color }}>
        {STATUS_CONFIG[status].label} ({orders.length})
      </div>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div
          ref={setNodeRef}
          className={`kanban-column-body${isOver ? " is-over" : ""}`}
        >
          {orders.map((o) => (
            <SortableKanbanCard
              key={o._id}
              order={o}
              projectTypes={projectTypes}
              quotesMap={quotesMap}
              usersMap={usersMap}
              checklistProgress={checklistProgressMap[o._id]}
              onArchive={onArchive}
              isArchiving={archivingId === o._id}
            />
          ))}
        </div>
      </SortableContext>
    </div>
  );
}

function SortableKanbanCard({
  order,
  projectTypes,
  quotesMap,
  usersMap,
  checklistProgress,
  onArchive,
  isArchiving,
}: {
  order: any;
  projectTypes: any[];
  quotesMap: Map<string, any>;
  usersMap: Map<string, string>;
  checklistProgress?: { done: number; total: number };
  onArchive: (order: any) => void;
  isArchiving?: boolean;
}) {
  const router = useRouter();
  const isLocked = needsPartnerAcceptance(order);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: order._id, disabled: isLocked });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...(isLocked ? {} : attributes)}
      {...(isLocked ? {} : listeners)}
      className={`kanban-card${isDragging ? " is-dragging" : ""}${isLocked ? " kanban-card--locked" : ""}`}
      role="button"
      tabIndex={0}
      title={isLocked ? PARTNER_ACCEPTANCE_REQUIRED_ERROR : undefined}
      onClick={() => {
        if (isDragging) return;
        router.push(`/admin/zlecenia/${order._id}`);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          router.push(`/admin/zlecenia/${order._id}`);
        }
      }}
    >
      <KanbanCardContent
        order={order}
        projectTypes={projectTypes}
        quotesMap={quotesMap}
        usersMap={usersMap}
        checklistProgress={checklistProgress}
        onArchive={onArchive}
        isArchiving={isArchiving}
      />
    </div>
  );
}

function KanbanCardView({
  order,
  projectTypes,
  quotesMap,
  usersMap,
  checklistProgress,
  overlay,
}: {
  order: any;
  projectTypes: any[];
  quotesMap: Map<string, any>;
  usersMap: Map<string, string>;
  checklistProgress?: { done: number; total: number };
  overlay?: boolean;
}) {
  return (
    <div className={`kanban-card${overlay ? " is-overlay" : ""}`}>
      <KanbanCardContent
        order={order}
        projectTypes={projectTypes}
        quotesMap={quotesMap}
        usersMap={usersMap}
        checklistProgress={checklistProgress}
        overlay={overlay}
      />
    </div>
  );
}

function KanbanCardContent({
  order,
  projectTypes,
  quotesMap,
  usersMap,
  checklistProgress,
  overlay,
  onArchive,
  isArchiving,
}: {
  order: any;
  projectTypes: any[];
  quotesMap: Map<string, any>;
  usersMap: Map<string, string>;
  checklistProgress?: { done: number; total: number };
  overlay?: boolean;
  onArchive?: (order: any) => void;
  isArchiving?: boolean;
}) {
  const quote = quotesMap.get(order.quoteId);
  const projectType = order.projectType && order.projectType.length > 0 ? order.projectType : (quote?.projectType || []);
  const primaryType = projectType[0];
  const primaryStyle = primaryType ? getProjectTypeStyle(projectTypes, primaryType) : null;
  const customLabel = order.customLabel || quote?.customLabel;
  const ownerName = order.ownerId ? usersMap.get(order.ownerId) || "" : "";
  const hasProgress = !!checklistProgress && checklistProgress.total > 0;
  const progressPct = hasProgress
    ? Math.round((checklistProgress.done / checklistProgress.total) * 100)
    : 0;
  const isProgressComplete = hasProgress && checklistProgress.done === checklistProgress.total;
  const isPartnerAcceptanceLocked = needsPartnerAcceptance(order);

  return (
    <>
      <div
        className="kanban-card-rail"
        style={
          primaryStyle
            ? {
                background: `linear-gradient(90deg, ${primaryStyle.border}, transparent)`,
                opacity: 0.9,
              }
            : undefined
        }
      />
      <div className="kanban-card-head kanban-card-head--order">
        {customLabel ? (
          <KanbanCustomLabel text={customLabel} disabled={overlay} />
        ) : (
          <span className="kanban-card-id kanban-card-id--subtle">{order.orderNumber}</span>
        )}
        {ownerName && (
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
        )}
      </div>
      {customLabel && (
        <div className="kanban-card-id kanban-card-id--subtle kanban-card-id--below">
          {order.orderNumber}
        </div>
      )}
      <div className={`kanban-card-client${customLabel ? " kanban-card-client--secondary" : ""}`}>
        {order.clientName}
      </div>
      {isPartnerAcceptanceLocked && (
        <div
          className="kanban-card-lock-badge"
          title={PARTNER_ACCEPTANCE_REQUIRED_ERROR}
        >
          <I.lock s={11} />
          <span>Wymaga akceptacji</span>
        </div>
      )}
      {(order.groupId || quote?.groupId) && (
        <div style={{ marginTop: 4, display: "flex", alignItems: "center" }}>
          <span
            title={`Grupa: ${order.groupName || quote?.groupName || "Powiązane zlecenia"}`}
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
              {order.groupName || quote?.groupName || "Powiązane"}
            </span>
          </span>
        </div>
      )}
      {hasProgress && (
        <div className={`kanban-card-progress${isProgressComplete ? " is-complete" : ""}`}>
          <div className="kanban-card-progress-meta">
            <span className="kanban-card-progress-label">Zadania</span>
            <span className="kanban-card-progress-stats">
              {checklistProgress.done}/{checklistProgress.total} · {progressPct}%
            </span>
          </div>
          <div className="kanban-card-progress-track" aria-hidden>
            <div
              className="kanban-card-progress-fill"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}
      {order.status === "gotowe" && !overlay && onArchive && (
        <button
          type="button"
          className="kanban-card-archive-btn"
          disabled={isArchiving}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onArchive(order);
          }}
          title="Przenieś zlecenie do archiwum"
        >
          <I.archive s={12} />
          {isArchiving ? "Archiwizowanie..." : "Archiwizuj"}
        </button>
      )}
    </>
  );
}
