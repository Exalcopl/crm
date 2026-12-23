"use client";

import { use, useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { I } from "../../_lib/icons";
import { usePermissions } from "../../_lib/permissions";
import { CheckCircle2, CheckSquare, Square, Package, Eye, EyeOff, GripVertical, ChevronDown, ChevronRight, ArrowUp, ArrowDown, Plus, Lock } from "lucide-react";
import { RibbonBtn, RibbonGroup } from "../../_components/ribbon";
import {
  needsPartnerAcceptance,
  PARTNER_ACCEPTANCE_REQUIRED_ERROR,
} from "@/convex/_lib/partnerAcceptance";
import { toast } from "sonner";
import Link from "next/link";
import { QuoteFileBrowser } from "../../wyceny/[id]/_components/quote-file-browser";
import { OrderFileBrowser } from "./_components/order-file-browser";
import { OrderSubOrdersView } from "./_components/order-sub-orders-view";
import { StageMaterialItemsPicker } from "./_components/stage-material-items-picker";
import { OrderItemsSharePointOcrModal } from "./_components/order-items-sharepoint-ocr-modal";
import { OrderNotesFeed } from "./_components/order-notes-feed";
import { OrderFinanceCard } from "./_components/order-finance-card";
import { OrderFakturowniaCard } from "./_components/order-fakturownia-card";
import { OrderMaterialsProgressBar } from "./_components/order-materials-progress-bar";
import { OrderPreProdGantt } from "../../_components/order-pre-prod-gantt";
import { InvestmentModal } from "../../wyceny/[id]/_components/investment-section";
import { CustomChecklistsHeader, type CustomList, COLOR_PALETTE } from "../../_components/CustomChecklistsHeader";
import {
  getProjectTypeStyle,
  formatDeadline,
  deadlineTone,
  deadlineDaysFromToday,
  ownerInitials,
  pickClientItemDrawingFields,
  type Quote,
  type QuoteItem,
} from "../../_lib/quotes";

type OrderStatus = "nowe" | "kompletacja" | "produkcja" | "montaz" | "gotowe";

const STATUS_CONFIG: Record<OrderStatus, { label: string; color: string; bg: string }> = {
  nowe: { label: "Nowe", color: "#58a6ff", bg: "rgba(88, 166, 255, 0.15)" },
  kompletacja: { label: "W kompletacji", color: "#f0883e", bg: "rgba(240, 136, 62, 0.15)" },
  produkcja: { label: "W produkcji", color: "#58a6ff", bg: "rgba(88, 166, 255, 0.15)" },
  montaz: { label: "Do montażu", color: "#d29922", bg: "rgba(210, 153, 34, 0.15)" },
  gotowe: { label: "Zrealizowane", color: "#3fb950", bg: "rgba(63, 185, 80, 0.15)" },
};

function formatCurrency(val: number) {
  return val.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " zł";
}

function formatDate(ts: number) {
  return new Date(ts).toLocaleDateString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function CollapsibleSection({
  title,
  icon,
  action,
  children,
  defaultOpen = true,
}: {
  title: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  return (
    <div className="cal-card" style={{ padding: 0, overflow: "hidden" }}>
      <header
        className="quote-detail-section-head"
        style={{
          cursor: "pointer",
          userSelect: "none",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "12px 16px",
          background: "var(--bg-elevated)",
          borderBottom: isOpen ? "1px solid var(--border-subtle)" : "none",
        }}
        onClick={() => setIsOpen(!isOpen)}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600, color: "var(--text-primary)" }}>
          {icon && <span style={{ display: "flex", alignItems: "center", color: "var(--text-muted)" }}>{icon}</span>}
          <span>{title}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {action && <div onClick={(e) => e.stopPropagation()}>{action}</div>}
          <div style={{ color: "var(--text-muted)", display: "flex", alignItems: "center" }}>
            {isOpen ? <I.up s={14} /> : <span style={{ display: "inline-block", transform: "rotate(180deg)" }}><I.up s={14} /></span>}
          </div>
        </div>
      </header>
      {isOpen && (
        <div style={{ padding: 16 }}>
          {children}
        </div>
      )}
    </div>
  );
}

function OrderLocationNoteCard({
  investment,
  onOpenModal,
}: {
  investment?: { name?: string; address?: string; notes?: string };
  onOpenModal: () => void;
}) {
  if (!investment?.notes?.trim()) return null;

  return (
    <div
      style={{
        marginBottom: "14px",
        padding: "12px 14px",
        background: "rgba(245, 158, 11, 0.08)",
        border: "1px solid rgba(245, 158, 11, 0.3)",
        borderLeft: "4px solid #f59e0b",
        borderRadius: "8px",
        display: "flex",
        flexDirection: "column",
        gap: "6px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            fontSize: "12.5px",
            fontWeight: 700,
            color: "var(--tone-warning)",
          }}
        >
          <span>📍</span>
          <span>Notatka do lokalizacji</span>
          {(investment.name || investment.address) && (
            <span
              style={{
                fontSize: "11px",
                fontWeight: 400,
                color: "#9ca3af",
                marginLeft: "4px",
              }}
            >
              ({investment.name || investment.address})
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onOpenModal}
          style={{
            background: "none",
            border: "none",
            color: "var(--tone-warning)",
            cursor: "pointer",
            fontSize: "11px",
            display: "flex",
            alignItems: "center",
            gap: "4px",
            textDecoration: "underline",
            opacity: 0.9,
          }}
          title="Edytuj notatkę w lokalizacji"
        >
          <I.edit s={12} /> Edytuj
        </button>
      </div>
      <div
        style={{
          fontSize: "13px",
          color: "#f3f4f6",
          lineHeight: "1.45",
          whiteSpace: "pre-wrap",
        }}
      >
        {investment.notes.trim()}
      </div>
    </div>
  );
}

function OrderStatusPipeline({
  currentIndex,
  disabled,
  lockedReason,
  onStatusChange,
  isCompact,
  isMinimal,
}: {
  currentIndex: number;
  disabled?: boolean;
  lockedReason?: string;
  onStatusChange?: (status: OrderStatus) => void;
  isCompact?: boolean;
  isMinimal?: boolean;
}) {
  const statuses = Object.keys(STATUS_CONFIG) as OrderStatus[];

  if (isMinimal) {
    return (
      <div className="order-pipeline-minimal" aria-label="Status zlecenia">
        {statuses.map((status, idx) => {
          const done = idx < currentIndex;
          const current = idx === currentIndex;
          const config = STATUS_CONFIG[status];
          const clickable = !disabled && !current;
          return (
            <div
              key={status}
              style={{
                display: "contents",
              }}
            >
              <button
                type="button"
                disabled={!clickable}
                onClick={clickable ? () => onStatusChange?.(status) : undefined}
                className={`order-pipeline-step${current ? " is-current" : ""}${done ? " is-done" : ""}${clickable ? " is-clickable" : ""}`}
                title={
                  clickable
                    ? `Ustaw status: ${config.label}`
                    : lockedReason && !current
                      ? lockedReason
                      : config.label
                }
              >
                {done ? (
                  <span className="order-pipeline-done-check" aria-hidden>
                    <I.check s={8} sw={2.6} />
                  </span>
                ) : (
                  <span
                    className="order-pipeline-dot"
                    aria-hidden
                    style={
                      current
                        ? {
                            background: config.color,
                            boxShadow: `0 0 0 3px ${config.bg}`,
                          }
                        : undefined
                    }
                  />
                )}
                <span>{config.label}</span>
              </button>
              {idx < statuses.length - 1 && (
                <span
                  className={`order-pipeline-connector${idx < currentIndex ? " is-done" : ""}`}
                  aria-hidden
                />
              )}
            </div>
          );
        })}
        {lockedReason && (
          <span className="order-pipeline-locked-hint" title={lockedReason}>
            <Lock size={11} />
            <span>Wymaga akceptacji</span>
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={`quote-detail-pipeline${isCompact ? " is-compact" : ""}`} aria-label="Status pipeline">
      {statuses.map((status, idx) => {
        const done = idx < currentIndex;
        const current = idx === currentIndex;
        const config = STATUS_CONFIG[status];
        const clickable = !disabled && !current;
        return (
          <div
            key={status}
            className={`quote-detail-pipeline-step${current ? " is-current" : ""}${done ? " is-done" : ""}`}
          >
            <button
              type="button"
              disabled={!clickable}
              onClick={clickable ? () => onStatusChange?.(status) : undefined}
              className={`quote-detail-pipeline-marker${clickable ? " is-clickable" : ""}`}
              style={current ? { background: config.color, borderColor: config.color } : done ? { borderColor: config.color } : undefined}
              title={clickable ? `Ustaw status: ${config.label}` : undefined}
            >
              {done ? <I.check s={isCompact ? 8 : 11} sw={2.4} /> : <span className="quote-detail-pipeline-dot" />}
            </button>
            <div className="quote-detail-pipeline-label" style={current ? { color: config.color } : undefined}>
              {config.label}
            </div>
            {statuses.length > 0 && idx < statuses.length - 1 && (
              <div className={`quote-detail-pipeline-bar${idx < currentIndex ? " is-done" : ""}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function formatPLN(value: number): string {
  return value.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function deadlineRelative(iso: string): string {
  const days = deadlineDaysFromToday(iso);
  if (days === 0) return "dziś";
  if (days === 1) return "jutro";
  if (days === -1) return "wczoraj";
  if (days > 0) return `za ${days} dni`;
  return `${Math.abs(days)} dni temu`;
}

// Najbliższe nadchodzące wydarzenie (lub ostatnie minione), po dacie
function nextEventDate(events: { date: string }[]): string | null {
  if (events.length === 0) return null;
  const todayIso = new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD lokalnie
  const upcoming = events.filter((e) => e.date >= todayIso).sort((a, b) => a.date.localeCompare(b.date));
  if (upcoming.length > 0) return upcoming[0].date;
  return [...events].sort((a, b) => b.date.localeCompare(a.date))[0].date;
}

// ─── Nagłówek zlecenia (1:1 z nagłówkiem wyceny) ────────────────────────────────

function OrderClientStrip({ order, quote }: { order: Doc<"orders">; quote: Quote | null }) {
  const router = useRouter();
  const ensureLink = useMutation(api.clients.ensureLinkedToQuote);
  const client = useQuery(api.clients.get, order.clientId ? { id: order.clientId } : "skip");
  const [linking, setLinking] = useState(false);
  const name = order.clientName;
  const address = [client?.street || quote?.contact?.street, client?.postalCity || quote?.contact?.postalCity].filter(Boolean).join(", ");
  const nip = client?.nip || quote?.contact?.nip;
  const clientType = client?.type || quote?.contact?.clientType;
  const typeLabel = clientType === "business" ? "Firma" : clientType === "individual" ? "Osoba prywatna" : null;
  const phone = order.clientPhone || client?.phoneNormalized || quote?.contact?.phone;
  const email = order.clientEmail || client?.email || quote?.contact?.email;

  async function openClient() {
    if (linking) return;
    if (order.clientId) { router.push(`/admin/klienci/${order.clientId}`); return; }
    if (!quote) return;
    setLinking(true);
    try {
      const clientId = await ensureLink({ quoteId: quote._id });
      router.push(`/admin/klienci/${clientId}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Nie udało się otworzyć klienta");
    } finally {
      setLinking(false);
    }
  }

  const fullTooltip = [name, typeLabel, nip ? `NIP: ${nip}` : null, address, phone, email]
    .filter(Boolean)
    .join(" · ");

  return (
    <button
      type="button"
      className="order-header-client"
      onClick={() => void openClient()}
      title={`Otwórz szczegóły klienta: ${fullTooltip}`}
      disabled={linking}
    >
      <span className="quote-detail-client-avatar" aria-hidden style={{ width: 20, height: 20, fontSize: 9 }}>
        {ownerInitials(name)}
      </span>
      <span className="order-header-client-name">{name}</span>
      <span className="order-header-client-arrow" aria-hidden>
        <I.arrow s={10} sw={2} />
      </span>
    </button>
  );
}


// ─── Bridge: Gantt → CustomChecklistsHeader ────────────────────────────────
// Konwertuje orderPreProdSteps (Gantt) na format CustomList[] i renderuje
// istniejący UI CustomChecklistsHeader.
// Pełna synchronizacja dwukierunkowa:
//   • Nowy checkbox → tworzy podzadanie w Gantt
//   • Zmiana tytułu checkboxa → aktualizuje tytuł kroku w Gantt
//   • Usunięcie checkboxa → usuwa krok z Gantt
//   • Zmiana done → setDone na kroku Gantt
function OrderGanttChecklists({
  orderId,
  statusPipeline,
}: {
  orderId: Id<"orders">;
  statusPipeline?: React.ReactNode;
}) {
  const stepsQuery = useQuery(api.orderPreProdSteps.list, { orderId });
  const steps = useMemo(() => stepsQuery ?? [], [stepsQuery]);
  const setDoneMut      = useMutation(api.orderPreProdSteps.setDone);
  const addMut          = useMutation(api.orderPreProdSteps.add);
  const removeMut       = useMutation(api.orderPreProdSteps.remove);
  const renameMut       = useMutation(api.orderPreProdSteps.updateTitle);
  const updateDatesMut  = useMutation(api.orderPreProdSteps.updateDates);

  // Konwertuj Gantt → CustomList[]
  // Zadania root (bez parentId) → listy (sekcje)
  // Podzadania i kolejne zagnieżdżenia → items z poziomem zagnieżdżenia oraz datami
  const ganttChecklists = useMemo((): CustomList[] => {
    const active = steps.filter((s) => !s.archived).sort((a, b) => a.order - b.order);
    const roots = active.filter((s) => !s.parentId);

    function buildTreeItems(parentId: Id<"orderPreProdSteps">, currentLevel: number): CustomList["items"] {
      const children = active
        .filter((s) => s.parentId === parentId)
        .sort((a, b) => a.order - b.order);

      const items: CustomList["items"] = [];

      for (const child of children) {
        items.push({
          id: child._id,
          label: child.title,
          checked: child.done,
          startDate: child.startDate,
          endDate: child.endDate,
          level: currentLevel,
        });

        // Rekurencyjne pobranie kolejnych poziomów zagnieżdżenia (pod-podzadania itd.)
        const subItems = buildTreeItems(child._id, currentLevel + 1);
        items.push(...subItems);
      }

      return items;
    }

    // Wszystkie potomki (łącznie z zarchiwizowanymi) — ukończone zadania są auto-archiwizowane
    // po 10 dniach, więc lista może być pusta mimo że wszystko zostało zrobione.
    function allDescendants(parentId: Id<"orderPreProdSteps">): typeof steps {
      const kids = steps.filter((s) => s.parentId === parentId);
      return kids.flatMap((k) => [k, ...allDescendants(k._id)]);
    }

    return roots.map((root, i) => {
      const items = buildTreeItems(root._id, 0);
      const descendants = allDescendants(root._id);
      const done = root.done || (descendants.length > 0 && descendants.every((d) => d.done));

      return {
        done,
        id: root._id,
        title: root.title,
        color: COLOR_PALETTE[i % COLOR_PALETTE.length].hex,
        items,
        startDate: root.startDate,
        endDate: root.endDate,
      };
    });
  }, [steps]);

  // Klucz wymusza re-sync gdy stan Gantt zmienia się zewnętrznie (done, tytuły, daty)
  const syncKey = useMemo(
    () => steps.map((s) => `${s._id}:${s.done ? 1 : 0}:${s.title}:${s.startDate ?? ""}:${s.endDate ?? ""}`).join(","),
    [steps]
  );

  async function handleSave(updatedLists: CustomList[]) {
    const stepMap = new Map(steps.filter((s) => !s.archived).map((s) => [s._id as string, s]));

    // Śledź które kroki Gantt są nadal w updated lists (do usunięcia tych których nie ma)
    const seenIds = new Set<string>();

    for (const list of updatedLists) {
      let rootId: Id<"orderPreProdSteps">;

      // ── Obsłuż listę (root task) ─────────────────────────────────────
      if (stepMap.has(list.id)) {
        // Istniejąca lista → sprawdź czy tytuł i daty się zmieniły
        rootId = list.id as Id<"orderPreProdSteps">;
        seenIds.add(list.id);
        const root = stepMap.get(list.id)!;
        if (root.title !== list.title) {
          await renameMut({ id: rootId, title: list.title });
        }
        const normStart = list.startDate || null;
        const normEnd = list.endDate || null;
        const stepStart = root.startDate || null;
        const stepEnd = root.endDate || null;
        if (stepStart !== normStart || stepEnd !== normEnd) {
          await updateDatesMut({
            id: rootId,
            startDate: normStart,
            endDate: normEnd,
            shiftSubtasks: true,
          });
        }
      } else {
        // Nowa lista → utwórz root task w Gantt
        rootId = await addMut({ orderId, title: list.title });
        seenIds.add(rootId);
        if (list.startDate || list.endDate) {
          await updateDatesMut({
            id: rootId,
            startDate: list.startDate || null,
            endDate: list.endDate || null,
          });
        }
      }

      // ── Obsłuż checkboxy (items = podzadania) ────────────────────────
      for (const item of list.items) {
        if (stepMap.has(item.id)) {
          // Istniejący krok → sync done, tytuł oraz daty
          const step = stepMap.get(item.id)!;
          seenIds.add(item.id);
          if (step.done !== item.checked) {
            await setDoneMut({ id: step._id, done: item.checked });
          }
          if (step.title !== item.label) {
            await renameMut({ id: step._id, title: item.label });
          }
          const normStart = item.startDate || null;
          const normEnd = item.endDate || null;
          const stepStart = step.startDate || null;
          const stepEnd = step.endDate || null;
          if (stepStart !== normStart || stepEnd !== normEnd) {
            await updateDatesMut({
              id: step._id,
              startDate: normStart,
              endDate: normEnd,
              shiftSubtasks: true,
            });
          }
        } else {
          // Nowy checkbox → utwórz podzadanie w Gantt pod daną listą
          const newId = await addMut({ orderId, title: item.label, parentId: rootId });
          seenIds.add(newId);
          if (item.checked) {
            await setDoneMut({ id: newId, done: true });
          }
          if (item.startDate || item.endDate) {
            await updateDatesMut({
              id: newId,
              startDate: item.startDate || null,
              endDate: item.endDate || null,
            });
          }
        }
      }
    }


    // ── Usuń kroki Gantt których nie ma w updated lists ──────────────
    const activeSteps = steps.filter((s) => !s.archived);
    const toDelete = activeSteps.filter((s) => !seenIds.has(s._id));
    const toDeleteIds = new Set(toDelete.map((s) => s._id as string));

    for (const step of toDelete) {
      // Pomiń kroki których rodzic jest też w kolejce do usunięcia —
      // rodzic's remove() usuwa dzieci rekurencyjnie (1 poziom)
      // i unikamy podwójnego delete na już nieistniejącym dokumencie
      const parentAlsoDeleted = step.parentId && toDeleteIds.has(step.parentId as string);
      if (!parentAlsoDeleted) {
        await removeMut({ id: step._id });
      }
    }
  }

  // Pokaż pasek statusów od razu podczas ładowania, bez migania pustych list
  if (stepsQuery === undefined) {
    return statusPipeline ? (
      <div className="order-header-status-row">{statusPipeline}</div>
    ) : null;
  }

  return (
    <CustomChecklistsHeader
      key={syncKey}
      initialChecklists={ganttChecklists}
      onSave={handleSave}
      statusPipeline={statusPipeline}
    />
  );
}


function OrderOwnerEditor({ order, ownerName }: { order: Doc<"orders">; ownerName: string }) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  type AssignableUser = { _id: Id<"users">; name: string | null; email: string | null };
  const assignable = (useQuery(api.users.listAssignable, open ? {} : "skip") as AssignableUser[] | undefined) ?? [];
  const setOwner = useMutation(api.orders.setOwner);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setOpen(false); }
    window.addEventListener("mousedown", onClick);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("mousedown", onClick); window.removeEventListener("keydown", onKey); };
  }, [open]);

  function assign(userId: Id<"users">) {
    if (order.ownerId !== userId) void setOwner({ id: order._id, ownerId: userId });
    setOpen(false);
  }

  return (
    <div className="quote-detail-meta-owner-wrap" ref={wrapperRef}>
      <button
        type="button"
        className="quote-detail-meta-value quote-detail-meta-owner quote-detail-meta-owner-trigger"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={`Opiekun zlecenia: ${ownerName}`}
        style={{ padding: "3px 7px", gap: 6 }}
      >
        <span className="kanban-card-owner-avatar" style={{ width: 20, height: 20, fontSize: 9 }}>{ownerInitials(ownerName)}</span>
        <span className="quote-detail-meta-num" style={{ fontSize: 12, fontWeight: 500 }}>{ownerName}</span>
        <span className="quote-detail-meta-owner-caret" aria-hidden>▾</span>
      </button>
      {open && (
        <div className="quote-detail-meta-owner-popover" role="listbox" aria-label="Wybierz opiekuna">
          {assignable.length === 0 ? (
            <div className="quote-detail-meta-owner-empty">Brak użytkowników z rolą admin lub sales.</div>
          ) : (
            assignable.map((u) => {
              const label = u.name?.trim() || u.email?.trim() || "—";
              const active = order.ownerId === u._id;
              return (
                <button key={u._id as unknown as string} type="button" role="option" aria-selected={active}
                  className={`quote-detail-meta-owner-option${active ? " is-active" : ""}`} onClick={() => assign(u._id)}>
                  <span className="kanban-card-owner-avatar">{ownerInitials(label)}</span>
                  <span>{label}</span>
                  {active && <span className="quote-detail-meta-owner-check"><I.check s={12} sw={2.4} /></span>}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

function OrderDetailHeader({ order, quote, onStatusChange, updating, onOpenInvestmentModal }: {
  order: Doc<"orders">;
  quote: Quote | null | undefined;
  onStatusChange: (s: OrderStatus) => void;
  updating: boolean;
  onOpenInvestmentModal?: () => void;
}) {
  const projectTypes = (useQuery(api.projectTypes.list) ?? []) as Array<{ name: string; color: string }>;
  const owners = (useQuery(
    api.users.getByIds,
    order.ownerId ? { userIds: [order.ownerId] } : "skip",
  ) as Array<{ _id: Id<"users">; name: string | null; email: string | null }> | undefined);
  const ownerName = order.ownerId
    ? (owners?.[0]?.name?.trim() || owners?.[0]?.email?.trim() || "…")
    : "Nieprzypisany";

  const [copied, setCopied] = useState(false);
  const [isInvestmentOpen, setIsInvestmentOpen] = useState(false);

  const events = (useQuery(api.calendarEvents.listByOrder, { orderId: order._id }) as { date: string }[] | undefined) ?? [];
  const nextDate = nextEventDate(events);
  const tone = nextDate ? deadlineTone(nextDate) : "ok";
  const statuses = Object.keys(STATUS_CONFIG) as OrderStatus[];
  const normalizedStatus: OrderStatus =
    order.status === "akceptacja" ? "nowe" : (order.status as OrderStatus);
  const statusIndex = statuses.indexOf(normalizedStatus);
  const requiresPartnerAcceptance = needsPartnerAcceptance(order);

  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(order.orderNumber);
      setCopied(true);
      toast.success(`Skopiowano: ${order.orderNumber}`);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      toast.error("Nie udało się skopiować");
    }
  }

  const updateCustomLabel = useMutation(api.orders.updateCustomLabel);
  const [isEditingLabel, setIsEditingLabel] = useState(false);
  const [tempLabel, setTempLabel] = useState("");
  const ignoreBlurLabelRef = useRef(false);

  const customLabel = order.customLabel || quote?.customLabel;

  async function handleSaveLabel() {
    const cleaned = tempLabel.trim() || undefined;
    if ((cleaned ?? undefined) === (order.customLabel ?? undefined)) {
      setIsEditingLabel(false);
      return;
    }
    setIsEditingLabel(false);
    try {
      await updateCustomLabel({ id: order._id, customLabel: cleaned });
      toast.success("Zaktualizowano tekst własny");
    } catch {
      toast.error("Błąd zapisu");
    }
  }

  const rawInvestment = quote?.investment?.name || quote?.investment?.address || order.investment?.address;
  const hasInvestment = Boolean(rawInvestment?.trim());
  const investmentLabel = rawInvestment?.trim() || "Ustaw lokalizację";
  const pTypes = order.projectType && order.projectType.length > 0 ? order.projectType : (quote?.projectType || []);

  return (
    <div className="order-header-card">
      <div className="order-header-top">
        <div className="order-header-identity">
          <button
            type="button"
            className={`order-header-number${copied ? " is-copied" : ""}`}
            onClick={() => void copyNumber()}
            title="Kliknij, aby skopiować numer zlecenia"
            aria-label={`Skopiuj numer zlecenia ${order.orderNumber}`}
          >
            <span>{order.orderNumber}</span>
            <span className="order-header-number-icon" aria-hidden>
              {copied ? <I.check s={12} sw={2.4} /> : <I.doc s={12} />}
            </span>
          </button>

          <span className="order-header-sep" aria-hidden />

          <OrderClientStrip order={order} quote={quote ?? null} />

          {(quote || order.investment?.address) && (
            <>
              <span className="order-header-sep" aria-hidden />
              <button
                type="button"
                className={`order-header-location${hasInvestment ? " is-set" : " is-empty"}`}
                onClick={() => {
                  if (onOpenInvestmentModal) onOpenInvestmentModal();
                  else if (quote) setIsInvestmentOpen(true);
                }}
                title={hasInvestment ? `Lokalizacja inwestycji: ${investmentLabel}` : "Kliknij, aby ustawić lokalizację inwestycji"}
                aria-label="Lokalizacja inwestycji"
                style={{
                  cursor: quote || onOpenInvestmentModal ? "pointer" : "default",
                }}
              >
                <span className="order-header-location-icon" aria-hidden>
                  <I.pin s={13} sw={2} />
                </span>
                <span className="order-header-location-text">{investmentLabel}</span>
                {(order.investment?.notes || quote?.investment?.notes)?.trim() && (
                  <span
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: "50%",
                      background: "var(--tone-warning)",
                      flexShrink: 0,
                    }}
                    title="Lokalizacja ma notatkę"
                  />
                )}
              </button>
            </>
          )}

          {isEditingLabel ? (
            <input
              type="text"
              value={tempLabel}
              onChange={(e) => setTempLabel(e.target.value)}
              onBlur={() => {
                if (ignoreBlurLabelRef.current) return;
                void handleSaveLabel();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  ignoreBlurLabelRef.current = true;
                  void handleSaveLabel();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  ignoreBlurLabelRef.current = true;
                  setIsEditingLabel(false);
                }
              }}
              placeholder="Wyróżnik / etykieta…"
              className="fluent-input"
              style={{ padding: "2px 8px", fontSize: 11, width: 170 }}
              autoFocus
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                ignoreBlurLabelRef.current = false;
                setTempLabel(customLabel || "");
                setIsEditingLabel(true);
              }}
              title="Kliknij, aby edytować etykietę"
              style={
                customLabel
                  ? {
                      appearance: "none",
                      fontSize: 10.5,
                      fontWeight: 600,
                      textTransform: "uppercase",
                      letterSpacing: "0.03em",
                      color: "var(--text-secondary)",
                      background: "var(--overlay-subtle)",
                      border: "1px solid var(--border-subtle)",
                      padding: "2px 7px",
                      borderRadius: 5,
                      cursor: "pointer",
                      lineHeight: 1.35,
                    }
                  : {
                      appearance: "none",
                      fontSize: 11,
                      color: "var(--text-faint)",
                      background: "transparent",
                      border: "1px solid transparent",
                      padding: "2px 6px",
                      borderRadius: 5,
                      cursor: "pointer",
                    }
              }
            >
              {customLabel || "+ Etykieta"}
            </button>
          )}

          {pTypes.length > 0 && (
            <div className="quote-detail-hero-types" style={{ gap: 5 }}>
              {pTypes.map((t) => {
                const s = getProjectTypeStyle(projectTypes, t);
                return (
                  <span
                    key={t}
                    className="kanban-chip kanban-chip-type"
                    style={{
                      background: s.bg,
                      color: s.fg,
                      borderColor: s.border,
                      fontSize: 10.5,
                      padding: "2px 7px",
                    }}
                  >
                    <span className="kanban-chip-dot" style={{ background: s.fg }} />
                    {t}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
          <OrderOwnerEditor order={order} ownerName={ownerName} />
        </div>
      </div>

      <OrderGanttChecklists
        orderId={order._id}
        statusPipeline={
          <OrderStatusPipeline
            currentIndex={statusIndex}
            disabled={updating || requiresPartnerAcceptance}
            lockedReason={requiresPartnerAcceptance ? PARTNER_ACCEPTANCE_REQUIRED_ERROR : undefined}
            onStatusChange={onStatusChange}
            isMinimal={true}
          />
        }
      />

      {isInvestmentOpen && quote && (
        <InvestmentModal quote={quote} archived={false} onClose={() => setIsInvestmentOpen(false)} />
      )}
    </div>
  );
}


// ─── Terminy zlecenia (wydarzenia kalendarza) ───────────────────────────────────

type CalCategory = { _id: Id<"calendarCategories">; name: string; color: string; code: string };
type CalEvent = {
  _id: Id<"calendarEvents">;
  title: string;
  description?: string;
  date: string;
  startTime: string;
  endTime: string;
  color?: string;
  category?: string;
};

function formatEventDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  return new Date(iso + "T00:00:00").toLocaleDateString("pl-PL", { day: "2-digit", month: "short", year: "numeric" });
}

function formatEventDateTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString("pl-PL", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

type OrderItem = QuoteItem;

function OrderItemsManager({
  orderId,
  order,
  quote,
}: {
  orderId: Id<"orders">;
  order: any;
  quote?: {
    _id: Doc<"quotes">["_id"];
    sharepoint?: { subfolderItemId?: string; driveId?: string };
  } | null;
}) {
  const { user } = usePermissions();
  const isSuperAdmin = user?.role?.name === "super_admin";
  const [isEditing, setIsEditing] = useState(false);
  const [ocrModalOpen, setOcrModalOpen] = useState(false);
  const [items, setItems] = useState<OrderItem[]>([]);
  const updateItems = useMutation(api.orders.updateItems);
  const removeItemMut = useMutation(api.orders.removeItem);
  const stages = useQuery(api.orderProductionStages.listByOrder, { orderId }) ?? [];
  const createStageMut = useMutation(api.orderProductionStages.create);
  const renameStageMut = useMutation(api.orderProductionStages.rename);
  const assignStageItemsMut = useMutation(api.orderProductionStages.assignItems);
  const unassignItemMut = useMutation(api.orderProductionStages.unassignItem);
  const moveItemsMut = useMutation(api.orderProductionStages.moveItems);
  const reorderStagesMut = useMutation(api.orderProductionStages.reorder);
  const removeStageMut = useMutation(api.orderProductionStages.remove);
  const stageMaterialItems = useQuery(api.orderProductionStages.listMaterialItemsByOrder, { orderId });
  const unlinkMaterialItemMut = useMutation(api.orderProductionStages.unlinkMaterialOrderItem);
  const [materialPickerStageId, setMaterialPickerStageId] = useState<Id<"orderProductionStages"> | null>(null);
  const materialItemsByStage = useMemo(() => {
    const map = new Map<string, NonNullable<typeof stageMaterialItems>[number]["items"]>();
    for (const s of stageMaterialItems ?? []) map.set(s.stageId, s.items);
    return map;
  }, [stageMaterialItems]);

  const [saving, setSaving] = useState(false);
  const [confirmDeleteLp, setConfirmDeleteLp] = useState<number | null>(null);
  const [deletingLp, setDeletingLp] = useState<number | null>(null);

  // Stage grouping state (Jira Backlog view mode)
  const [creatingStage, setCreatingStage] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [draggedLps, setDraggedLps] = useState<number[]>([]);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const [editingStageId, setEditingStageId] = useState<Id<"orderProductionStages"> | null>(null);
  const [editingStageName, setEditingStageName] = useState("");
  const [confirmDeleteStageId, setConfirmDeleteStageId] = useState<Id<"orderProductionStages"> | null>(null);

  const stageByLp = useMemo(() => {
    const map = new Map<number, (typeof stages)[number]>();
    for (const s of stages) {
      for (const lp of s.itemLps) {
        map.set(lp, s);
      }
    }
    return map;
  }, [stages]);

  async function handleRenameStage(stageId: Id<"orderProductionStages">) {
    const trimmed = editingStageName.trim();
    if (!trimmed) {
      toast.error("Nazwa etapu nie może być pusta");
      return;
    }
    try {
      await renameStageMut({ id: stageId, name: trimmed });
      toast.success("Zmieniono nazwę etapu");
      setEditingStageId(null);
      setEditingStageName("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zmiany nazwy");
    }
  }

  async function handleRemoveStage(stageId: Id<"orderProductionStages">) {
    try {
      await removeStageMut({ id: stageId });
      toast.success("Usunięto etap produkcji");
      setConfirmDeleteStageId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd usuwania etapu");
    }
  }

  async function handleUnassignItem(lp: number) {
    try {
      await unassignItemMut({ orderId, lp });
      toast.success(`Odpięto pozycję Lp. ${lp} od etapu`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd odpinania pozycji");
    }
  }

  async function handleMoveItems(
    targetStageId: Id<"orderProductionStages"> | null,
    lpsToMove: number[]
  ) {
    if (lpsToMove.length === 0) return;
    try {
      await moveItemsMut({ orderId, targetStageId, itemLps: lpsToMove });
      if (targetStageId === null) {
        toast.success(`Przeniesiono ${lpsToMove.length} poz. do Backlogu`);
      } else {
        const target = stages.find((s) => s._id === targetStageId);
        toast.success(`Przeniesiono ${lpsToMove.length} poz. do „${target?.name ?? "etapu"}”`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd przenoszenia pozycji");
    }
  }

  async function handleMoveStageOrder(stageId: Id<"orderProductionStages">, dir: -1 | 1) {
    const idx = stages.findIndex((s) => s._id === stageId);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= stages.length) return;
    const nextOrder = [...stages];
    const [moved] = nextOrder.splice(idx, 1);
    nextOrder.splice(nextIdx, 0, moved);
    try {
      await reorderStagesMut({
        orderId,
        orderedStageIds: nextOrder.map((s) => s._id),
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zmiany kolejności etapów");
    }
  }

  function getNextAutoStageName(): string {
    let maxNumber = 0;
    const usedLower = new Set<string>();
    for (const s of stages) {
      const trimmed = s.name.trim();
      usedLower.add(trimmed.toLowerCase());
      const match = trimmed.match(/^etap\s+(\d+)\b/i);
      if (match && match[1]) {
        const num = Number(match[1]);
        if (Number.isFinite(num) && num > maxNumber) {
          maxNumber = num;
        }
      }
    }
    let nextNum = Math.max(stages.length, maxNumber) + 1;
    while (usedLower.has(`etap ${nextNum}`)) {
      nextNum += 1;
    }
    return `ETAP ${nextNum}`;
  }

  async function handleCreateEmptyStage() {
    if (creatingStage) return;
    const autoName = getNextAutoStageName();
    setCreatingStage(true);
    try {
      await createStageMut({ orderId, itemLps: [] });
      toast.success(`Utworzono etap „${autoName}”`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd tworzenia etapu");
    } finally {
      setCreatingStage(false);
    }
  }

  function toggleSection(key: string) {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const backlogItems = useMemo(
    () => items.filter((it) => !stageByLp.has(it.lp)),
    [items, stageByLp]
  );

  const itemsByLp = useMemo(
    () => new Map(items.map((it) => [it.lp, it])),
    [items]
  );

  async function handleDirectDeleteItem(lp: number) {
    if (!isSuperAdmin || deletingLp !== null) return;
    setDeletingLp(lp);
    try {
      await removeItemMut({ id: orderId, lp });
      toast.success("Usunięto pozycję zlecenia");
      setConfirmDeleteLp(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd usuwania pozycji");
    } finally {
      setDeletingLp(null);
    }
  }

  useEffect(() => {
    if (!isEditing) {
      setItems((order.items || []) as OrderItem[]);
    }
  }, [order.items, isEditing]);

  function handleAddItem() {
    const nextLp = items.length > 0 ? Math.max(...items.map(i => i.lp)) + 1 : 1;
    setItems([
      ...items,
      {
        lp: nextLp,
        description: "",
        quantity: 1,
        unit: "szt.",
        priceNetto: 0,
        valueNetto: 0,
      }
    ]);
  }

  function handleRemoveItem(lp: number) {
    const filtered = items.filter(i => i.lp !== lp);
    const renumbered = filtered.map((item, index) => ({
      ...item,
      lp: index + 1
    }));
    setItems(renumbered);
  }

  function handleFieldChange(lp: number, field: keyof OrderItem, value: any) {
    const updated = items.map(item => {
      if (item.lp === lp) {
        const newItem = { ...item, [field]: value };
        if (field === "quantity" || field === "priceNetto") {
          const qty = field === "quantity" ? value : item.quantity;
          const price = field === "priceNetto" ? value : item.priceNetto;
          newItem.valueNetto = (qty || 0) * (price || 0);
        }
        return newItem;
      }
      return item;
    });
    setItems(updated);
  }

  async function handleSave() {
    setSaving(true);
    try {
      const validItems = items.map(item => ({
        lp: item.lp,
        description: item.description.trim() || "Pozycja bez nazwy",
        quantity: item.quantity != null ? Number(item.quantity) : null,
        unit: item.unit ? item.unit.trim() : undefined,
        priceNetto: item.priceNetto != null ? Number(item.priceNetto) : null,
        valueNetto: item.valueNetto != null ? Number(item.valueNetto) : null,
        ...pickClientItemDrawingFields(item),
      }));
      await updateItems({ id: orderId, items: validItems });
      toast.success("Zapisano pozycje zlecenia");
      setIsEditing(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu pozycji");
    } finally {
      setSaving(false);
    }
  }

  const sourceItemsRef = useRef<OrderItem[]>((order.items || []) as OrderItem[]);
  useEffect(() => {
    sourceItemsRef.current = (order.items || []) as OrderItem[];
  }, [order.items]);

  async function handleApplyOcrItems(
    ocrItems: QuoteItem[],
    mode: "replace" | "append"
  ) {
    const base = mode === "append" ? sourceItemsRef.current : [];
    const maxLp = base.reduce((max, it) => Math.max(max, it.lp), 0);
    const appended: OrderItem[] = ocrItems.map((item, idx) => ({
      lp: maxLp + idx + 1,
      description: item.description.trim() || "Pozycja bez nazwy",
      quantity: item.quantity != null ? Number(item.quantity) : null,
      unit: item.unit ? item.unit.trim() : undefined,
      priceNetto: item.priceNetto != null ? Number(item.priceNetto) : null,
      valueNetto: item.valueNetto != null ? Number(item.valueNetto) : null,
      ...pickClientItemDrawingFields(item),
    }));
    const merged: OrderItem[] = [
      ...base.map((item) => ({
        lp: item.lp,
        description: item.description.trim() || "Pozycja bez nazwy",
        quantity: item.quantity != null ? Number(item.quantity) : null,
        unit: item.unit ? item.unit.trim() : undefined,
        priceNetto: item.priceNetto != null ? Number(item.priceNetto) : null,
        valueNetto: item.valueNetto != null ? Number(item.valueNetto) : null,
        ...pickClientItemDrawingFields(item),
      })),
      ...appended,
    ];
    sourceItemsRef.current = merged;
    await updateItems({ id: orderId, items: merged });
    toast.success(
      mode === "append" && base.length > 0
        ? `Dopisano ${ocrItems.length} pozycji z OCR`
        : `Zapisano ${ocrItems.length} pozycji z OCR`
    );
  }

  const totalNetto = isEditing 
    ? items.reduce((acc, item) => acc + (item.valueNetto || 0), 0)
    : (order.valueNetto || 0);
  const totalVat = isEditing
    ? Number((totalNetto * ((order.vatRate || 23) / 100)).toFixed(2))
    : (order.valueVat || 0);
  const totalBrutto = isEditing
    ? Number((totalNetto + totalVat).toFixed(2))
    : (order.valueBrutto || 0);

  function renderJiraItemRow(
    row: OrderItem,
    currentStageId: Id<"orderProductionStages"> | null
  ) {
    const isDragging = draggedLps.includes(row.lp);
    return (
      <div
        key={`jira-item-${row.lp}`}
        draggable
        onDragStart={(e) => {
          const lpsToMove = [row.lp];
          setDraggedLps(lpsToMove);
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", lpsToMove.join(","));
        }}
        onDragEnd={() => {
          setDraggedLps([]);
          setDropTargetKey(null);
        }}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "8px 12px",
          borderBottom: "1px solid var(--bg-elevated)",
          background: isDragging ? "rgba(56, 139, 253, 0.06)" : "var(--bg-base)",
          opacity: isDragging ? 0.55 : 1,
          transition: "background 0.12s",
          fontSize: 12.5,
        }}
      >
        <span
          title="Przeciągnij do etapu lub backlogu"
          style={{
            color: "var(--text-dim)",
            cursor: "grab",
            display: "inline-flex",
            alignItems: "center",
            flexShrink: 0,
          }}
        >
          <GripVertical size={14} />
        </span>

        <span
          style={{
            fontSize: 11,
            fontWeight: 600,
            color: "var(--text-muted)",
            background: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
            borderRadius: 4,
            padding: "1px 6px",
            minWidth: 38,
            textAlign: "center",
            flexShrink: 0,
          }}
        >
          Lp. {row.lp}
        </span>

        <div
          style={{
            flex: 1,
            minWidth: 0,
            color: "var(--text-primary)",
            lineHeight: 1.35,
            wordBreak: "break-word",
          }}
        >
          {row.description}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            flexShrink: 0,
            color: "var(--text-muted)",
            fontSize: 12,
          }}
        >
          <span style={{ minWidth: 64, textAlign: "right", color: "var(--text-secondary)" }}>
            {row.quantity ?? "—"} {row.unit ?? ""}
          </span>
          <span style={{ minWidth: 86, textAlign: "right" }}>
            {row.priceNetto != null ? formatCurrency(row.priceNetto) : "—"}
          </span>
          <span style={{ minWidth: 96, textAlign: "right", fontWeight: 600, color: "var(--text-primary)" }}>
            {formatCurrency(row.valueNetto || 0)}
          </span>

          {currentStageId ? (
            <button
              type="button"
              onClick={() => void handleUnassignItem(row.lp)}
              title="Przenieś do Backlogu"
              style={{
                padding: "2px 7px",
                borderRadius: 4,
                border: "1px solid var(--border-subtle)",
                background: "var(--bg-surface)",
                color: "var(--text-muted)",
                fontSize: 11,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              → Backlog
            </button>
          ) : stages.length > 0 ? (
            <select
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  void handleMoveItems(
                    e.target.value as Id<"orderProductionStages">,
                    [row.lp]
                  );
                }
              }}
              style={{
                background: "var(--bg-surface)",
                border: "1px solid var(--border-subtle)",
                color: "var(--text-secondary)",
                borderRadius: 4,
                padding: "2px 6px",
                fontSize: 11,
                cursor: "pointer",
              }}
            >
              <option value="">Przypisz do…</option>
              {stages.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name}
                </option>
              ))}
            </select>
          ) : null}

          {isSuperAdmin && (
            confirmDeleteLp === row.lp ? (
              <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <button
                  type="button"
                  disabled={deletingLp === row.lp}
                  onClick={() => void handleDirectDeleteItem(row.lp)}
                  style={{
                    padding: "2px 7px",
                    borderRadius: 4,
                    border: "1px solid rgba(248, 81, 73, 0.5)",
                    background: "rgba(248, 81, 73, 0.18)",
                    color: "var(--tone-danger)",
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: deletingLp === row.lp ? "not-allowed" : "pointer",
                  }}
                >
                  {deletingLp === row.lp ? "…" : "Usuń"}
                </button>
                <button
                  type="button"
                  disabled={deletingLp === row.lp}
                  onClick={() => setConfirmDeleteLp(null)}
                  style={{
                    padding: "2px 6px",
                    borderRadius: 4,
                    border: "1px solid var(--border-subtle)",
                    background: "var(--bg-elevated)",
                    color: "var(--text-secondary)",
                    fontSize: 11,
                    cursor: "pointer",
                  }}
                >
                  Anuluj
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="icon-btn"
                style={{ color: "#ffb4af" }}
                onClick={() => setConfirmDeleteLp(row.lp)}
                title="Usuń pozycję (Super Admin)"
              >
                <I.trash s={14} />
              </button>
            )
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="cal-card" style={{ padding: 0, overflow: "hidden" }}>
      {materialPickerStageId && (
        <StageMaterialItemsPicker
          orderId={orderId}
          stageId={materialPickerStageId}
          onClose={() => setMaterialPickerStageId(null)}
        />
      )}
      {ocrModalOpen && (
        <OrderItemsSharePointOcrModal
          order={order}
          quote={quote}
          existingItemsCount={(order.items || []).length}
          vatRate={order.vatRate ?? 23}
          canReplace={isSuperAdmin || (order.items || []).length === 0}
          onClose={() => setOcrModalOpen(false)}
          onApplyItems={handleApplyOcrItems}
        />
      )}
      <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--border-subtle)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", textTransform: "uppercase" }}>
            {isEditing ? "Edycja pozycji zlecenia" : "Planowanie etapów i backlog"}
          </div>
          {!isEditing && items.length > 0 && (
            <span style={{ fontSize: 11, color: "var(--text-dim)" }}>
              ({items.length} poz. · {stages.length} {stages.length === 1 ? "etap" : "etapów"})
            </span>
          )}
        </div>
        {!isEditing ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {!order.archived && (
              <button
                type="button"
                className="fluent-btn fluent-btn-primary fluent-btn-sm"
                onClick={() => setOcrModalOpen(true)}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <I.sparkles s={13} /> OCR z SharePoint
              </button>
            )}
            <button
              type="button"
              className="fluent-btn fluent-btn-sm"
              disabled={creatingStage}
              onClick={() => void handleCreateEmptyStage()}
              style={{ display: "flex", alignItems: "center", gap: 5, background: "var(--bg-elevated)", color: "var(--text-primary)" }}
            >
              <Plus size={13} /> {creatingStage ? "Tworzenie..." : "Utwórz etap"}
            </button>
            <button
              type="button"
              className="fluent-btn fluent-btn-sm"
              onClick={() => setIsEditing(true)}
              style={{ display: "flex", alignItems: "center", gap: 6 }}
            >
              <I.edit s={13} /> Edytuj pozycje
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="fluent-btn fluent-btn-sm"
              onClick={handleAddItem}
              style={{ display: "flex", alignItems: "center", gap: 6, background: "var(--bg-elevated)", color: "var(--text-secondary)" }}
            >
              <I.plus s={13} /> Dodaj pozycję
            </button>
            <button
              type="button"
              className="fluent-btn fluent-btn-ghost fluent-btn-sm"
              onClick={() => setIsEditing(false)}
              disabled={saving}
            >
              Anuluj
            </button>
            <button
              type="button"
              className="fluent-btn fluent-btn-primary fluent-btn-sm"
              onClick={handleSave}
              disabled={saving}
            >
              {saving ? "Zapisywanie..." : "Zapisz"}
            </button>
          </div>
        )}
      </div>

      {!isEditing && (
        <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 12, background: "var(--bg-nested)" }}>
          {/* Stage sections (Jira Sprints) */}
          {stages.map((stage, stageIdx) => {
            const color = stage.color || "#0ea5e9";
            const isCollapsed = Boolean(collapsedSections[stage._id]);
            const isDropTarget = dropTargetKey === stage._id;
            const stageItems = stage.itemLps
              .map((lp) => itemsByLp.get(lp))
              .filter((it): it is OrderItem => Boolean(it));
            const stageNetto = stageItems.reduce((sum, it) => sum + (it.valueNetto || 0), 0);
            const isRenaming = editingStageId === stage._id;
            const isConfirmingDelete = confirmDeleteStageId === stage._id;
            const stageMatItems = materialItemsByStage.get(stage._id) ?? [];

            const phaseIndicators = [
              { label: "Kompletacja", short: "komp.", color: "#facc15", active: Boolean(stage.kompletacjaStartDate && stage.kompletacjaEndDate) },
              { label: "Produkcja", short: "prod.", color: "#fb923c", active: Boolean((stage.productionStartDate && stage.productionEndDate) || (stage.startDate && stage.endDate)) },
              { label: "Gotowe do wydania", short: "got.", color: "#2dd4bf", active: Boolean(stage.readyForReleaseStartDate && stage.readyForReleaseEndDate) },
              { label: "Montaż", short: "mont.", color: "#34d399", active: Boolean(stage.assemblyStartDate && stage.assemblyEndDate) },
              { label: "Odbiór", short: "odb.", color: "#38bdf8", active: Boolean(stage.deliveryDate) },
            ];

            return (
              <div
                key={stage._id}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dropTargetKey !== stage._id) setDropTargetKey(stage._id);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setDropTargetKey(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropTargetKey(null);
                  const lps =
                    draggedLps.length > 0
                      ? draggedLps
                      : e.dataTransfer
                          .getData("text/plain")
                          .split(",")
                          .map(Number)
                          .filter((n) => !Number.isNaN(n));
                  setDraggedLps([]);
                  void handleMoveItems(stage._id, lps);
                }}
                style={{
                  borderRadius: 8,
                  border: isDropTarget
                    ? `2px solid ${color}`
                    : "1px solid var(--border-subtle)",
                  background: isDropTarget ? `${color}12` : "var(--bg-surface)",
                  overflow: "hidden",
                  transition: "border-color 0.12s, background 0.12s",
                }}
              >
                {/* Sprint-style header */}
                <div
                  style={{
                    padding: "9px 12px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    background: "var(--bg-surface)",
                    borderBottom: isCollapsed ? "none" : "1px solid var(--bg-elevated)",
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                    <button
                      type="button"
                      onClick={() => toggleSection(stage._id)}
                      style={{
                        background: "none",
                        border: "none",
                        color: "var(--text-muted)",
                        cursor: "pointer",
                        padding: 2,
                        display: "inline-flex",
                        alignItems: "center",
                      }}
                    >
                      {isCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                    </button>
                    <span
                      style={{
                        width: 9,
                        height: 9,
                        borderRadius: "50%",
                        background: color,
                        flexShrink: 0,
                      }}
                    />

                    {isRenaming ? (
                      <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                        <input
                          type="text"
                          value={editingStageName}
                          onChange={(e) => setEditingStageName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleRenameStage(stage._id);
                            if (e.key === "Escape") {
                              setEditingStageId(null);
                              setEditingStageName("");
                            }
                          }}
                          autoFocus
                          style={{
                            width: 180,
                            background: "var(--bg-base)",
                            border: "1px solid var(--border-subtle)",
                            color: "white",
                            borderRadius: 4,
                            padding: "2px 6px",
                            fontSize: 12.5,
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => void handleRenameStage(stage._id)}
                          style={{
                            padding: "2px 7px",
                            borderRadius: 4,
                            border: "1px solid var(--border-subtle)",
                            background: "#238636",
                            color: "white",
                            fontSize: 11,
                            cursor: "pointer",
                          }}
                        >
                          OK
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingStageId(null);
                            setEditingStageName("");
                          }}
                          style={{
                            padding: "2px 7px",
                            borderRadius: 4,
                            border: "1px solid var(--border-subtle)",
                            background: "var(--bg-elevated)",
                            color: "var(--text-secondary)",
                            fontSize: 11,
                            cursor: "pointer",
                          }}
                        >
                          Anuluj
                        </button>
                      </div>
                    ) : (
                      <>
                        <span style={{ fontWeight: 700, fontSize: 13.5, color: "var(--text-primary)" }}>
                          {stage.name}
                        </span>
                        <span
                          style={{
                            fontSize: 11,
                            color: "var(--text-muted)",
                            background: "var(--bg-base)",
                            border: "1px solid var(--border-subtle)",
                            borderRadius: 999,
                            padding: "1px 8px",
                          }}
                        >
                          {stageItems.length} poz.
                        </span>
                        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)" }}>
                          {formatCurrency(stageNetto)}
                        </span>
                      </>
                    )}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      {phaseIndicators.map((p) => (
                        <span
                          key={p.short}
                          title={`${p.label}: ${p.active ? "zaplanowane" : "niezaplanowane"}`}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 3,
                            fontSize: 10,
                            color: p.active ? "var(--text-secondary)" : "#484f58",
                          }}
                        >
                          <span
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: "50%",
                              background: p.active ? p.color : "var(--border-subtle)",
                            }}
                          />
                          {p.short}
                        </span>
                      ))}
                    </div>

                    <div style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                      <button
                        type="button"
                        disabled={stageIdx === 0}
                        onClick={() => void handleMoveStageOrder(stage._id, -1)}
                        title="Przesuń etap wyżej"
                        className="icon-btn"
                        style={{ padding: 3, color: stageIdx === 0 ? "var(--border-subtle)" : "var(--text-muted)" }}
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        disabled={stageIdx === stages.length - 1}
                        onClick={() => void handleMoveStageOrder(stage._id, 1)}
                        title="Przesuń etap niżej"
                        className="icon-btn"
                        style={{ padding: 3, color: stageIdx === stages.length - 1 ? "var(--border-subtle)" : "var(--text-muted)" }}
                      >
                        <ArrowDown size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => setMaterialPickerStageId(stage._id)}
                        title="Powiąż pozycje z zamówień"
                        style={{
                          padding: "2px 5px",
                          color: stageMatItems.length > 0 ? "#58a6ff" : "var(--text-muted)",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                          fontSize: 11,
                        }}
                      >
                        <Package size={13} />
                        {stageMatItems.length > 0 && <span>{stageMatItems.length}</span>}
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => {
                          setEditingStageId(stage._id);
                          setEditingStageName(stage.name);
                        }}
                        title="Zmień nazwę etapu"
                        style={{ padding: 3, color: "var(--text-muted)" }}
                      >
                        <I.edit s={13} />
                      </button>
                      {isConfirmingDelete ? (
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <button
                            type="button"
                            onClick={() => void handleRemoveStage(stage._id)}
                            style={{
                              padding: "2px 7px",
                              borderRadius: 4,
                              border: "1px solid rgba(248, 81, 73, 0.5)",
                              background: "rgba(248, 81, 73, 0.18)",
                              color: "var(--tone-danger)",
                              fontSize: 11,
                              fontWeight: 600,
                              cursor: "pointer",
                            }}
                          >
                            Usuń
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteStageId(null)}
                            style={{
                              padding: "2px 6px",
                              borderRadius: 4,
                              border: "1px solid var(--border-subtle)",
                              background: "var(--bg-elevated)",
                              color: "var(--text-secondary)",
                              fontSize: 11,
                              cursor: "pointer",
                            }}
                          >
                            Anuluj
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => setConfirmDeleteStageId(stage._id)}
                          title="Usuń etap (pozycje wrócą do Backlogu)"
                          style={{ padding: 3, color: "#ffb4af" }}
                        >
                          <I.trash s={13} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Stage items */}
                {!isCollapsed && (
                  <div>
                    {stageItems.length === 0 ? (
                      <div
                        style={{
                          padding: "16px 12px",
                          textAlign: "center",
                          color: "var(--text-dim)",
                          fontSize: 12,
                          background: "var(--bg-base)",
                        }}
                      >
                        Przeciągnij tutaj pozycje z Backlogu lub innego etapu
                      </div>
                    ) : (
                      stageItems.map((row) => renderJiraItemRow(row, stage._id))
                    )}
                    {stageMatItems.length > 0 && (
                      <div style={{ borderTop: "1px solid var(--bg-elevated)", background: "var(--bg-base)" }}>
                        <div
                          style={{
                            padding: "6px 12px",
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            fontSize: 10.5,
                            fontWeight: 600,
                            textTransform: "uppercase",
                            letterSpacing: "0.04em",
                            color: "var(--text-dim)",
                          }}
                        >
                          <Package size={12} />
                          Z zamówień ({stageMatItems.length})
                        </div>
                        {stageMatItems.map((mi) => {
                          const desc =
                            mi.description ||
                            mi.glassPosition ||
                            (mi.widthMm && mi.heightMm ? `${mi.widthMm} × ${mi.heightMm} mm` : "Pozycja");
                          const statusMeta =
                            mi.pickupStatus === "odebrane"
                              ? { label: "Odebrano", color: "#3fb950" }
                              : mi.pickupStatus === "czesciowo"
                                ? { label: `Częściowo ${mi.pickedQuantity}/${mi.quantity}`, color: "#d29922" }
                                : { label: "Oczekuje", color: "var(--text-muted)" };
                          return (
                            <div
                              key={`${mi.materialOrderId}:${mi.lp}`}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 10,
                                padding: "5px 12px 5px 30px",
                                borderTop: "1px solid var(--bg-surface)",
                                fontSize: 12,
                              }}
                            >
                              <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                                {mi.orderNumber}
                              </span>
                              <span style={{ fontSize: 11.5, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                                {mi.materialName} · {mi.supplierName}
                              </span>
                              <span style={{ color: "var(--text-primary)", flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--text-dim)", marginRight: 6 }}>
                                  Lp. {mi.lp}
                                </span>
                                {desc}
                              </span>
                              <span style={{ fontFamily: "var(--mono)", fontSize: 11.5, color: "var(--text-secondary)", whiteSpace: "nowrap" }}>
                                {mi.quantity} {mi.unit || "szt."}
                              </span>
                              <span style={{ fontSize: 11, fontWeight: 600, color: statusMeta.color, whiteSpace: "nowrap", minWidth: 70, textAlign: "right" }}>
                                {statusMeta.label}
                              </span>
                              <button
                                type="button"
                                className="icon-btn"
                                title="Odepnij od etapu"
                                onClick={() =>
                                  void unlinkMaterialItemMut({
                                    id: stage._id,
                                    materialOrderId: mi.materialOrderId,
                                    lp: mi.lp,
                                  }).catch((err) =>
                                    toast.error(err instanceof Error ? err.message : "Błąd odpinania")
                                  )
                                }
                                style={{ padding: 3, color: "var(--text-dim)" }}
                              >
                                <I.x s={12} />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Backlog (Unassigned items) */}
          {(() => {
            const isCollapsed = Boolean(collapsedSections["__backlog__"]);
            const isDropTarget = dropTargetKey === "__backlog__";
            const backlogNetto = backlogItems.reduce((sum, it) => sum + (it.valueNetto || 0), 0);

            return (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dropTargetKey !== "__backlog__") setDropTargetKey("__backlog__");
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setDropTargetKey(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropTargetKey(null);
                  const lps =
                    draggedLps.length > 0
                      ? draggedLps
                      : e.dataTransfer
                          .getData("text/plain")
                          .split(",")
                          .map(Number)
                          .filter((n) => !Number.isNaN(n));
                  setDraggedLps([]);
                  void handleMoveItems(null, lps);
                }}
                style={{
                  borderRadius: 8,
                  border: isDropTarget
                    ? "2px dashed #58a6ff"
                    : "1px dashed var(--border-subtle)",
                  background: isDropTarget ? "rgba(56, 139, 253, 0.08)" : "var(--bg-surface)",
                  overflow: "hidden",
                  transition: "border-color 0.12s, background 0.12s",
                }}
              >
                <div
                  style={{
                    padding: "9px 12px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    background: "var(--bg-surface)",
                    borderBottom: isCollapsed ? "none" : "1px solid var(--bg-elevated)",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => toggleSection("__backlog__")}
                      style={{
                        background: "none",
                        border: "none",
                        color: "var(--text-muted)",
                        cursor: "pointer",
                        padding: 2,
                        display: "inline-flex",
                        alignItems: "center",
                      }}
                    >
                      {isCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                    </button>
                    <span style={{ fontWeight: 700, fontSize: 13.5, color: "var(--text-secondary)" }}>
                      Backlog (Nieprzypisane)
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        color: "var(--text-muted)",
                        background: "var(--bg-base)",
                        border: "1px solid var(--border-subtle)",
                        borderRadius: 999,
                        padding: "1px 8px",
                      }}
                    >
                      {backlogItems.length} poz.
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)" }}>
                      {formatCurrency(backlogNetto)}
                    </span>
                  </div>

                  <button
                    type="button"
                    className="fluent-btn fluent-btn-sm"
                    disabled={creatingStage}
                    onClick={() => void handleCreateEmptyStage()}
                    style={{ display: "flex", alignItems: "center", gap: 4, background: "var(--bg-elevated)", color: "var(--text-primary)" }}
                  >
                    <Plus size={12} /> {creatingStage ? "Tworzenie..." : "Utwórz etap"}
                  </button>
                </div>

                {!isCollapsed && (
                  <div>
                    {items.length === 0 ? (
                      <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", fontSize: 12.5 }}>
                        Brak pozycji zlecenia
                      </div>
                    ) : backlogItems.length === 0 ? (
                      <div style={{ padding: "14px 12px", textAlign: "center", color: "var(--text-dim)", fontSize: 12, background: "var(--bg-base)" }}>
                        Wszystkie pozycje zostały przypisane do etapów (przeciągnij tutaj, aby odpiąć)
                      </div>
                    ) : (
                      backlogItems.map((row) => renderJiraItemRow(row, null))
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {isEditing && (
      <div style={{ overflowX: "auto" }}>
        <table className="qvm-items-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th className="qvm-th" style={{ width: 50 }}>Lp.</th>
              <th className="qvm-th">Opis</th>
              <th className="qvm-th" style={{ width: 90 }}>Ilość</th>
              <th className="qvm-th" style={{ width: 80 }}>Jedn.</th>
              <th className="qvm-th" style={{ width: 120 }}>Cena netto</th>
              <th className="qvm-th" style={{ width: 130 }}>Wartość netto</th>
              {isSuperAdmin && <th className="qvm-th" style={{ width: 110, textAlign: "center" }}>Akcja</th>}
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={isSuperAdmin ? 7 : 6} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>
                  Brak pozycji zlecenia
                </td>
              </tr>
            ) : (
              items.map((row) => {
                return (
                <tr
                  key={row.lp}
                  className="qvm-tr"
                >
                  <td className="qvm-td" style={{ color: "var(--text-muted)" }}>{row.lp}</td>
                  <td className="qvm-td">
                    <input
                      type="text"
                      value={row.description}
                        onChange={(e) => handleFieldChange(row.lp, "description", e.target.value)}
                        style={{ width: "100%", background: "var(--bg-base)", border: "1px solid var(--border-subtle)", color: "white", borderRadius: 4, padding: "4px 8px", fontSize: 13 }}
                        placeholder="Wpisz opis pozycji..."
                      />
                  </td>
                  <td className="qvm-td">
                    {isEditing ? (
                      <input
                        type="number"
                        value={row.quantity ?? ""}
                        onChange={(e) => handleFieldChange(row.lp, "quantity", e.target.value === "" ? null : Number(e.target.value))}
                        style={{ width: "100%", background: "var(--bg-base)", border: "1px solid var(--border-subtle)", color: "white", borderRadius: 4, padding: "4px 8px", fontSize: 13 }}
                      />
                    ) : (
                      row.quantity ?? "—"
                    )}
                  </td>
                  <td className="qvm-td">
                    {isEditing ? (
                      <input
                        type="text"
                        value={row.unit ?? ""}
                        onChange={(e) => handleFieldChange(row.lp, "unit", e.target.value === "" ? undefined : e.target.value)}
                        style={{ width: "100%", background: "var(--bg-base)", border: "1px solid var(--border-subtle)", color: "white", borderRadius: 4, padding: "4px 8px", fontSize: 13 }}
                        placeholder="szt."
                      />
                    ) : (
                      row.unit ?? "—"
                    )}
                  </td>
                  <td className="qvm-td">
                    {isEditing ? (
                      <input
                        type="number"
                        step="0.01"
                        value={row.priceNetto ?? ""}
                        onChange={(e) => handleFieldChange(row.lp, "priceNetto", e.target.value === "" ? null : Number(e.target.value))}
                        style={{ width: "100%", background: "var(--bg-base)", border: "1px solid var(--border-subtle)", color: "white", borderRadius: 4, padding: "4px 8px", fontSize: 13 }}
                      />
                    ) : (
                      row.priceNetto != null ? formatCurrency(row.priceNetto) : "—"
                    )}
                  </td>
                  <td className="qvm-td" style={{ fontWeight: 500 }}>
                    {formatCurrency(row.valueNetto || 0)}
                  </td>
                  {isSuperAdmin && (
                    <td className="qvm-td" style={{ textAlign: "center" }}>
                      {isEditing ? (
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ color: "#ffb4af" }}
                          onClick={() => handleRemoveItem(row.lp)}
                          title="Usuń pozycję"
                        >
                          <I.trash s={14} />
                        </button>
                      ) : confirmDeleteLp === row.lp ? (
                        <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <button
                            type="button"
                            disabled={deletingLp === row.lp}
                            onClick={() => void handleDirectDeleteItem(row.lp)}
                            style={{
                              padding: "2px 7px",
                              borderRadius: 4,
                              border: "1px solid rgba(248, 81, 73, 0.5)",
                              background: "rgba(248, 81, 73, 0.18)",
                              color: "var(--tone-danger)",
                              fontSize: 11,
                              fontWeight: 600,
                              cursor: deletingLp === row.lp ? "not-allowed" : "pointer",
                            }}
                          >
                            {deletingLp === row.lp ? "…" : "Usuń"}
                          </button>
                          <button
                            type="button"
                            disabled={deletingLp === row.lp}
                            onClick={() => setConfirmDeleteLp(null)}
                            style={{
                              padding: "2px 6px",
                              borderRadius: 4,
                              border: "1px solid var(--border-subtle)",
                              background: "var(--bg-elevated)",
                              color: "var(--text-secondary)",
                              fontSize: 11,
                              cursor: "pointer",
                            }}
                          >
                            Anuluj
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ color: "#ffb4af" }}
                          onClick={() => setConfirmDeleteLp(row.lp)}
                          title="Usuń pozycję (Super Admin)"
                        >
                          <I.trash s={14} />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}

      <div style={{ padding: 16, background: "var(--bg-surface)", borderTop: "1px solid var(--border-subtle)", display: "flex", justifyContent: "flex-end", gap: 24, fontSize: 13 }}>
        <div>Netto: <strong>{formatCurrency(totalNetto)}</strong></div>
        <div>VAT ({order.vatRate || 23}%): <strong>{formatCurrency(totalVat)}</strong></div>
        <div>Brutto: <strong style={{ color: "var(--tone-success)" }}>{formatCurrency(totalBrutto)}</strong></div>
      </div>
    </div>
  );
}

function OrderDeadlines({ orderId, order }: { orderId: Id<"orders">, order: any }) {
  const events = (useQuery(api.calendarEvents.listByOrder, { orderId }) as CalEvent[] | undefined) ?? [];
  const categories = (useQuery(api.calendarCategories.list, {}) as CalCategory[] | undefined) ?? [];
  const createForOrder = useMutation(api.calendarEvents.createForOrder);
  const updateForOrder = useMutation(api.calendarEvents.updateForOrder);
  const removeForOrder = useMutation(api.calendarEvents.removeForOrder);

  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState<Id<"calendarEvents"> | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ category: "", date: "", startTime: "09:00", endTime: "10:00", description: "" });

  const usedCodes = new Set(events.map((e) => e.category).filter(Boolean));
  const availableCats = categories.filter((c) => !usedCodes.has(c.code));
  const catByCode = new Map(categories.map((c) => [c.code, c]));

  function resetForm() {
    setForm({ category: availableCats[0]?.code ?? "", date: "", startTime: "09:00", endTime: "10:00", description: "" });
  }

  function startAdd() {
    setEditId(null);
    setForm({ category: availableCats[0]?.code ?? "", date: "", startTime: "09:00", endTime: "10:00", description: "" });
    setAdding(true);
  }

  function startEdit(ev: CalEvent) {
    setAdding(false);
    setEditId(ev._id);
    setForm({ category: ev.category ?? "", date: ev.date, startTime: ev.startTime, endTime: ev.endTime, description: ev.description ?? "" });
  }

  async function save() {
    if (!form.date) { toast.error("Podaj datę"); return; }
    setBusy(true);
    try {
      if (editId) {
        await updateForOrder({ id: editId, date: form.date, startTime: form.startTime, endTime: form.endTime, description: form.description || null });
      } else {
        if (!form.category) { toast.error("Wybierz kategorię"); setBusy(false); return; }
        await createForOrder({ orderId, category: form.category, date: form.date, startTime: form.startTime, endTime: form.endTime, description: form.description || undefined });
      }
      setAdding(false); setEditId(null); resetForm();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Błąd zapisu");
    } finally {
      setBusy(false);
    }
  }

  async function del(id: Id<"calendarEvents">) {
    try { await removeForOrder({ id }); } catch (e) { toast.error(e instanceof Error ? e.message : "Błąd"); }
  }

  const updateDates = useMutation(api.orders.updateDates);
  async function delOrderDate(type: "deadline" | "productionStartDate" | "productionEndDate" | "assemblyStartDate" | "assemblyEndDate" | "deliveryDate" | "acceptanceDate") {
    try {
      await updateDates({ id: orderId, [type]: null });
      toast.success("Usunięto termin");
    } catch(e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : "Błąd usuwania terminu");
    }
  }

  async function setOrderDateInline(type: "deadline" | "productionStartDate" | "productionEndDate" | "assemblyStartDate" | "assemblyEndDate" | "deliveryDate" | "acceptanceDate", val: string) {
    if (!val) return;
    try {
      await updateDates({ id: orderId, [type]: val });
      toast.success("Zapisano termin");
    } catch(e) {
      toast.error("Błąd zapisu terminu");
    }
  }

  const editing = adding || editId !== null;

  return (
    <CollapsibleSection
      title="Terminy"
      icon={<I.cal s={14} />}
      defaultOpen={false}
      action={
        !editing && (
          <button type="button" className="fluent-btn fluent-btn-primary fluent-btn-sm" onClick={startAdd}>
            <I.plus s={13} /> Dodaj wydarzenie
          </button>
        )
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {/* 1. Utworzenie zlecenia */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", background: "var(--bg-base)", border: "1px solid var(--bg-elevated)", borderLeft: `3px solid #d41d3c`, borderRadius: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#d41d3c", flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ fontSize: 13, color: "var(--text-primary)", fontWeight: 500, flexShrink: 0, width: 180 }}>
              Utworzenie zlecenia
            </div>
            <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>{formatEventDateTime(order.createdAt)}</span>
          </div>
        </div>

        {/* 2. Data akceptacji */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", background: "var(--bg-base)", border: "1px solid var(--bg-elevated)", borderLeft: `3px solid #d41d3c`, borderRadius: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#d41d3c", flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ fontSize: 13, color: "var(--text-primary)", fontWeight: 500, flexShrink: 0, width: 180 }}>
              Data akceptacji
            </div>
            {order.acceptanceDate ? (
              <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>{formatEventDate(order.acceptanceDate)}</span>
            ) : (
              <span style={{ color: "var(--text-muted)", fontWeight: 400, fontStyle: "italic" }}>— brak (automatyczna) —</span>
            )}
          </div>
          {order.acceptanceDate && (
            <button type="button" className="icon-btn" title="Usuń" style={{ color: "#ffb4af" }} onClick={() => void delOrderDate("acceptanceDate")}><I.trash s={13} /></button>
          )}
        </div>

        {/* 3. Produkcja (początek) */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", background: "var(--bg-base)", border: "1px solid var(--bg-elevated)", borderLeft: `3px solid #d41d3c`, borderRadius: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#d41d3c", flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ fontSize: 13, color: "var(--text-primary)", fontWeight: 500, flexShrink: 0, width: 180 }}>
              Produkcja (początek)
            </div>
            {order.productionStartDate ? (
              <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>{formatEventDate(order.productionStartDate)}</span>
            ) : (
              <input
                type="date"
                style={{ background: "var(--bg-base)", border: "1px solid var(--border-subtle)", color: "var(--text-primary)", borderRadius: 6, padding: "4px 8px", fontSize: 12, fontFamily: "inherit", width: 140 }}
                onChange={(e) => void setOrderDateInline("productionStartDate", e.target.value)}
              />
            )}
          </div>
          {order.productionStartDate && (
            <button type="button" className="icon-btn" title="Usuń" style={{ color: "#ffb4af" }} onClick={() => void delOrderDate("productionStartDate")}><I.trash s={13} /></button>
          )}
        </div>

        {/* 4. Produkcja (zakończenie) */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", background: "var(--bg-base)", border: "1px solid var(--bg-elevated)", borderLeft: `3px solid #d41d3c`, borderRadius: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#d41d3c", flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ fontSize: 13, color: "var(--text-primary)", fontWeight: 500, flexShrink: 0, width: 180 }}>
              Produkcja (zakończenie)
            </div>
            {order.productionEndDate ? (
              <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>{formatEventDate(order.productionEndDate)}</span>
            ) : (
              <input
                type="date"
                style={{ background: "var(--bg-base)", border: "1px solid var(--border-subtle)", color: "var(--text-primary)", borderRadius: 6, padding: "4px 8px", fontSize: 12, fontFamily: "inherit", width: 140 }}
                onChange={(e) => void setOrderDateInline("productionEndDate", e.target.value)}
              />
            )}
          </div>
          {order.productionEndDate && (
            <button type="button" className="icon-btn" title="Usuń" style={{ color: "#ffb4af" }} onClick={() => void delOrderDate("productionEndDate")}><I.trash s={13} /></button>
          )}
        </div>

        {/* 5. Montaż (rozpoczęcie) */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", background: "var(--bg-base)", border: "1px solid var(--bg-elevated)", borderLeft: `3px solid #8b5cf6`, borderRadius: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#8b5cf6", flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ fontSize: 13, color: "var(--text-primary)", fontWeight: 500, flexShrink: 0, width: 180 }}>
              Montaż (rozpoczęcie)
            </div>
            {order.assemblyStartDate ? (
              <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>{formatEventDate(order.assemblyStartDate)}</span>
            ) : (
              <input
                type="date"
                style={{ background: "var(--bg-base)", border: "1px solid var(--border-subtle)", color: "var(--text-primary)", borderRadius: 6, padding: "4px 8px", fontSize: 12, fontFamily: "inherit", width: 140 }}
                onChange={(e) => void setOrderDateInline("assemblyStartDate", e.target.value)}
              />
            )}
          </div>
          {order.assemblyStartDate && (
            <button type="button" className="icon-btn" title="Usuń" style={{ color: "#ffb4af" }} onClick={() => void delOrderDate("assemblyStartDate")}><I.trash s={13} /></button>
          )}
        </div>

        {/* 6. Montaż (zakończenie) */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", background: "var(--bg-base)", border: "1px solid var(--bg-elevated)", borderLeft: `3px solid #8b5cf6`, borderRadius: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#8b5cf6", flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ fontSize: 13, color: "var(--text-primary)", fontWeight: 500, flexShrink: 0, width: 180 }}>
              Montaż (zakończenie)
            </div>
            {order.assemblyEndDate ? (
              <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>{formatEventDate(order.assemblyEndDate)}</span>
            ) : (
              <input
                type="date"
                style={{ background: "var(--bg-base)", border: "1px solid var(--border-subtle)", color: "var(--text-primary)", borderRadius: 6, padding: "4px 8px", fontSize: 12, fontFamily: "inherit", width: 140 }}
                onChange={(e) => void setOrderDateInline("assemblyEndDate", e.target.value)}
              />
            )}
          </div>
          {order.assemblyEndDate && (
            <button type="button" className="icon-btn" title="Usuń" style={{ color: "#ffb4af" }} onClick={() => void delOrderDate("assemblyEndDate")}><I.trash s={13} /></button>
          )}
        </div>

        {/* 7. Data odbioru */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", background: "var(--bg-base)", border: "1px solid var(--bg-elevated)", borderLeft: `3px solid #d41d3c`, borderRadius: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#d41d3c", flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ fontSize: 13, color: "var(--text-primary)", fontWeight: 500, flexShrink: 0, width: 180 }}>
              Data odbioru
            </div>
            {order.deliveryDate ? (
              <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>{formatEventDate(order.deliveryDate)}</span>
            ) : (
              <input
                type="date"
                style={{ background: "var(--bg-base)", border: "1px solid var(--border-subtle)", color: "var(--text-primary)", borderRadius: 6, padding: "4px 8px", fontSize: 12, fontFamily: "inherit", width: 140 }}
                onChange={(e) => void setOrderDateInline("deliveryDate", e.target.value)}
              />
            )}
          </div>
          {order.deliveryDate && (
            <button type="button" className="icon-btn" title="Usuń" style={{ color: "#ffb4af" }} onClick={() => void delOrderDate("deliveryDate")}><I.trash s={13} /></button>
          )}
        </div>

        {/* Wydarzenia w kalendarzu */}
        {events.map((ev) => {
          const cat = ev.category ? catByCode.get(ev.category) : undefined;
          const color = cat?.color ?? ev.color ?? "#9ca3af";
          if (editId === ev._id) return <EventForm key={ev._id} form={form} setForm={setForm} categories={[]} lockCategory catColor={color} busy={busy} onSave={save} onCancel={() => { setEditId(null); resetForm(); }} />;
          return (
            <div key={ev._id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", background: "var(--bg-base)", border: "1px solid var(--bg-elevated)", borderLeft: `3px solid ${color}`, borderRadius: 6 }}>
              <span style={{ width: 10, height: 10, borderRadius: "50%", background: color, flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: "var(--text-primary)", fontWeight: 500 }}>
                  {cat?.name ?? ev.category ?? "Termin"}
                  <span style={{ color: "var(--text-muted)", fontWeight: 400, marginLeft: 8 }}>{formatEventDate(ev.date)} · {ev.startTime}–{ev.endTime}</span>
                </div>
                {ev.description && <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>{ev.description}</div>}
              </div>
              <button type="button" className="icon-btn" title="Edytuj" onClick={() => startEdit(ev)}><I.edit s={13} /></button>
              <button type="button" className="icon-btn" title="Usuń" style={{ color: "#ffb4af" }} onClick={() => void del(ev._id)}><I.trash s={13} /></button>
            </div>
          );
        })}

        {adding && (
          <EventForm form={form} setForm={setForm} categories={availableCats} busy={busy} onSave={save} onCancel={() => { setAdding(false); resetForm(); }} />
        )}
      </div>
    </CollapsibleSection>
  );
}

function EventForm({
  form, setForm, categories, lockCategory, catColor, busy, onSave, onCancel,
}: {
  form: { category: string; date: string; startTime: string; endTime: string; description: string };
  setForm: (f: { category: string; date: string; startTime: string; endTime: string; description: string }) => void;
  categories: CalCategory[];
  lockCategory?: boolean;
  catColor?: string;
  busy: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const inputStyle: React.CSSProperties = { background: "var(--bg-base)", border: "1px solid var(--border-subtle)", color: "white", borderRadius: 6, padding: "6px 8px", fontSize: 13, fontFamily: "inherit" };
  return (
    <div style={{ padding: 12, background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: 8, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        {!lockCategory ? (
          <label style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 160 }}>
            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Kategoria</span>
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} disabled={busy} style={inputStyle}>
              {categories.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </label>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 6, paddingBottom: 6 }}>
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: catColor }} />
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Edycja terminu</span>
          </div>
        )}
        <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Data</span>
          <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} disabled={busy} style={inputStyle} />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Od</span>
          <input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} disabled={busy} style={inputStyle} />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Do</span>
          <input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} disabled={busy} style={inputStyle} />
        </label>
      </div>
      <input type="text" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Opis (opcjonalnie)" disabled={busy} style={inputStyle} />
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button type="button" className="fluent-btn fluent-btn-ghost fluent-btn-sm" onClick={onCancel} disabled={busy}>Anuluj</button>
        <button type="button" className="fluent-btn fluent-btn-primary fluent-btn-sm" onClick={onSave} disabled={busy}>{busy ? "Zapisywanie…" : "Zapisz"}</button>
      </div>
    </div>
  );
}

export default function OrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromGantt = searchParams.get("from") === "gantt";
  const orderId = id as Id<"orders">;

  const order = useQuery(api.orders.get, { id: orderId });
  const updateOrderStatus = useMutation(api.orders.updateStatus);

  const quote = useQuery(
    api.quotes.get,
    order && order.quoteId ? { id: order.quoteId } : "skip"
  );

  const quoteActivities = useQuery(
    api.quoteActivity.list,
    order && order.quoteId ? { quoteId: order.quoteId } : "skip"
  ) ?? [];

  const orderActivities = useQuery(
    api.orderActivity.list,
    order ? { orderId: order._id } : "skip"
  ) ?? [];

  const activities = [...quoteActivities, ...orderActivities].sort((a, b) => b.createdAt - a.createdAt);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const initialTabParam = searchParams.get("tab");
  const [activeView, setActiveView] = useState<"szczegoly" | "pozycje" | "zamowienia">(
    initialTabParam === "zamowienia"
      ? "zamowienia"
      : initialTabParam === "pozycje"
        ? "pozycje"
        : "szczegoly"
  );
  const [showPreProdGantt, setShowPreProdGantt] = useState(false);

  // Liczba zadań przedprodukcyjnych dla tego zlecenia
  const preProdSteps = useQuery(api.orderPreProdSteps.list, { orderId });
  const preProdCount = preProdSteps?.filter((s) => !s.archived).length ?? 0;

  const archiveOrder = useMutation(api.orders.archive);
  const restoreOrder = useMutation(api.orders.restore);
  const removeOrder = useMutation(api.orders.remove);
  const setHideInGantt = useMutation(api.orders.setHideInGantt);
  const acceptPartnerOrder = useMutation(api.orders.acceptPartnerOrder);

  const [updating, setUpdating] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [isInvestmentOpen, setIsInvestmentOpen] = useState(false);

  // Rozciągana szerokość kolumny plików zapamiętywana osobno dla każdego zlecenia
  const filesColStorageKey = `exalco_order_files_col_width_${orderId}`;
  const DEFAULT_FILES_COL_WIDTH = 320;
  const MIN_FILES_COL_WIDTH = 240;
  const MAX_FILES_COL_WIDTH = 680;
  const [filesColWidth, setFilesColWidth] = useState<number>(DEFAULT_FILES_COL_WIDTH);
  const [isResizingFilesCol, setIsResizingFilesCol] = useState(false);
  const filesGridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(filesColStorageKey);
      if (saved) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed >= MIN_FILES_COL_WIDTH && parsed <= MAX_FILES_COL_WIDTH) {
          setFilesColWidth(parsed);
          return;
        }
      }
      setFilesColWidth(DEFAULT_FILES_COL_WIDTH);
    } catch {
      // ignore storage errors
    }
  }, [filesColStorageKey]);

  const handleFilesResizeStart = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsResizingFilesCol(true);
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    let latestWidth = filesColWidth;

    const onMove = (ev: PointerEvent) => {
      const grid = filesGridRef.current;
      if (!grid) return;
      const rect = grid.getBoundingClientRect();
      const dynamicMax = Math.min(MAX_FILES_COL_WIDTH, Math.max(MIN_FILES_COL_WIDTH, Math.floor(rect.width * 0.5)));
      const next = Math.round(Math.min(dynamicMax, Math.max(MIN_FILES_COL_WIDTH, ev.clientX - rect.left)));
      latestWidth = next;
      setFilesColWidth(next);
    };

    const onEnd = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      window.removeEventListener("blur", onEnd);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      setIsResizingFilesCol(false);
      try {
        window.localStorage.setItem(filesColStorageKey, String(latestWidth));
      } catch {
        // ignore storage errors
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    window.addEventListener("blur", onEnd);
  }, [filesColWidth, filesColStorageKey]);

  const handleFilesResizeReset = useCallback(() => {
    setFilesColWidth(DEFAULT_FILES_COL_WIDTH);
    try {
      window.localStorage.removeItem(filesColStorageKey);
    } catch {
      // ignore storage errors
    }
  }, [filesColStorageKey]);

  if (order === undefined) {
    return (
      <main className="fluent-content">
        <div className="quote-detail-missing">
          <div className="quote-detail-missing-title">Ładowanie zlecenia…</div>
        </div>
      </main>
    );
  }

  if (order === null) {
    return (
      <main className="fluent-content">
        <div className="quote-detail-missing">
          <div className="quote-detail-missing-title">Nie znaleziono zlecenia</div>
          <Link href="/admin/zlecenia" className="quote-detail-missing-link">
            ← Wróć do listy zleceń
          </Link>
        </div>
      </main>
    );
  }

  async function handleStatusChange(status: OrderStatus) {
    setUpdating(true);
    try {
      await updateOrderStatus({ id: orderId, status });
      toast.success("Status zlecenia został zaktualizowany");
    } catch (err: any) {
      toast.error(err.message || "Błąd zmiany statusu");
    } finally {
      setUpdating(false);
    }
  }

  async function handleAcceptPartnerOrder() {
    if (!order) return;
    setAccepting(true);
    try {
      await acceptPartnerOrder({ id: order._id });
      toast.success("Zlecenie partnerskie zostało zaakceptowane — możesz już zmieniać jego status");
    } catch (err: any) {
      toast.error(err.message || "Nie udało się zaakceptować zlecenia");
    } finally {
      setAccepting(false);
    }
  }

  async function confirmDelete() {
    if (!order) return;
    try {
      await removeOrder({ id: order._id });
      toast.success("Zlecenie zostało usunięte");
      router.push("/admin/zlecenia");
    } catch (e: any) {
      toast.error(e.message || "Błąd podczas usuwania zlecenia");
    }
  }

  async function confirmArchive() {
    if (!order) return;
    try {
      await archiveOrder({ id: order._id });
      toast.success("Zlecenie zostało zarchiwizowane");
      router.push("/admin/zlecenia");
    } catch (e: any) {
      toast.error(e.message || "Błąd podczas archiwizacji zlecenia");
    }
  }

  async function toggleArchive() {
    if (!order) return;
    if (order.archived) {
      try {
        await restoreOrder({ id: order._id });
        toast.success("Zlecenie zostało przywrócone");
      } catch (e: any) {
        toast.error(e.message || "Błąd podczas przywracania zlecenia");
      }
    } else {
      setConfirmArchiveOpen(true);
    }
  }

  async function toggleHideInGantt() {
    if (!order) return;
    const nextValue = !order.hideInGantt;
    try {
      await setHideInGantt({ id: order._id, hideInGantt: nextValue });
      toast.success(
        nextValue
          ? "Zlecenie ukryto w harmonogramie"
          : "Zlecenie przywrócono do harmonogramu"
      );
    } catch (e: any) {
      toast.error(e.message || "Błąd podczas zmiany widoczności w harmonogramie");
    }
  }

  const currentStatus = order.status as OrderStatus;
  const config = STATUS_CONFIG[currentStatus] ?? {
    label: currentStatus,
    color: "var(--text-muted)",
    bg: "rgba(139, 148, 158, 0.15)",
  };
  const statuses = Object.keys(STATUS_CONFIG) as OrderStatus[];
  const statusIndex = statuses.indexOf(currentStatus);

  const requiresPartnerAcceptance = needsPartnerAcceptance(order);

  const handleBack = () => {
    if (fromGantt) {
      router.push("/admin/harmonogram-etapow");
    } else {
      router.back();
    }
  };

  return (
    <>
      {showPreProdGantt && (
        <OrderPreProdGantt
          orderId={orderId}
          orderNumber={order.orderNumber}
          clientName={order.clientName}
          onClose={() => setShowPreProdGantt(false)}
        />
      )}
      <div className="fluent-ribbon">
        <RibbonGroup label="Nawigacja">
          <RibbonBtn
            icon={<I.arrowLeft s={22} />}
            label="Wróć"
            onClick={handleBack}
          />
        </RibbonGroup>
        {requiresPartnerAcceptance && (
          <RibbonGroup label="Partner">
            <RibbonBtn
              className="ribbon-btn--accept-cta"
              icon={<CheckCircle2 size={22} />}
              label={accepting ? "Akceptowanie…" : "Akceptacja"}
              disabled={accepting}
              title="Zaakceptuj zlecenie od zewnętrznego partnera, aby odblokować zmianę statusu"
              onClick={() => void handleAcceptPartnerOrder()}
            />
          </RibbonGroup>
        )}
        <RibbonGroup label="Widok">
          <RibbonBtn
            icon={<I.doc s={22} />}
            label="Szczegóły"
            active={activeView === "szczegoly"}
            onClick={() => setActiveView("szczegoly")}
          />
          <RibbonBtn
            icon={<I.box s={22} />}
            label={`Pozycje (${order.items?.length ?? 0})`}
            active={activeView === "pozycje"}
            onClick={() => setActiveView("pozycje")}
          />
          <RibbonBtn
            icon={<I.cal s={22} />}
            label={`Zadania${preProdCount > 0 ? ` (${preProdCount})` : " (0)"}`}
            onClick={() => setShowPreProdGantt(true)}
          />
          <RibbonBtn
            icon={<Package size={22} />}
            label="Zamówienia"
            active={activeView === "zamowienia"}
            onClick={() => setActiveView("zamowienia")}
          />
        </RibbonGroup>
        <RibbonGroup label="Operacje">
          <RibbonBtn
            icon={<I.link s={22} />}
            label="Otwórz folder"
            disabled={!(quote?.sharepoint?.webUrl || order.sharepoint?.webUrl)}
            onClick={() => {
              const url = quote?.sharepoint?.webUrl || order.sharepoint?.webUrl;
              if (url) window.open(url, "_blank");
            }}
          />
          <RibbonBtn
            icon={order.hideInGantt ? <EyeOff size={22} /> : <Eye size={22} />}
            label={order.hideInGantt ? "Ukryte w harm." : "Widoczne w harm."}
            active={Boolean(order.hideInGantt)}
            onClick={toggleHideInGantt}
          />
          <RibbonBtn
            icon={order.archived ? <I.arrowLeft s={22} /> : <I.archive s={22} />}
            label={order.archived ? "Przywróć" : "Archiwizuj"}
            onClick={toggleArchive}
          />
          <RibbonBtn
            icon={<I.trash s={22} />}
            label="Usuń"
            onClick={() => setConfirmDeleteOpen(true)}
          />
        </RibbonGroup>
      </div>

      {activeView === "pozycje" && (
        <main className="fluent-content" style={{ padding: "16px 24px" }}>
          <OrderItemsManager orderId={orderId} order={order} quote={quote} />
        </main>
      )}
      {activeView === "zamowienia" && (
        <main className="fluent-content" style={{ padding: "16px 24px" }}>
          <OrderSubOrdersView orderId={orderId} order={order} quote={quote} />
        </main>
      )}
      <main className="fluent-content" style={{ padding: "12px 24px 16px", display: activeView === "szczegoly" ? "flex" : "none", flexDirection: "column", gap: 12 }}>
        <OrderDetailHeader
          order={order}
          quote={quote as unknown as Quote | null | undefined}
          onStatusChange={handleStatusChange}
          updating={updating}
          onOpenInvestmentModal={() => setIsInvestmentOpen(true)}
        />

        <OrderMaterialsProgressBar
          orderId={orderId}
          onOpenOrdersTab={() => setActiveView("zamowienia")}
        />

        {/* Rozciągany układ z panelem plików po lewej (jak Eksplorator Windows) */}
        <div
          ref={filesGridRef}
          className="order-detail-resizable-grid"
          style={{ ["--files-col-width" as string]: `${filesColWidth}px` }}
        >
          {/* Kolumna 1: Pliki / SharePoint */}
          <div className="order-detail-files-col" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {quote?.sharepoint ? (
              <QuoteFileBrowser quote={quote} archived={false} />
            ) : order.sharepoint ? (
              <OrderFileBrowser order={order} archived={false} />
            ) : null}
          </div>

          {/* Uchwyt rozciągania kolumny plików */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Zmień szerokość panelu plików"
            title="Przeciągnij, aby zmienić szerokość panelu plików (podwójne kliknięcie przywraca domyślną)"
            className={`order-detail-splitter${isResizingFilesCol ? " is-dragging" : ""}`}
            onPointerDown={handleFilesResizeStart}
            onDoubleClick={handleFilesResizeReset}
          />

          {/* Kolumna środkowa: Notatki + Pozycje */}
          <div className="quote-widget-item order-detail-center-col" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="cal-card">
              <div className="cal-card-title">Notatki</div>
              <OrderLocationNoteCard
                investment={order.investment || quote?.investment}
                onOpenModal={() => setIsInvestmentOpen(true)}
              />
              <OrderNotesFeed orderId={orderId} archived={order.archived} />
            </div>
            
            <OrderItemsManager orderId={orderId} order={order} quote={quote} />
          </div>

          {/* Kolumna prawa: Finanse */}
          <div className="quote-widget-item order-detail-right-col" style={{ display: "flex", flexDirection: "column", gap: 14, paddingBottom: 84 }}>
            <OrderFinanceCard order={order} onOpenOrdersTab={() => setActiveView("zamowienia")} />
            <OrderFakturowniaCard order={order} />
          </div>
        </div>
      </main>

      <style jsx global>{`
        .order-details-summary-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 16px;
        }
        .order-details-columns {
          display: flex;
          gap: 20px;
          flex-wrap: wrap;
        }
        .order-fields-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 16px 20px;
          margin-top: 8px;
        }
        .order-field-label {
          font-size: 11px;
          color: var(--text-muted);
          text-transform: uppercase;
          letter-spacing: 0.05em;
          margin-bottom: 4px;
        }
        .order-field-value {
          font-size: 13.5px;
          color: var(--text-primary);
        }
        .order-activities-list {
          display: flex;
          flex-direction: column;
          gap: 12px;
          max-height: 400px;
          overflow-y: auto;
          padding-right: 4px;
        }
        .order-activity-item {
          background: var(--bg-base);
          border: 1px solid var(--bg-elevated);
          border-radius: 6px;
          padding: 10px;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .order-activity-header {
          display: flex;
          justify-content: space-between;
          font-size: 10.5px;
          color: var(--text-muted);
        }
        .order-activity-author {
          font-weight: 600;
        }
        .order-activity-title {
          font-weight: 500;
          font-size: 12.5px;
          color: var(--text-secondary);
        }
        .order-activity-detail {
          font-size: 11.5px;
          color: var(--text-muted);
        }
      `}</style>
      {isInvestmentOpen && quote && (
        <InvestmentModal
          quote={quote as unknown as Quote}
          archived={false}
          onClose={() => setIsInvestmentOpen(false)}
        />
      )}
      {confirmDeleteOpen && (
        <ConfirmDeleteModal
          orderId={order.orderNumber}
          clientName={order.clientName}
          onCancel={() => setConfirmDeleteOpen(false)}
          onConfirm={() => void confirmDelete()}
        />
      )}
      {confirmArchiveOpen && (
        <ConfirmArchiveModal
          orderId={order.orderNumber}
          clientName={order.clientName}
          onCancel={() => setConfirmArchiveOpen(false)}
          onConfirm={() => void confirmArchive()}
        />
      )}
    </>
  );
}
function ConfirmDeleteModal({
  orderId,
  clientName,
  onCancel,
  onConfirm,
}: {
  orderId: string;
  clientName: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onCancel();
    }
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onCancel]);

  return (
    <div
      className="fluent-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Usuń zlecenie"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="fluent-modal fluent-modal-sm">
        <header className="fluent-modal-head">
          <div className="fluent-modal-title">
            <span className="fluent-modal-title-icon fluent-modal-title-icon-danger">
              <I.trash s={16} sw={2.2} />
            </span>
            <span>Usuń zlecenie</span>
          </div>
          <button
            type="button"
            className="fluent-modal-close"
            onClick={onCancel}
            aria-label="Zamknij"
          >
            ×
          </button>
        </header>
        <div className="fluent-modal-body">
          <p className="fluent-modal-text">
            Czy na pewno chcesz usunąć zlecenie{" "}
            <strong>{orderId}</strong>
            {clientName ? (
              <>
                {" "}dla klienta <strong>{clientName}</strong>
              </>
            ) : null}
            ?
          </p>
          <p className="fluent-modal-text fluent-modal-text-muted">
            Tej operacji nie można cofnąć.
          </p>
        </div>
        <footer className="fluent-modal-foot">
          <button
            type="button"
            className="fluent-btn fluent-btn-ghost"
            onClick={onCancel}
            autoFocus
          >
            Nie
          </button>
          <button
            type="button"
            className="fluent-btn fluent-btn-danger"
            onClick={onConfirm}
          >
            <I.trash s={14} sw={2.2} />
            <span>Tak, usuń</span>
          </button>
        </footer>
      </div>
    </div>
  );
}

function ConfirmArchiveModal({
  orderId,
  clientName,
  onCancel,
  onConfirm,
}: {
  orderId: string;
  clientName: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !isLoading) onCancel();
    }
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onCancel, isLoading]);

  function handleConfirm() {
    setIsLoading(true);
    setTimeout(() => {
      onConfirm();
      setIsLoading(false);
    }, 300);
  }

  return (
    <div
      className="fluent-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Archiwizuj zlecenie"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isLoading) onCancel();
      }}
    >
      <div className="fluent-modal fluent-modal-sm">
        <header className="fluent-modal-head">
          <div className="fluent-modal-title">
            <span className="fluent-modal-title-icon">
              <I.archive s={16} sw={2.2} />
            </span>
            <span>Archiwizuj zlecenie</span>
          </div>
          <button
            type="button"
            className="fluent-modal-close"
            onClick={onCancel}
            aria-label="Zamknij"
            disabled={isLoading}
          >
            ×
          </button>
        </header>
        <div className="fluent-modal-body">
          <p className="fluent-modal-text">
            Na pewno archiwizować zlecenie{" "}
            <strong>{orderId}</strong>
            {clientName ? (
              <>
                {" "}dla klienta <strong>{clientName}</strong>
              </>
            ) : null}
            ?
          </p>
        </div>
        <footer className="fluent-modal-foot">
          <button
            type="button"
            className="fluent-btn fluent-btn-ghost"
            onClick={onCancel}
            autoFocus
            disabled={isLoading}
          >
            Nie
          </button>
          <button
            type="button"
            className="fluent-btn fluent-btn-primary"
            onClick={handleConfirm}
            disabled={isLoading}
          >
            {isLoading ? (
              <>
                <span className="spinner-small" aria-hidden="true" />
                <span>Archiwizuję…</span>
              </>
            ) : (
              <>
                <I.archive s={14} sw={2.2} />
                <span>Tak, archiwizuj</span>
              </>
            )}
          </button>
        </footer>
      </div>
    </div>
  );
}

