"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useRef, useState, useMemo } from "react";
import { useQuery, useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { I } from "../../_lib/icons";
import { CheckSquare, Square } from "lucide-react";
import {
  getProjectTypeStyle,
  QUOTE_STATUSES,
  QUOTE_STATUS_COLORS,
  ownerInitials,
  type Quote,
  type QuoteItem,
  type InvestmentInfo,
} from "../../_lib/quotes";
import { RibbonBtn, RibbonGroup } from "../../_components/ribbon";
import { OwnerNamesProvider, useOwnerName } from "../../_lib/owner-names";
import { InvestmentModal } from "./_components/investment-section";
import { QuoteValueSummary } from "./_components/quote-value-summary";
import { HelperQuestionsView, countAnsweredQuestions } from "./_components/helper-questions";
import { QuoteFileBrowser } from "./_components/quote-file-browser";
import { SharePointOcrModal } from "./_components/sharepoint-ocr-modal";
import { QuoteNotesFeed } from "./_components/quote-notes-feed";

type DetailTab = "szczegoly" | "pliki" | "pytania" | "pomiary" | "aktywnosc" | "powiazane";

const TABS: { id: DetailTab; label: string; icon: React.ReactNode }[] = [
  { id: "szczegoly", label: "Szczegóły", icon: <I.doc s={22} /> },
  { id: "pliki", label: "Pliki", icon: <I.paperclip s={22} /> },
];

export default function QuoteDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const code = decodeURIComponent(id);
  const quote = useQuery(api.quotes.getByCode, { code }) as Quote | null | undefined;
  const removeQuote = useMutation(api.quotes.remove);
  const archiveQuote = useMutation(api.quotes.archive);
  const restoreQuote = useMutation(api.quotes.restore);
  const router = useRouter();

  const versions = useQuery(
    api.quoteVersions.listByQuote,
    quote ? { quoteId: quote._id } : "skip"
  ) ?? [];
  const order = useQuery(
    api.orders.getByQuote,
    quote ? { quoteId: quote._id } : "skip"
  );
  const createOrder = useMutation(api.orders.create);

  const [activeTab, setActiveTab] = useState<DetailTab>("szczegoly");
  const [notesOpen, setNotesOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [confirmOrderOpen, setConfirmOrderOpen] = useState(false);
  const [isCreatingOrder, setIsCreatingOrder] = useState(false);

  const isArchived = quote?.archived === true;
  const acceptedVersion = versions.find((v: any) => v.status === "accepted");
  const hasItems = Boolean(
    (quote?.items && quote.items.length > 0) ||
      (acceptedVersion?.items && acceptedVersion.items.length > 0),
  );

  async function confirmCreateOrder() {
    if (!quote || (!acceptedVersion && quote.value == null)) return;
    if (!hasItems) {
      toast.error("Brak pozycji na wycenie — uzupełnij pozycje poprzez OCR bądź ręcznie.");
      return;
    }
    setIsCreatingOrder(true);
    try {
      await createOrder({
        quoteId: quote._id,
        quoteVersionId: acceptedVersion?._id,
      });
      toast.success("Pomyślnie utworzono zlecenie!");
      setConfirmOrderOpen(false);
      router.push("/admin/zlecenia");
    } catch (err: any) {
      toast.error(err.message || "Błąd podczas tworzenia zlecenia");
    } finally {
      setIsCreatingOrder(false);
    }
  }

  async function confirmDelete() {
    if (!quote) return;
    await removeQuote({ id: quote._id });
    setConfirmDeleteOpen(false);
    router.push(isArchived ? "/admin/archiwum" : "/admin/wyceny");
  }

  function toggleArchive() {
    if (!quote) return;
    if (isArchived) {
      void confirmRestore();
    } else {
      setConfirmArchiveOpen(true);
    }
  }

  async function confirmArchive() {
    if (!quote) return;
    await archiveQuote({ id: quote._id });
    setConfirmArchiveOpen(false);
    router.push("/admin/wyceny");
  }

  async function confirmRestore() {
    if (!quote) return;
    await restoreQuote({ id: quote._id });
    router.push("/admin/wyceny");
  }

  if (quote === undefined) {
    return (
      <>
        <QuoteDetailRibbon
          onBack={() => router.push("/admin/wyceny")}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onDelete={() => setConfirmDeleteOpen(true)}
          onArchive={toggleArchive}
          quote={undefined}
          archived={false}
          disabled
        />
        <main className="fluent-content">
          <div className="quote-detail-missing">
            <div className="quote-detail-missing-title">Ładowanie…</div>
          </div>
        </main>
      </>
    );
  }

  if (quote === null) {
    return (
      <>
        <QuoteDetailRibbon
          onBack={() => router.push("/admin/wyceny")}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onDelete={() => {}}
          onArchive={() => {}}
          quote={null}
          archived={false}
          disabled
        />
        <main className="fluent-content">
          <div className="quote-detail-missing">
            <div className="quote-detail-missing-title">Nie znaleziono wyceny</div>
            <div className="quote-detail-missing-id">ID: {code}</div>
            <Link href="/admin/wyceny" className="quote-detail-missing-link">
              ← Wróć do listy wycen
            </Link>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      {activeTab !== "pliki" && (
        <QuoteDetailRibbon
          onBack={() => router.push(isArchived ? "/admin/archiwum" : "/admin/wyceny")}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          notesOpen={notesOpen}
          onOpenNotes={() => setNotesOpen(true)}
          onDelete={() => setConfirmDeleteOpen(true)}
          onArchive={toggleArchive}
          quote={quote}
          archived={isArchived}
          order={order}
          acceptedVersion={acceptedVersion}
          hasItems={hasItems}
          onCreateOrder={() => setConfirmOrderOpen(true)}
        />
      )}
      <main
        className="fluent-content"
        style={activeTab === "pliki" ? { padding: "12px 16px", overflow: "hidden" } : undefined}
      >
        <QuoteDetailMain
          quote={quote}
          acceptedVersion={acceptedVersion}
          order={order}
          hasItems={hasItems}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onBack={() => router.push(isArchived ? "/admin/archiwum" : "/admin/wyceny")}
          archived={isArchived}
          onRestore={toggleArchive}
          notesOpen={notesOpen}
          onOpenNotes={() => setNotesOpen(true)}
          onCloseNotes={() => setNotesOpen(false)}
        />
      </main>
      {confirmDeleteOpen && (
        <ConfirmDeleteModal
          quoteId={quote.id}
          clientName={quote.contact.name}
          onCancel={() => setConfirmDeleteOpen(false)}
          onConfirm={() => void confirmDelete()}
        />
      )}
      {confirmArchiveOpen && (
        <ConfirmArchiveModal
          quoteId={quote.id}
          clientName={quote.contact.name}
          onCancel={() => setConfirmArchiveOpen(false)}
          onConfirm={() => void confirmArchive()}
        />
      )}
      {confirmOrderOpen && hasItems && (acceptedVersion || quote.value != null) && (
        <ConfirmOrderModal
          quoteId={quote.id}
          clientName={quote.contact.name}
          orderValue={acceptedVersion?.valueNetto ?? quote.value ?? 0}
          onCancel={() => setConfirmOrderOpen(false)}
          onConfirm={() => void confirmCreateOrder()}
          isLoading={isCreatingOrder}
        />
      )}
    </>
  );
}

function ConfirmDeleteModal({
  quoteId,
  clientName,
  onCancel,
  onConfirm,
}: {
  quoteId: string;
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
      aria-label="Usuń wycenę"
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
            <span>Usuń wycenę</span>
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
            Czy na pewno chcesz usunąć wycenę{" "}
            <strong>{quoteId}</strong>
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
  quoteId,
  clientName,
  onCancel,
  onConfirm,
}: {
  quoteId: string;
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
      aria-label="Archiwizuj wycenę"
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
            <span>Archiwizuj wycenę</span>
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
            Na pewno archiwizować wycenę{" "}
            <strong>{quoteId}</strong>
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

function QuoteDetailRibbon({
  onBack,
  activeTab,
  onTabChange,
  notesOpen,
  onOpenNotes,
  onDelete,
  onArchive,
  quote,
  archived,
  disabled,
  order,
  acceptedVersion,
  hasItems,
  onCreateOrder,
}: {
  onBack: () => void;
  activeTab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  notesOpen?: boolean;
  onOpenNotes?: () => void;
  onDelete: () => void;
  onArchive: () => void;
  quote?: Quote | null;
  archived: boolean;
  disabled?: boolean;
  order?: any;
  acceptedVersion?: any;
  hasItems?: boolean;
  onCreateOrder?: () => void;
}) {
  const router = useRouter();
  const answersData = useQuery(
    api.quoteQuestionAnswers.listByQuote,
    quote ? { quoteId: quote._id } : "skip"
  );
  const notesList = useQuery(
    api.quoteNotes.list,
    quote ? { quoteId: quote._id } : "skip"
  );
  const questionStats = useMemo(() => {
    if (!answersData) return null;
    return countAnsweredQuestions(
      answersData.groups as any,
      (answersData.answers ?? {}) as any
    );
  }, [answersData]);
  const questionsLabel =
    questionStats && questionStats.total > 0
      ? `Pytania (${questionStats.answered}/${questionStats.total})`
      : "Pytania";
  const notesCount =
    (notesList?.length ?? 0) + (quote?.investment?.notes?.trim() ? 1 : 0);
  const notesLabel = notesCount > 0 ? `Notatki (${notesCount})` : "Notatki";

  return (
    <div className="fluent-ribbon">
      <RibbonGroup label="Nawigacja">
        <RibbonBtn icon={<I.arrowLeft s={22} />} label="Wróć do listy" onClick={onBack} />
      </RibbonGroup>
      <RibbonGroup label="Wycena">
        {TABS.map((t) => (
          <RibbonBtn
            key={t.id}
            icon={t.icon}
            label={t.label}
            active={activeTab === t.id}
            disabled={disabled}
            onClick={() => onTabChange(t.id)}
          />
        ))}
        <RibbonBtn
          icon={<I.help s={22} />}
          label={questionsLabel}
          active={activeTab === "pytania"}
          disabled={disabled}
          onClick={() => onTabChange("pytania")}
        />
        <RibbonBtn
          icon={<I.edit s={22} />}
          label={notesLabel}
          active={notesOpen}
          disabled={disabled}
          onClick={onOpenNotes}
        />
      </RibbonGroup>
      {quote && order && (
        <RibbonGroup label="Powiązane">
          <RibbonBtn
            icon={<I.box s={22} />}
            label="Zlecenie"
            disabled={disabled}
            onClick={() => router.push(`/admin/zlecenia/${order._id}`)}
          />
        </RibbonGroup>
      )}
      <RibbonGroup label="Operacje">
        {quote && <SharepointRibbonBtn quote={quote} disabled={disabled} />}
        {quote && !order && (
          <RibbonBtn
            icon={<I.box s={22} />}
            label="Stwórz zlecenie"
            disabled={disabled || !hasItems || (!acceptedVersion && quote.value == null)}
            title={
              !hasItems
                ? "Brak pozycji na wycenie — uzupełnij pozycje poprzez OCR bądź ręcznie"
                : undefined
            }
            onClick={onCreateOrder}
          />
        )}
        <RibbonBtn
          icon={archived ? <I.arrowLeft s={22} /> : <I.archive s={22} />}
          label={archived ? "Przywróć" : "Archiwizuj"}
          disabled={disabled}
          onClick={onArchive}
        />
        <RibbonBtn
          icon={<I.trash s={22} />}
          label="Usuń"
          disabled={disabled}
          onClick={onDelete}
        />
      </RibbonGroup>
    </div>
  );
}

function QuoteLocationNoteCard({
  investment,
  onOpenModal,
}: {
  investment?: InvestmentInfo;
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
            color: "#fbbf24",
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
            color: "#fbbf24",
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

function QuoteNotesModal({
  quote,
  archived,
  onClose,
  onOpenInvestmentModal,
}: {
  quote: Quote;
  archived: boolean;
  onClose: () => void;
  onOpenInvestmentModal: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div
      className="fluent-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Notatki do wyceny"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="fluent-modal">
        <header className="fluent-modal-head">
          <div className="fluent-modal-title">
            <span className="fluent-modal-title-icon">
              <I.edit s={15} sw={2} />
            </span>
            <span>Notatki</span>
          </div>
          <button
            type="button"
            className="fluent-modal-close"
            onClick={onClose}
            aria-label="Zamknij"
          >
            ×
          </button>
        </header>
        <div className="fluent-modal-body">
          <QuoteLocationNoteCard
            investment={quote.investment}
            onOpenModal={() => {
              onClose();
              onOpenInvestmentModal();
            }}
          />
          <QuoteNotesFeed quoteId={quote._id} archived={archived} />
        </div>
      </div>
    </div>
  );
}

function QuoteFilesSideRibbon({
  quote,
  activeTab,
  onTabChange,
  onBack,
  notesOpen,
  onOpenNotes,
}: {
  quote: Quote;
  activeTab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  onBack: () => void;
  notesOpen: boolean;
  onOpenNotes: () => void;
}) {
  const answersData = useQuery(api.quoteQuestionAnswers.listByQuote, {
    quoteId: quote._id,
  });

  const questionStats = useMemo(() => {
    if (!answersData) return null;
    return countAnsweredQuestions(
      answersData.groups as any,
      (answersData.answers ?? {}) as any,
    );
  }, [answersData]);

  const spUrl =
    quote.sharepoint?.status === "created" ? quote.sharepoint.webUrl : undefined;

  return (
    <div className="quote-files-side-ribbon" role="navigation" aria-label="Nawigacja wyceny">
      <div className="quote-files-side-ribbon-grid">
        <button
          type="button"
          className="quote-files-side-ribbon-btn"
          onClick={onBack}
          title="Wróć do listy"
        >
          <I.arrowLeft s={17} />
          <span>Wróć</span>
        </button>

        <button
          type="button"
          className={`quote-files-side-ribbon-btn${activeTab === "szczegoly" ? " active" : ""}`}
          onClick={() => onTabChange("szczegoly")}
        >
          <I.doc s={17} />
          <span>Szczegóły</span>
        </button>

        <button
          type="button"
          className={`quote-files-side-ribbon-btn${activeTab === "pliki" ? " active" : ""}`}
          onClick={() => onTabChange("pliki")}
        >
          <I.paperclip s={17} />
          <span>Pliki</span>
        </button>

        <button
          type="button"
          className={`quote-files-side-ribbon-btn${activeTab === "pytania" ? " active" : ""}`}
          onClick={() => onTabChange("pytania")}
        >
          <I.help s={17} />
          <span>
            {questionStats && questionStats.total > 0
              ? `Pyt. (${questionStats.answered}/${questionStats.total})`
              : "Pytania"}
          </span>
        </button>

        <button
          type="button"
          className={`quote-files-side-ribbon-btn${notesOpen ? " active" : ""}`}
          onClick={onOpenNotes}
        >
          <I.edit s={17} />
          <span>Notatki</span>
        </button>
      </div>

      <div className="quote-files-side-ribbon-meta">
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
          <strong style={{ color: "var(--text-primary)", fontFamily: "var(--mono)", fontSize: 11 }}>
            {quote.id}
          </strong>
          <span style={{ opacity: 0.4 }}>·</span>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {quote.contact.name}
          </span>
        </div>

        {spUrl && (
          <a
            href={spUrl}
            target="_blank"
            rel="noreferrer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              color: "#60a5fa",
              fontSize: 11,
              textDecoration: "none",
              flexShrink: 0,
            }}
            title="Otwórz folder SharePoint"
          >
            <I.link s={12} />
            <span>SharePoint</span>
          </a>
        )}
      </div>
    </div>
  );
}

function QuoteItemsManager({
  quote,
  acceptedVersion,
  archived,
}: {
  quote: Quote;
  acceptedVersion?: {
    items?: QuoteItem[];
    vatRate?: number;
    valueNetto?: number;
    valueVat?: number;
    valueBrutto?: number;
    title?: string;
  };
  archived: boolean;
}) {
  const updateItems = useMutation(api.quotes.updateItems);

  const sourceItems = useMemo<QuoteItem[]>(() => {
    if (quote.items && quote.items.length > 0) return quote.items;
    if (acceptedVersion?.items && acceptedVersion.items.length > 0) {
      return acceptedVersion.items;
    }
    return [];
  }, [quote.items, acceptedVersion?.items]);

  const sourceVatRate = quote.vatRate ?? acceptedVersion?.vatRate ?? 23;

  const [isEditing, setIsEditing] = useState(false);
  const [ocrModalOpen, setOcrModalOpen] = useState(false);
  const [items, setItems] = useState<QuoteItem[]>(sourceItems);
  const [vatRate, setVatRate] = useState<number>(sourceVatRate);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isEditing) {
      setItems(sourceItems);
      setVatRate(sourceVatRate);
    }
  }, [sourceItems, sourceVatRate, isEditing]);

  function handleAddItem() {
    const nextLp = items.length > 0 ? Math.max(...items.map((i) => i.lp)) + 1 : 1;
    setItems([
      ...items,
      {
        lp: nextLp,
        description: "",
        quantity: 1,
        unit: "szt.",
        priceNetto: 0,
        valueNetto: 0,
      },
    ]);
  }

  function handleRemoveItem(lp: number) {
    const filtered = items.filter((i) => i.lp !== lp);
    const renumbered = filtered.map((item, idx) => ({
      ...item,
      lp: idx + 1,
    }));
    setItems(renumbered);
  }

  function handleFieldChange(lp: number, field: keyof QuoteItem, value: any) {
    setItems((prev) =>
      prev.map((item) => {
        if (item.lp !== lp) return item;
        const next = { ...item, [field]: value };
        if (field === "quantity" || field === "priceNetto") {
          const qty = field === "quantity" ? value : item.quantity;
          const price = field === "priceNetto" ? value : item.priceNetto;
          next.valueNetto = Number(((qty || 0) * (price || 0)).toFixed(2));
        }
        return next;
      }),
    );
  }

  async function handleSave() {
    setSaving(true);
    try {
      const validItems: QuoteItem[] = items.map((item, idx) => ({
        lp: idx + 1,
        description: item.description.trim() || "Pozycja bez nazwy",
        quantity: item.quantity != null ? Number(item.quantity) : null,
        unit: item.unit ? item.unit.trim() : undefined,
        priceNetto: item.priceNetto != null ? Number(item.priceNetto) : null,
        valueNetto: item.valueNetto != null ? Number(item.valueNetto) : null,
      }));
      await updateItems({ id: quote._id, items: validItems, vatRate });
      toast.success("Zapisano pozycje wyceny");
      setIsEditing(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Błąd zapisu pozycji");
    } finally {
      setSaving(false);
    }
  }

  async function handleApplyOcrItems(
    ocrItems: QuoteItem[],
    mode: "replace" | "append",
  ) {
    const base = mode === "append" ? sourceItems : [];
    const merged: QuoteItem[] = [...base, ...ocrItems].map((item, idx) => ({
      lp: idx + 1,
      description: item.description.trim() || "Pozycja bez nazwy",
      quantity: item.quantity != null ? Number(item.quantity) : null,
      unit: item.unit ? item.unit.trim() : undefined,
      priceNetto: item.priceNetto != null ? Number(item.priceNetto) : null,
      valueNetto: item.valueNetto != null ? Number(item.valueNetto) : null,
    }));
    await updateItems({ id: quote._id, items: merged, vatRate: sourceVatRate });
    toast.success(
      mode === "append" && base.length > 0
        ? `Dopisano ${ocrItems.length} pozycji z OCR`
        : `Zapisano ${ocrItems.length} pozycji z OCR`,
    );
  }

  const activeRows = isEditing ? items : sourceItems;
  const activeVat = isEditing ? vatRate : sourceVatRate;

  const totalNetto =
    activeRows.length > 0
      ? Number(activeRows.reduce((acc, item) => acc + (item.valueNetto || 0), 0).toFixed(2))
      : isEditing
        ? 0
        : (acceptedVersion?.valueNetto ?? quote.value ?? 0);
  const totalVat = Number(((totalNetto * activeVat) / 100).toFixed(2));
  const totalBrutto = Number((totalNetto + totalVat).toFixed(2));

  return (
    <div
      style={{
        background: "var(--bg-surface)",
        border: "1px solid var(--border-subtle)",
        borderRadius: 10,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "12px 16px",
          borderBottom: "1px solid var(--border-subtle)",
          background: "var(--bg-titlebar)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ color: "var(--text-muted)", display: "inline-flex" }}>
            <I.box s={14} />
          </span>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: "var(--text-secondary)",
              textTransform: "uppercase",
              letterSpacing: "0.04em",
            }}
          >
            Pozycje wyceny
          </span>
          {activeRows.length > 0 && (
            <span className="quote-files-count">{activeRows.length}</span>
          )}
        </div>

        {!archived &&
          (!isEditing ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="fluent-btn fluent-btn-primary fluent-btn-sm"
                onClick={() => setOcrModalOpen(true)}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <I.sparkles s={13} /> OCR z SharePoint
              </button>
              <button
                type="button"
                className="fluent-btn fluent-btn-sm"
                onClick={() => setIsEditing(true)}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <I.edit s={13} /> Edytuj pozycje
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--text-muted)" }}>
                <span>VAT:</span>
                <select
                  value={vatRate}
                  onChange={(e) => setVatRate(Number(e.target.value))}
                  disabled={saving}
                  style={{
                    background: "#0d1117",
                    border: "1px solid #30363d",
                    color: "#f0f6fc",
                    borderRadius: 4,
                    padding: "3px 8px",
                    fontSize: 12,
                  }}
                >
                  <option value={8}>8%</option>
                  <option value={23}>23%</option>
                  <option value={0}>0%</option>
                </select>
              </label>

              <button
                type="button"
                className="fluent-btn fluent-btn-sm"
                onClick={handleAddItem}
                disabled={saving}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  background: "#21262d",
                  color: "#c9d1d9",
                }}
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
                onClick={() => void handleSave()}
                disabled={saving}
              >
                {saving ? "Zapisywanie…" : "Zapisz"}
              </button>
            </div>
          ))}
      </div>

      <div style={{ overflowX: "auto" }}>
        <table className="qvm-items-table" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th className="qvm-th" style={{ width: 50 }}>Lp.</th>
              <th className="qvm-th">Opis</th>
              <th className="qvm-th" style={{ width: 95 }}>Ilość</th>
              <th className="qvm-th" style={{ width: 85 }}>Jedn.</th>
              <th className="qvm-th" style={{ width: 130 }}>Cena netto</th>
              <th className="qvm-th" style={{ width: 140 }}>Wartość netto</th>
              {isEditing && <th className="qvm-th" style={{ width: 60, textAlign: "center" }}>Akcja</th>}
            </tr>
          </thead>
          <tbody>
            {activeRows.length === 0 ? (
              <tr>
                <td colSpan={isEditing ? 7 : 6} style={{ textAlign: "center", padding: 28, color: "#8b949e", fontSize: 13 }}>
                  {isEditing
                    ? "Kliknij „+ Dodaj pozycję”, aby dodać pierwszy wiersz."
                    : "Brak pozycji wyceny — dodaj pozycje ręcznie lub wczytaj pliki z SharePointa przez OCR."}
                </td>
              </tr>
            ) : (
              activeRows.map((row) => (
                <tr key={row.lp} className="qvm-tr">
                  <td className="qvm-td" style={{ color: "#8b949e" }}>{row.lp}</td>
                  <td className="qvm-td">
                    {isEditing ? (
                      <input
                        type="text"
                        value={row.description}
                        onChange={(e) => handleFieldChange(row.lp, "description", e.target.value)}
                        style={{
                          width: "100%",
                          background: "#0d1117",
                          border: "1px solid #30363d",
                          color: "white",
                          borderRadius: 4,
                          padding: "4px 8px",
                          fontSize: 13,
                        }}
                        placeholder="Wpisz opis pozycji..."
                      />
                    ) : (
                      row.description
                    )}
                  </td>
                  <td className="qvm-td">
                    {isEditing ? (
                      <input
                        type="number"
                        step="any"
                        value={row.quantity ?? ""}
                        onChange={(e) =>
                          handleFieldChange(
                            row.lp,
                            "quantity",
                            e.target.value === "" ? null : Number(e.target.value),
                          )
                        }
                        style={{
                          width: "100%",
                          background: "#0d1117",
                          border: "1px solid #30363d",
                          color: "white",
                          borderRadius: 4,
                          padding: "4px 8px",
                          fontSize: 13,
                        }}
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
                        onChange={(e) =>
                          handleFieldChange(
                            row.lp,
                            "unit",
                            e.target.value === "" ? undefined : e.target.value,
                          )
                        }
                        style={{
                          width: "100%",
                          background: "#0d1117",
                          border: "1px solid #30363d",
                          color: "white",
                          borderRadius: 4,
                          padding: "4px 8px",
                          fontSize: 13,
                        }}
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
                        onChange={(e) =>
                          handleFieldChange(
                            row.lp,
                            "priceNetto",
                            e.target.value === "" ? null : Number(e.target.value),
                          )
                        }
                        style={{
                          width: "100%",
                          background: "#0d1117",
                          border: "1px solid #30363d",
                          color: "white",
                          borderRadius: 4,
                          padding: "4px 8px",
                          fontSize: 13,
                        }}
                      />
                    ) : row.priceNetto != null ? (
                      `${formatPLN(row.priceNetto)} PLN`
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="qvm-td" style={{ fontWeight: 600 }}>
                    {formatPLN(row.valueNetto || 0)} PLN
                  </td>
                  {isEditing && (
                    <td className="qvm-td" style={{ textAlign: "center" }}>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ color: "#ffb4af" }}
                        onClick={() => handleRemoveItem(row.lp)}
                        title="Usuń pozycję"
                      >
                        <I.trash s={14} />
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div
        style={{
          padding: "12px 16px",
          background: "#161b22",
          borderTop: "1px solid var(--border-subtle)",
          display: "flex",
          justifyContent: "flex-end",
          gap: 24,
          fontSize: 13,
          flexWrap: "wrap",
        }}
      >
        <div>
          Netto: <strong>{formatPLN(totalNetto)} PLN</strong>
        </div>
        <div>
          VAT ({activeVat}%): <strong>{formatPLN(totalVat)} PLN</strong>
        </div>
        <div>
          Brutto: <strong style={{ color: "#3fb950" }}>{formatPLN(totalBrutto)} PLN</strong>
        </div>
      </div>

      {ocrModalOpen && (
        <SharePointOcrModal
          quote={quote}
          existingItemsCount={sourceItems.length}
          vatRate={sourceVatRate}
          onClose={() => setOcrModalOpen(false)}
          onApplyItems={handleApplyOcrItems}
        />
      )}
    </div>
  );
}

function QuoteDetailMain({
  quote,
  acceptedVersion,
  order,
  hasItems,
  activeTab,
  onTabChange,
  onBack,
  archived,
  onRestore,
  notesOpen,
  onOpenNotes,
  onCloseNotes,
}: {
  quote: Quote;
  acceptedVersion?: any;
  order?: any;
  hasItems: boolean;
  activeTab: DetailTab;
  onTabChange: (tab: DetailTab) => void;
  onBack: () => void;
  archived: boolean;
  onRestore: () => void;
  notesOpen: boolean;
  onOpenNotes: () => void;
  onCloseNotes: () => void;
}) {
  const [isInvestmentOpen, setIsInvestmentOpen] = useState(false);

  return (
    <OwnerNamesProvider quotes={[quote]}>
      <div className="quote-detail">
        {archived && activeTab !== "pliki" && <ArchivedBanner onRestore={onRestore} />}
        {!archived && !order && !hasItems && activeTab !== "pliki" && (
          <div
            role="status"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
              padding: "10px 14px",
              marginBottom: 12,
              borderRadius: 8,
              background: "rgba(245, 158, 11, 0.12)",
              border: "1px solid rgba(245, 158, 11, 0.38)",
              color: "#fde68a",
              fontSize: 12.5,
            }}
          >
            <span>
              <strong style={{ color: "#fbbf24" }}>Brak pozycji na wycenie:</strong>{" "}
              aby przekształcić wycenę w zlecenie, uzupełnij pozycje poprzez <strong>OCR</strong> (zakładka Pliki) bądź <strong>ręcznie</strong>.
            </span>
            <button
              type="button"
              onClick={() => onTabChange("pliki")}
              style={{
                padding: "4px 10px",
                borderRadius: 6,
                border: "1px solid rgba(245, 158, 11, 0.45)",
                background: "rgba(245, 158, 11, 0.16)",
                color: "#fbbf24",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              Przejdź do plików (OCR) →
            </button>
          </div>
        )}
        {activeTab !== "pliki" && (
          <QuoteDetailHeader
            quote={quote}
            archived={archived}
            onOpenInvestmentModal={() => setIsInvestmentOpen(true)}
          />
        )}
        {activeTab === "pytania" ? (
          <div style={{ flex: 1, width: "100%", minWidth: 0 }}>
            <HelperQuestionsView
              quoteId={quote._id}
              archived={archived}
              onGoToDetails={() => onTabChange("szczegoly")}
            />
          </div>
        ) : activeTab === "pliki" ? (
          <div className="quote-detail-main">
            <QuoteFileBrowser
              quote={quote}
              archived={archived}
              layout="split"
              topSlot={
                <QuoteFilesSideRibbon
                  quote={quote}
                  activeTab={activeTab}
                  onTabChange={onTabChange}
                  onBack={onBack}
                  notesOpen={notesOpen}
                  onOpenNotes={onOpenNotes}
                />
              }
            />
          </div>
        ) : activeTab === "szczegoly" ? (
          <div className="quote-detail-main">
            <QuoteItemsManager
              quote={quote}
              acceptedVersion={acceptedVersion}
              archived={archived}
            />
          </div>
        ) : (
          <div className="quote-detail-main">
            {activeTab === "pomiary" && <TabPomiary quote={quote} />}
            {activeTab === "aktywnosc" && <TabAktywnosc quote={quote} />}
            {activeTab === "powiazane" && <TabPowiazane />}
          </div>
        )}
      </div>

      {notesOpen && (
        <QuoteNotesModal
          quote={quote}
          archived={archived}
          onClose={onCloseNotes}
          onOpenInvestmentModal={() => setIsInvestmentOpen(true)}
        />
      )}

      {isInvestmentOpen && (
        <InvestmentModal
          quote={quote}
          archived={archived}
          onClose={() => setIsInvestmentOpen(false)}
        />
      )}
    </OwnerNamesProvider>
  );
}

function ArchivedBanner({ onRestore }: { onRestore: () => void }) {
  return (
    <div className="quote-detail-archived-banner" role="status">
      <span className="quote-detail-archived-banner-icon" aria-hidden="true">
        <I.archive s={18} sw={2} />
      </span>
      <div className="quote-detail-archived-banner-text">
        <div className="quote-detail-archived-banner-title">
          Ta wycena jest w archiwum
        </div>
        <div className="quote-detail-archived-banner-sub">
          Tylko do odczytu — zmiany nie będą zapisywane.
        </div>
      </div>
      <button
        type="button"
        className="quote-detail-archived-banner-action"
        onClick={onRestore}
      >
        <span>Przywróć</span>
        <I.arrowLeft s={12} sw={2.2} />
      </button>
    </div>
  );
}

function formatPLN(value: number): string {
  return value.toLocaleString("pl-PL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function SharepointRibbonBtn({
  quote,
  disabled,
}: {
  quote: Quote;
  disabled?: boolean;
}) {
  const retry = useMutation(api.quotes.retrySharepoint);
  const [retrying, setRetrying] = useState(false);
  const sp = quote.sharepoint;

  async function handleRetry() {
    setRetrying(true);
    try {
      await retry({ id: quote._id });
    } finally {
      setRetrying(false);
    }
  }

  function handleOpen() {
    if (sp?.status === "created" && sp.webUrl) {
      window.open(sp.webUrl, "_blank");
    }
  }

  if (!sp) {
    return (
      <RibbonBtn
        icon={<I.plus s={22} />}
        label="Utwórz folder"
        disabled={disabled || retrying}
        onClick={handleRetry}
      />
    );
  }

  if (sp.status === "pending") {
    return (
      <RibbonBtn
        icon={<span className="spinner-small" aria-hidden />}
        label="Tworzenie…"
        disabled
      />
    );
  }

  if (sp.status === "created") {
    return (
      <RibbonBtn
        icon={<I.link s={22} />}
        label="Otwórz folder"
        disabled={disabled}
        onClick={handleOpen}
      />
    );
  }

  return (
    <RibbonBtn
      icon={<I.alert s={22} />}
      label="Ponów"
      disabled={disabled || retrying}
      onClick={handleRetry}
    />
  );
}


function QuoteClientNoteBanner({ quote }: { quote: Quote }) {
  const notes = useQuery(api.quoteNotes.list, { quoteId: quote._id }) ?? [];
  const clientNotes = notes.filter((n: any) => n.authorId === null);
  if (clientNotes.length === 0) return null;

  return (
    <div className="quote-client-note-banner">
      <span className="quote-client-note-banner-icon" aria-hidden>
        <I.doc s={13} sw={2} />
      </span>
      <div className="quote-client-note-banner-body">
        <span className="quote-client-note-banner-label">Notatka od klienta</span>
        {clientNotes.map((n: any) => (
          <p key={n._id as unknown as string} className="quote-client-note-banner-text">
            {n.text}
          </p>
        ))}
      </div>
    </div>
  );
}

function ClientContactStrip({ quote }: { quote: Quote }) {
  const router = useRouter();
  const ensureLink = useMutation(api.clients.ensureLinkedToQuote);
  const [linking, setLinking] = useState(false);
  const contact = quote.contact;
  const initials = ownerInitials(contact.name);
  const address = [contact.street, contact.postalCity].filter(Boolean).join(", ");
  const nip = contact.nip;
  const clientType = contact.clientType;
  const typeLabel = clientType === "business" ? "Firma" : clientType === "individual" ? "Osoba prywatna" : null;
  const phone = contact.phone;
  const email = contact.email;

  async function openClient() {
    if (linking) return;
    if ((quote as Quote & { clientId?: Id<"clients"> }).clientId) {
      router.push(`/admin/klienci/${(quote as Quote & { clientId?: Id<"clients"> }).clientId}`);
      return;
    }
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

  return (
    <button type="button" className="quote-detail-client-strip is-clickable" onClick={() => void openClient()} title="Otwórz szczegóły klienta" disabled={linking} style={{ padding: "4px 8px" }}>
      <span className="quote-detail-client-avatar" aria-hidden style={{ width: 26, height: 26, fontSize: 11 }}>{initials}</span>
      <span className="quote-detail-client-info" style={{ display: "flex", flexDirection: "column", gap: 1 }}>
        <span className="quote-detail-client-name" style={{ fontSize: 13, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }}>
          {contact.name}
          {typeLabel && (
            <span style={{ fontSize: 9, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 4, padding: "0 5px", color: "var(--text-muted)", fontWeight: 500 }}>
              {typeLabel}
            </span>
          )}
          <span className="quote-detail-client-arrow" aria-hidden><I.arrow s={10} sw={2} /></span>
        </span>
        {(nip || phone || address || email) && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 11, color: "var(--text-muted)", flexWrap: "wrap", fontWeight: 400 }}>
            {nip && <span>NIP: {nip}</span>}
            {address && <span>📍 {address}</span>}
            {phone && <span>📞 {phone}</span>}
            {email && <span>✉️ {email}</span>}
          </span>
        )}
      </span>
    </button>
  );
}

function QuoteDetailHeader({
  quote,
  archived,
  onOpenInvestmentModal,
}: {
  quote: Quote;
  archived: boolean;
  onOpenInvestmentModal?: () => void;
}) {
  const projectTypes = (useQuery(api.projectTypes.list) ?? []) as Array<{ name: string; color: string }>;
  const setStatusMutation = useMutation(api.quotes.setStatus);
  const statusIndex = QUOTE_STATUSES.indexOf(quote.status);
  const [idCopied, setIdCopied] = useState(false);
  const [isInvestmentOpen, setIsInvestmentOpen] = useState(false);

  const investmentLabel = quote.investment?.name
    ? quote.investment.name
    : quote.investment?.address
      ? quote.investment.address
      : "Ustaw lokalizację";

  async function copyId() {
    try {
      await navigator.clipboard.writeText(quote.id);
      setIdCopied(true);
      toast.success(`Skopiowano: ${quote.id}`);
      setTimeout(() => setIdCopied(false), 1400);
    } catch {
      toast.error("Nie udało się skopiować");
    }
  }

  async function handleStatusChange(newStatus: typeof QUOTE_STATUSES[number]) {
    try {
      await setStatusMutation({ id: quote._id, status: newStatus });
      toast.success(`Status zmieniony na „${newStatus}"`);
    } catch {
      toast.error("Nie udało się zmienić statusu");
    }
  }

  const updateCustomLabel = useMutation(api.quotes.updateCustomLabel);
  const updateValue = useMutation(api.quotes.updateValue);
  const [isEditingLabel, setIsEditingLabel] = useState(false);
  const [tempLabel, setTempLabel] = useState("");
  const ignoreBlurLabelRef = useRef(false);

  const [isEditingValue, setIsEditingValue] = useState(false);
  const [tempValue, setTempValue] = useState("");
  const ignoreBlurValueRef = useRef(false);

  const ownerName = useOwnerName(quote);

  async function handleSaveLabel() {
    const cleaned = tempLabel.trim() || undefined;
    if ((cleaned ?? undefined) === (quote.customLabel ?? undefined)) {
      setIsEditingLabel(false);
      return;
    }
    setIsEditingLabel(false);
    try {
      await updateCustomLabel({ id: quote._id, customLabel: cleaned });
      toast.success("Zaktualizowano wyróżnik B2B");
    } catch {
      toast.error("Nie udało się zaktualizować wyróżnika B2B");
    }
  }

  async function handleSaveValue() {
    if (tempValue.trim() === "") {
      setIsEditingValue(false);
      return;
    }
    const cleanVal = tempValue.replace(/\s/g, "").replace(",", ".");
    const parsed = Number(cleanVal);
    if (isNaN(parsed) || parsed < 0) {
      toast.error("Podaj poprawną wartość nieujemną");
      return;
    }
    if (parsed === quote.value) {
      setIsEditingValue(false);
      return;
    }
    setIsEditingValue(false);
    try {
      await updateValue({ id: quote._id, value: parsed });
      toast.success("Zaktualizowano wartość wyceny");
    } catch {
      toast.error("Błąd zapisu wartości");
    }
  }

  const hasValue = quote.value !== null && quote.value !== undefined;

  return (
    <div className="quote-detail-header" style={{ padding: "12px 16px 10px", gap: 10 }}>
      <div className="quote-detail-header-row" style={{ gap: 12, alignItems: "center" }}>
        <div className="quote-detail-header-main" style={{ gap: 4 }}>
          <div className="quote-detail-hero" style={{ alignItems: "center", gap: 8 }}>
            <button
              type="button"
              className={`quote-detail-id-pill${idCopied ? " is-copied" : ""}`}
              onClick={() => void copyId()}
              title="Kliknij, aby skopiować ID"
              aria-label={`Skopiuj ID wyceny ${quote.id}`}
              style={{ padding: "4px 8px" }}
            >
              <span className="quote-detail-id-label" style={{ fontSize: 9 }}>ID wyceny</span>
              <span className="quote-detail-id-value" style={{ fontSize: 13, fontWeight: 700 }}>{quote.id}</span>
              <span className="quote-detail-id-icon" aria-hidden>
                {idCopied ? <I.check s={12} sw={2.4} /> : <I.doc s={12} />}
              </span>
            </button>
            <ClientContactStrip quote={quote} />
            <button
              type="button"
              className="quote-detail-investment-trigger"
              onClick={() => {
                if (onOpenInvestmentModal) {
                  onOpenInvestmentModal();
                } else {
                  setIsInvestmentOpen(true);
                }
              }}
              title="Pokaż lokalizację inwestycji"
              aria-label="Lokalizacja inwestycji"
              style={{ padding: "4px 8px", fontSize: 12 }}
            >
              <span className="quote-detail-investment-trigger-icon">
                <I.pin s={13} sw={2} />
              </span>
              <span className="quote-detail-investment-trigger-value">
                {investmentLabel}
              </span>
              {quote.investment?.notes?.trim() && (
                <span
                  style={{
                    fontSize: "10px",
                    fontWeight: 600,
                    background: "rgba(245, 158, 11, 0.2)",
                    color: "#fbbf24",
                    border: "1px solid rgba(245, 158, 11, 0.4)",
                    padding: "1px 5px",
                    borderRadius: "4px",
                    marginLeft: "4px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "2px",
                  }}
                  title="Lokalizacja zawiera notatkę"
                >
                  📝 z notatką
                </span>
              )}
            </button>
            {isEditingLabel ? (
              <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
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
                      void handleSaveLabel();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      ignoreBlurLabelRef.current = true;
                      setIsEditingLabel(false);
                    }
                  }}
                  placeholder="Wpisz wyróżnik B2B (np. inwestycję)..."
                  className="fluent-input"
                  style={{ padding: "3px 8px", fontSize: "11px", width: "200px", borderLeft: "3px solid var(--accent-primary)" }}
                  autoFocus
                />
              </div>
            ) : (
              <div
                onClick={() => {
                  if (archived) return;
                  ignoreBlurLabelRef.current = false;
                  setTempLabel(quote.customLabel || "");
                  setIsEditingLabel(true);
                }}
                style={{
                  cursor: archived ? "default" : "pointer",
                  display: "inline-flex",
                  alignItems: "center"
                }}
                title={archived ? undefined : "Kliknij, aby edytować wyróżnik B2B"}
              >
                {quote.customLabel ? (
                  <span
                    style={{
                      fontSize: "10.5px",
                      fontWeight: "bold",
                      textTransform: "uppercase",
                      color: "var(--accent-primary)",
                      background: "var(--accent-soft)",
                      border: "1px solid var(--accent-line)",
                      padding: "2px 8px",
                      borderRadius: "5px",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      boxShadow: "0 1px 2px rgba(0,0,0,0.15)",
                      transition: "all 0.15s ease"
                    }}
                  >
                    <strong>{quote.customLabel}</strong>
                  </span>
                ) : (
                  <span
                    style={{
                      fontSize: "10.5px",
                      color: "var(--text-muted)",
                      fontStyle: "italic",
                      padding: "2px 6px",
                      border: "1px dashed var(--border-color)",
                      borderRadius: "5px",
                      background: "rgba(0,0,0,0.02)",
                      transition: "all 0.15s ease"
                    }}
                  >
                    🏷️ + Tekst własny (B2B)
                  </span>
                )}
              </div>
            )}
            {quote.projectType.length > 0 && (
              <div className="quote-detail-hero-types">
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
                        fontSize: 11,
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
        </div>
        <div className="quote-detail-header-meta" style={{ gap: 12, alignItems: "center" }}>
          <div className="quote-detail-meta-item">
            <div className="quote-detail-meta-label" style={{ fontSize: 10 }}>Wartość</div>
            <div className="quote-detail-meta-value">
              {isEditingValue ? (
                <div style={{ display: "flex", gap: "4px", alignItems: "center" }}>
                  <input
                    type="text"
                    value={tempValue}
                    onChange={(e) => setTempValue(e.target.value)}
                    onBlur={() => {
                      if (ignoreBlurValueRef.current) return;
                      void handleSaveValue();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleSaveValue();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        ignoreBlurValueRef.current = true;
                        setIsEditingValue(false);
                      }
                    }}
                    placeholder="Kwota..."
                    className="fluent-input"
                    style={{ padding: "2px 5px", fontSize: "11px", width: "80px", textAlign: "right" }}
                    autoFocus
                  />
                  <span style={{ fontSize: "10px", color: "var(--text-muted)", marginRight: "2px" }}>PLN</span>
                </div>
              ) : (
                <div
                  onClick={() => {
                    if (archived) return;
                    ignoreBlurValueRef.current = false;
                    setTempValue(quote.value !== null && quote.value !== undefined ? String(quote.value) : "");
                    setIsEditingValue(true);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "4px",
                    cursor: archived ? "default" : "pointer",
                    padding: "1px 4px",
                    borderRadius: "4px",
                    transition: "background 0.15s ease"
                  }}
                  title={archived ? undefined : "Kliknij, aby edytować wartość netto"}
                >
                  {hasValue ? (
                    <>
                      <span className="quote-detail-meta-num" style={{ fontSize: 14, fontWeight: 700 }}>{formatPLN(quote.value!)}</span>
                      <span className="quote-detail-meta-unit" style={{ fontSize: 11 }}>PLN</span>
                    </>
                  ) : (
                    <span className="quote-detail-meta-empty" style={{ fontSize: 11 }}>— brak —</span>
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="quote-detail-meta-divider" />
          <div className="quote-detail-meta-item">
            <div className="quote-detail-meta-label" style={{ fontSize: 10 }}>Opiekun</div>
            <OwnerEditor quote={quote} ownerName={ownerName} disabled={archived} />
          </div>
        </div>
      </div>
      <QuoteStatusPipeline
        currentIndex={statusIndex}
        disabled={archived}
        onStatusChange={handleStatusChange}
        isCompact={true}
      />
      {isInvestmentOpen && (
        <InvestmentModal
          quote={quote}
          archived={archived}
          onClose={() => setIsInvestmentOpen(false)}
        />
      )}
    </div>
  );
}

function OwnerEditor({
  quote,
  ownerName,
  disabled,
}: {
  quote: Quote;
  ownerName: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  type AssignableUser = { _id: Id<"users">; name: string | null; email: string | null };
  const assignable =
    (useQuery(api.users.listAssignable, open ? {} : "skip") as
      | AssignableUser[]
      | undefined) ?? [];

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (!wrapperRef.current) return;
      if (!wrapperRef.current.contains(e.target as Node)) setOpen(false);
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

  const setOwner = useMutation(api.quotes.setOwner);

  function assign(userId: Id<"users">) {
    if (quote.ownerId === userId) {
      setOpen(false);
      return;
    }
    void setOwner({ id: quote._id, ownerId: userId });
    setOpen(false);
  }

  return (
    <div className="quote-detail-meta-owner-wrap" ref={wrapperRef}>
      <button
        type="button"
        className="quote-detail-meta-value quote-detail-meta-owner quote-detail-meta-owner-trigger"
        onClick={() => !disabled && setOpen((v) => !v)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="kanban-card-owner-avatar">{ownerInitials(ownerName)}</span>
        <span className="quote-detail-meta-num">{ownerName}</span>
        {!disabled && (
          <span className="quote-detail-meta-owner-caret" aria-hidden>
            ▾
          </span>
        )}
      </button>
      {open && (
        <div
          className="quote-detail-meta-owner-popover"
          role="listbox"
          aria-label="Wybierz opiekuna"
        >
          {assignable.length === 0 ? (
            <div className="quote-detail-meta-owner-empty">
              Brak użytkowników z rolą admin lub sales.
            </div>
          ) : (
            assignable.map((u) => {
              const label = u.name?.trim() || u.email?.trim() || "—";
              const active = quote.ownerId === u._id;
              return (
                <button
                  key={u._id as unknown as string}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`quote-detail-meta-owner-option${
                    active ? " is-active" : ""
                  }`}
                  onClick={() => assign(u._id)}
                >
                  <span className="kanban-card-owner-avatar">
                    {ownerInitials(label)}
                  </span>
                  <span>{label}</span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

function QuoteStatusPipeline({
  currentIndex,
  disabled,
  onStatusChange,
  isCompact,
}: {
  currentIndex: number;
  disabled?: boolean;
  onStatusChange?: (status: typeof QUOTE_STATUSES[number]) => void;
  isCompact?: boolean;
}) {
  return (
    <div className={`quote-detail-pipeline${isCompact ? " is-compact" : ""}`} aria-label="Status pipeline">
      {QUOTE_STATUSES.map((status, idx) => {
        const done = idx < currentIndex;
        const current = idx === currentIndex;
        const color = QUOTE_STATUS_COLORS[status];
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
              style={current ? { background: color, borderColor: color } : done ? { borderColor: color } : undefined}
              title={clickable ? `Ustaw status: ${status}` : undefined}
            >
              {done ? <I.check s={isCompact ? 8 : 11} sw={2.4} /> : <span className="quote-detail-pipeline-dot" />}
            </button>
            <div className="quote-detail-pipeline-label" style={current ? { color } : undefined}>
              {status}
            </div>
            {idx < QUOTE_STATUSES.length - 1 && (
              <div className={`quote-detail-pipeline-bar${idx < currentIndex ? " is-done" : ""}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function QuoteInfoCard({ quote, archived }: { quote: Quote; archived: boolean }) {
  const projectTypes = (useQuery(api.projectTypes.list) ?? []) as Array<{ name: string; color: string }>;
  const setStatusMutation = useMutation(api.quotes.setStatus);
  const statusIndex = QUOTE_STATUSES.indexOf(quote.status);
  const [idCopied, setIdCopied] = useState(false);
  const [isInvestmentOpen, setIsInvestmentOpen] = useState(false);

  const investmentLabel = quote.investment?.name
    ? quote.investment.name
    : quote.investment?.address
      ? quote.investment.address
      : "Ustaw lokalizację";

  async function copyId() {
    try {
      await navigator.clipboard.writeText(quote.id);
      setIdCopied(true);
      toast.success(`Skopiowano: ${quote.id}`);
      setTimeout(() => setIdCopied(false), 1400);
    } catch {
      toast.error("Nie udało się skopiować");
    }
  }

  async function handleStatusChange(newStatus: typeof QUOTE_STATUSES[number]) {
    try {
      await setStatusMutation({ id: quote._id, status: newStatus });
      toast.success(`Status zmieniony na „${newStatus}"`);
    } catch {
      toast.error("Nie udało się zmienić statusu");
    }
  }

  return (
    <Section title="Informacje podstawowe" icon={<I.doc s={14} />}>
      <div className="quote-detail-info-card-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        <div className="quote-detail-hero" style={{ marginBottom: "4px" }}>
          <button
            type="button"
            className={`quote-detail-id-pill${idCopied ? " is-copied" : ""}`}
            onClick={() => void copyId()}
            title="Kliknij, aby skopiować ID"
            aria-label={`Skopiuj ID wyceny ${quote.id}`}
          >
            <span className="quote-detail-id-label">ID</span>
            <span className="quote-detail-id-value" style={{ fontSize: "16px" }}>{quote.id}</span>
            <span className="quote-detail-id-icon" aria-hidden>
              {idCopied ? <I.check s={12} sw={2.4} /> : <I.doc s={12} />}
            </span>
          </button>
          <button
            type="button"
            className="quote-detail-investment-trigger"
            onClick={() => setIsInvestmentOpen(true)}
            title="Pokaż lokalizację inwestycji"
            aria-label="Lokalizacja inwestycji"
          >
            <span className="quote-detail-investment-trigger-icon">
              <I.pin s={12} sw={2} />
            </span>
            <span className="quote-detail-investment-trigger-value" style={{ fontSize: "11px" }}>
              {investmentLabel}
            </span>
            {quote.investment?.notes?.trim() && (
              <span
                style={{
                  fontSize: "10px",
                  fontWeight: 600,
                  background: "rgba(245, 158, 11, 0.2)",
                  color: "#fbbf24",
                  border: "1px solid rgba(245, 158, 11, 0.4)",
                  padding: "1px 5px",
                  borderRadius: "4px",
                  marginLeft: "4px",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "2px",
                }}
                title="Lokalizacja zawiera notatkę"
              >
                📝 z notatką
              </span>
            )}
          </button>
        </div>
        <div className="quote-detail-hero-types" style={{ marginBottom: "4px" }}>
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
        <ClientContactStrip quote={quote} />

        <div style={{ borderTop: "1px solid var(--border-subtle)", marginTop: "4px", paddingTop: "12px" }} />
        <QuoteStatusPipeline
          currentIndex={statusIndex}
          disabled={archived}
          onStatusChange={handleStatusChange}
          isCompact={true}
        />
      </div>

      {isInvestmentOpen && (
        <InvestmentModal
          quote={quote}
          archived={archived}
          onClose={() => setIsInvestmentOpen(false)}
        />
      )}
    </Section>
  );
}

function QuoteMetaCard({ quote, archived }: { quote: Quote; archived: boolean }) {
  const hasValue = quote.value !== null;
  const ownerName = useOwnerName(quote);

  return (
    <Section title="Parametry wyceny" icon={<I.pln s={14} />}>
      <div className="quote-detail-grid-meta-card" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        <div className="quote-detail-meta-item">
          <div className="quote-detail-meta-label">Wartość</div>
          <div className="quote-detail-meta-value" style={{ borderBottom: "none", paddingBottom: 0 }}>
            {hasValue ? (
              <>
                <span className="quote-detail-meta-num">{formatPLN(quote.value!)}</span>
                <span className="quote-detail-meta-unit">PLN</span>
              </>
            ) : (
              <span className="quote-detail-meta-empty">— brak —</span>
            )}
          </div>
        </div>
        <div style={{ borderTop: "1px solid var(--border-subtle)" }} />
        <div className="quote-detail-meta-item">
          <div className="quote-detail-meta-label">Opiekun</div>
          <OwnerEditor quote={quote} ownerName={ownerName} disabled={archived} />
        </div>
      </div>
    </Section>
  );
}

function Section({
  title,
  icon,
  children,
  action,
  bodyClassName,
}: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  action?: React.ReactNode;
  bodyClassName?: string;
}) {
  return (
    <section className="quote-detail-section">
      <header className="quote-detail-section-head">
        <div className="quote-detail-section-title">
          {icon && <span className="quote-detail-section-icon">{icon}</span>}
          <span>{title}</span>
        </div>
        {action && <div className="quote-detail-section-action">{action}</div>}
      </header>
      <div className={`quote-detail-section-body${bodyClassName ? ` ${bodyClassName}` : ""}`}>
        {children}
      </div>
    </section>
  );
}

function TabSzczegoly({
  quote,
  archived,
}: {
  quote: Quote;
  archived: boolean;
}) {
  void archived;
  return (
    <div className="quote-detail-stack">
      <Section title="Wartość oferty" icon={<I.pln s={14} />}>
        <QuoteValueSummary quoteId={quote._id} value={quote.value} />
      </Section>
    </div>
  );
}

function TabPomiary({ quote }: { quote: Quote }) {
  const needsMeasurement = quote.status === "Pomiary i uzgodnienia" || quote.status === "Kontakt z klientem";
  return (
    <div className="quote-detail-stack">
      <Section title="Pomiary" icon={<I.ruler s={14} />}>
        <div className="quote-detail-empty">
          <div className="quote-detail-empty-title">
            {needsMeasurement ? "Pomiar do zaplanowania" : "Brak zaplanowanych pomiarów"}
          </div>
          <div className="quote-detail-empty-text">
            Dodaj termin wizyty, pomiarowca i wymiary otworów. Zrzuty z miejsca pomiaru możesz załączyć w zakładce „Pliki”.
          </div>
        </div>
      </Section>
    </div>
  );
}


function activityIcon(type: string) {
  switch (type) {
    case "quote_created": return <I.plus s={12} />;
    case "configuration_updated": return <I.doc s={12} />;
    case "value_updated": return <I.pln s={12} />;
    case "custom_label_updated": return <I.edit s={12} />;
    default: return <I.refresh s={12} />;
  }
}

function formatActivityDate(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleDateString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric" })
    + " " + d.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
}

function TabAktywnosc({ quote }: { quote: Quote }) {
  const events = useQuery(api.quoteActivity.list, { quoteId: quote._id }) ?? [];

  return (
    <div className="quote-detail-stack">
      <Section title="Aktywność" icon={<I.clock s={14} />}>
        {events.length === 0 ? (
          <div className="quote-detail-empty">
            <div className="quote-detail-empty-text">Brak zarejestrowanych zdarzeń.</div>
          </div>
        ) : (
          <div className="quote-detail-activity">
            {events.map((e: any) => (
              <div key={e._id} className="quote-detail-activity-item">
                <div className="quote-detail-activity-icon">{activityIcon(e.type)}</div>
                <div className="quote-detail-activity-body">
                  <div className="quote-detail-activity-title">{e.title}</div>
                  <div className="quote-detail-activity-meta">
                    {e.authorName} · {formatActivityDate(e.createdAt)}
                    {e.detail && <span style={{ marginLeft: 4, color: "var(--text-muted)" }}>— {e.detail}</span>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

function TabPowiazane() {
  return (
    <div className="quote-detail-stack">
      <Section title="Powiązane elementy" icon={<I.link s={14} />}>
        <div className="quote-detail-empty">
          <div className="quote-detail-empty-text">
            Brak powiązanych zleceń, faktur ani zadań.
          </div>
        </div>
      </Section>
    </div>
  );
}

function ConfirmOrderModal({
  quoteId,
  clientName,
  orderValue,
  onCancel,
  onConfirm,
  isLoading,
}: {
  quoteId: string;
  clientName: string;
  orderValue: number;
  onCancel: () => void;
  onConfirm: () => void;
  isLoading: boolean;
}) {
  return (
    <div
      className="fluent-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Potwierdź stworzenie zlecenia"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isLoading) onCancel();
      }}
    >
      <div className="fluent-modal fluent-modal-sm">
        <header className="fluent-modal-head">
          <div className="fluent-modal-title">
            <span className="fluent-modal-title-icon">
              <I.box s={16} sw={2.2} />
            </span>
            <span>Stwórz zlecenie</span>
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
          <p className="fluent-modal-text" style={{ marginBottom: 12 }}>
            Czy na pewno chcesz stworzyć zlecenie z wyceny <strong>{quoteId}</strong> dla klienta <strong>{clientName}</strong>?
          </p>
          <div style={{ padding: "8px 12px", background: "rgba(255,255,255,0.05)", borderRadius: 6, fontSize: 13, display: "flex", justifyContent: "space-between" }}>
            <span style={{ color: "#8b949e" }}>Wartość zlecenia (netto):</span>
            <strong style={{ color: "#58a6ff" }}>{orderValue.toLocaleString("pl-PL", { minimumFractionDigits: 2 })} zł</strong>
          </div>
          <p className="fluent-modal-text" style={{ marginTop: 12, fontSize: 11.5, color: "#8b949e" }}>
            Uwaga: Powoduje to zmianę statusu wyceny na <strong>Zrobione</strong>.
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
            Anuluj
          </button>
          <button
            type="button"
            className="fluent-btn fluent-btn-primary"
            onClick={onConfirm}
            disabled={isLoading}
          >
            {isLoading ? (
              <>
                <span className="spinner-small" aria-hidden="true" />
                <span>Tworzenie…</span>
              </>
            ) : (
              <>
                <I.plus s={14} sw={2.2} />
                <span>Stwórz zlecenie</span>
              </>
            )}
          </button>
        </footer>
      </div>
    </div>
  );
}

