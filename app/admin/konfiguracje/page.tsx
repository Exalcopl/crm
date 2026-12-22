"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { SingleTemplateEditorModal } from "./_components/SingleTemplateEditorModal";
import { type CustomList } from "../_components/CustomChecklistsHeader";
import { CheckSquare, Edit3, Trash2, Search, Sliders, AlertTriangle, LayoutGrid, Truck, HelpCircle, Package, Wrench, FileText } from "lucide-react";
import { SuppliersTab } from "./_components/SuppliersTab";
import { QuestionListsTab } from "./_components/QuestionListsTab";
import { ProductsTab } from "./_components/ProductsTab";
import { MachiningTemplatesTab } from "./_components/MachiningTemplatesTab";
import { InvoiceItemsTab } from "./_components/InvoiceItemsTab";
import { RibbonBtn, RibbonGroup } from "../_components/ribbon";
import { I } from "../_lib/icons";
import { toast } from "sonner";

type MainTab = "szablony-checklist" | "listy-pytan" | "dostawcy" | "produkty" | "szablony-obrobek" | "pozycje-faktur";

export default function KonfiguracjePage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<MainTab>("szablony-checklist");
  const [searchQuery, setSearchQuery] = useState("");
  const [createQuestionListTrigger, setCreateQuestionListTrigger] = useState(false);
  const [createMachiningTemplateTrigger, setCreateMachiningTemplateTrigger] = useState(false);
  const [createInvoiceItemTrigger, setCreateInvoiceItemTrigger] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (
      tab === "listy-pytan" ||
      tab === "dostawcy" ||
      tab === "szablony-checklist" ||
      tab === "produkty" ||
      tab === "szablony-obrobek" ||
      tab === "pozycje-faktur"
    ) {
      setActiveTab(tab);
    }
  }, []);

  const handleTabChange = (tab: MainTab) => {
    setActiveTab(tab);
    router.replace(`/admin/konfiguracje?tab=${tab}`, { scroll: false });
  };

  // Editor modal states
  const [isSingleEditorOpen, setIsSingleEditorOpen] = useState(false);
  const [editingSingleTemplate, setEditingSingleTemplate] = useState<{
    id: Id<"checklistTemplates">;
    name: string;
    singleList?: CustomList | null;
    lists?: CustomList[];
  } | null>(null);

  // Potykacz (Confirmation modal for deletion)
  const [deletingTemplate, setDeletingTemplate] = useState<{
    id: Id<"checklistTemplates">;
    name: string;
  } | null>(null);

  const templates = useQuery(api.checklistTemplates.list) ?? [];
  const questionLists = useQuery(api.questionLists.list) ?? [];
  const machiningTemplates = useQuery(api.machiningTemplates.list) ?? [];
  const invoiceItemPresets = useQuery(api.invoiceItemPresets.list, {}) ?? [];
  const removeTemplateMut = useMutation(api.checklistTemplates.removeTemplate);

  const singleTemplates = templates.filter((t) => t.scope === "single");
  const filteredTemplates = singleTemplates.filter((t) =>
    t.name.toLowerCase().includes(searchQuery.toLowerCase().trim())
  );

  async function confirmDeleteTemplate() {
    if (!deletingTemplate) return;
    try {
      await removeTemplateMut({ id: deletingTemplate.id });
      toast.success(`Usunięto szablon „${deletingTemplate.name}”`);
    } catch {
      toast.error("Nie udało się usunąć szablonu");
    } finally {
      setDeletingTemplate(null);
    }
  }

  return (
    <>
      <div className="fluent-ribbon">
        <RibbonGroup label="Sekcje">
          <RibbonBtn
            icon={<CheckSquare size={22} />}
            label={`Szablony (${templates.length})`}
            active={activeTab === "szablony-checklist"}
            onClick={() => handleTabChange("szablony-checklist")}
          />
          <RibbonBtn
            icon={<HelpCircle size={22} />}
            label={`Listy pytań (${questionLists.length})`}
            active={activeTab === "listy-pytan"}
            onClick={() => handleTabChange("listy-pytan")}
          />
          <RibbonBtn
            icon={<Truck size={22} />}
            label="Dostawcy"
            active={activeTab === "dostawcy"}
            onClick={() => handleTabChange("dostawcy")}
          />
          <RibbonBtn
            icon={<Package size={22} />}
            label="Produkty"
            active={activeTab === "produkty"}
            onClick={() => handleTabChange("produkty")}
          />
          <RibbonBtn
            icon={<Wrench size={22} />}
            label={`Szablony obróbek (${machiningTemplates.length})`}
            active={activeTab === "szablony-obrobek"}
            onClick={() => handleTabChange("szablony-obrobek")}
          />
          <RibbonBtn
            icon={<FileText size={22} />}
            label={`Pozycje faktur (${invoiceItemPresets.length})`}
            active={activeTab === "pozycje-faktur"}
            onClick={() => handleTabChange("pozycje-faktur")}
          />
        </RibbonGroup>

        {activeTab === "szablony-checklist" && (
          <RibbonGroup label="Akcje">
            <RibbonBtn
              icon={<I.plus s={22} />}
              label="Nowy szablon"
              primary
              onClick={() => {
                setEditingSingleTemplate(null);
                setIsSingleEditorOpen(true);
              }}
            />
          </RibbonGroup>
        )}

        {activeTab === "listy-pytan" && (
          <RibbonGroup label="Akcje">
            <RibbonBtn
              icon={<I.plus s={22} />}
              label="Nowa lista pytań"
              primary
              onClick={() => setCreateQuestionListTrigger(true)}
            />
          </RibbonGroup>
        )}

        {activeTab === "produkty" && (
          <RibbonGroup label="Akcje">
            <RibbonBtn
              icon={<I.plus s={22} />}
              label="Dodaj pozycję"
              primary
              onClick={() => router.push("/admin/produkty/nowy")}
            />
          </RibbonGroup>
        )}

        {activeTab === "szablony-obrobek" && (
          <RibbonGroup label="Akcje">
            <RibbonBtn
              icon={<I.plus s={22} />}
              label="Nowy szablon"
              primary
              onClick={() => setCreateMachiningTemplateTrigger(true)}
            />
          </RibbonGroup>
        )}

        {activeTab === "pozycje-faktur" && (
          <RibbonGroup label="Akcje">
            <RibbonBtn
              icon={<I.plus s={22} />}
              label="Nowa pozycja"
              primary
              onClick={() => setCreateInvoiceItemTrigger(true)}
            />
          </RibbonGroup>
        )}
      </div>

      <main className="fluent-content">
        <div style={{ padding: "16px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Section Title */}
          <div>
            <h1 style={{ fontSize: 18, fontWeight: 700, color: "var(--text-primary)", display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
              <Sliders size={20} style={{ color: "#3b82f6" }} />
              <span>
                {activeTab === "szablony-checklist" && "Konfiguracje — Szablony checklist"}
                {activeTab === "listy-pytan" && "Konfiguracje — Listy pytań"}
                {activeTab === "dostawcy" && "Konfiguracje — Dostawcy"}
                {activeTab === "produkty" && "Konfiguracje — Katalog produktów"}
                {activeTab === "szablony-obrobek" && "Konfiguracje — Szablony obróbek"}
                {activeTab === "pozycje-faktur" && "Konfiguracje — Pozycje na fakturze i stawki VAT"}
              </span>
            </h1>
          </div>

      {/* Tab Content: Szablony Checklist */}
      {activeTab === "szablony-checklist" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Header Bar: Single List Templates + Search */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: "var(--bg-surface)", padding: "6px 12px", borderRadius: 8, border: "1px solid var(--border-subtle)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div
                style={{
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 6,
                  color: "var(--text-primary)",
                  fontSize: 12,
                  fontWeight: 700,
                  padding: "6px 12px",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <LayoutGrid size={14} style={{ color: "#ec4899" }} />
                <span>Szablony pojedynczych list ({singleTemplates.length})</span>
              </div>
            </div>

            {/* Search Input */}
            <div style={{ position: "relative", width: 260 }}>
              <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Szukaj..."
                style={{
                  width: "100%",
                  background: "var(--bg-base)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 6,
                  padding: "5px 10px 5px 30px",
                  fontSize: 12,
                  color: "var(--text-primary)",
                  outline: "none",
                }}
              />
            </div>
          </div>

          {/* VIEW: Single List Templates */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: 16 }}>
              {filteredTemplates.map((t) => {
                const listData = t.singleList ?? t.lists?.[0] ?? { title: "Brak", color: "#3b82f6", items: [] };
                const itemsCount = listData.items?.length ?? 0;

                return (
                  <div
                    key={t._id}
                    style={{
                      background: "var(--bg-surface)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: 8,
                      padding: 14,
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "space-between",
                      gap: 12,
                      boxShadow: "0 4px 12px rgba(0,0,0,0.2)",
                    }}
                  >
                    <div>
                      {/* Top Header */}
                      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
                        <div>
                          <h2 style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)", margin: 0 }}>
                            {t.name}
                          </h2>
                          <div style={{ fontSize: 11, color: listData.color, fontWeight: 600, display: "flex", alignItems: "center", gap: 4, marginTop: 2 }}>
                            <span style={{ width: 8, height: 8, borderRadius: "50%", background: listData.color }} />
                            <span>{listData.title}</span>
                          </div>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSingleTemplate({
                                id: t._id,
                                name: t.name,
                                singleList: t.singleList,
                                lists: t.lists as CustomList[],
                              });
                              setIsSingleEditorOpen(true);
                            }}
                            style={{ background: "rgba(255,255,255,0.05)", border: "1px solid var(--border-subtle)", borderRadius: 4, color: "var(--text-secondary)", cursor: "pointer", padding: "3px 6px" }}
                            title="Edytuj szablon pojedynczej listy"
                          >
                            <Edit3 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingTemplate({ id: t._id, name: t.name })}
                            style={{ background: "rgba(248, 81, 73, 0.1)", border: "1px solid rgba(248, 81, 73, 0.3)", borderRadius: 4, color: "var(--tone-danger)", cursor: "pointer", padding: "3px 6px" }}
                            title="Usuń szablon"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      {/* Items Preview */}
                      <div style={{ display: "flex", flexDirection: "column", gap: 4, background: "var(--bg-base)", padding: 8, borderRadius: 6, border: "1px solid var(--bg-elevated)", maxHeight: 120, overflowY: "auto" }}>
                        {listData.items && listData.items.length > 0 ? (
                          listData.items.map((item: any, idx: number) => {
                            const level = item.level ?? 0;
                            return (
                              <div
                                key={item.id || idx}
                                style={{
                                  fontSize: 11,
                                  color: "var(--text-secondary)",
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 6,
                                  marginLeft: level * 12,
                                }}
                              >
                                <span style={{ color: listData.color }}>{level > 0 ? "↳" : "•"}</span>
                                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.label}</span>
                              </div>
                            );
                          })
                        ) : (
                          <div style={{ fontSize: 10, color: "var(--text-muted)", fontStyle: "italic" }}>Brak punktów w szablonie</div>
                        )}
                      </div>
                    </div>

                    {/* Footer count */}
                    <div style={{ fontSize: 10, color: "var(--text-muted)", borderTop: "1px solid var(--border-default)", paddingTop: 8 }}>
                      Punktów w liście: <strong style={{ color: "var(--text-primary)" }}>{itemsCount}</strong>
                    </div>
                  </div>
                );
              })}
            </div>

          {filteredTemplates.length === 0 && (
            <div style={{ textAlign: "center", padding: "40px 20px", background: "var(--bg-surface)", borderRadius: 8, border: "1px solid var(--border-subtle)" }}>
              <CheckSquare size={32} style={{ color: "var(--text-faint)", marginBottom: 8 }} />
              <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)" }}>
                Brak szablonów pojedynczych list
              </div>
              <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "4px 0 12px 0" }}>Stwórz nowy szablon przyciskiem poniżej.</p>
              <button
                type="button"
                onClick={() => {
                  setEditingSingleTemplate(null);
                  setIsSingleEditorOpen(true);
                }}
                style={{
                  background: "#238636",
                  border: "none",
                  borderRadius: 6,
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "6px 14px",
                  cursor: "pointer",
                }}
              >
                + Stwórz Nowy Szablon
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tab: Listy pytań */}
      {activeTab === "listy-pytan" && (
        <QuestionListsTab
          createTrigger={createQuestionListTrigger}
          onCreateTriggerHandled={() => setCreateQuestionListTrigger(false)}
        />
      )}

      {/* Tab: Dostawcy */}
      {activeTab === "dostawcy" && <SuppliersTab />}

      {/* Single Template Editor Modal */}
      {isSingleEditorOpen && (
        <SingleTemplateEditorModal
          initialData={editingSingleTemplate}
          onClose={() => setIsSingleEditorOpen(false)}
          onSuccess={() => setIsSingleEditorOpen(false)}
        />
      )}

      {/* Potykacz: Confirmation modal for template deletion */}
      {deletingTemplate && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0,0,0,0.75)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
          }}
          onClick={() => setDeletingTemplate(null)}
        >
          <div
            style={{
              background: "var(--bg-surface)",
              border: "1px solid rgba(248, 81, 73, 0.4)",
              borderRadius: 8,
              padding: 20,
              width: 380,
              display: "flex",
              flexDirection: "column",
              gap: 14,
              boxShadow: "0 16px 40px rgba(0,0,0,0.7)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--tone-danger)", fontSize: 14, fontWeight: 700 }}>
              <AlertTriangle size={18} />
              <span>Usunięcie szablonu</span>
            </div>
            <div style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.5 }}>
              Czy na pewno chcesz usunąć szablon <strong style={{ color: "var(--text-primary)" }}>„{deletingTemplate.name}”</strong>? Operacji tej nie można cofnąć.
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
              <button
                type="button"
                onClick={() => setDeletingTemplate(null)}
                style={{
                  background: "transparent",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 5,
                  color: "var(--text-muted)",
                  fontSize: 11,
                  fontWeight: 600,
                  padding: "6px 12px",
                  cursor: "pointer",
                }}
              >
                Anuluj
              </button>
              <button
                type="button"
                onClick={() => void confirmDeleteTemplate()}
                style={{
                  background: "#da3633",
                  border: "none",
                  borderRadius: 5,
                  color: "#fff",
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "6px 14px",
                  cursor: "pointer",
                }}
              >
                Tak, usuń szablon
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === "produkty" && <ProductsTab />}
      {activeTab === "szablony-obrobek" && (
        <MachiningTemplatesTab
          createTrigger={createMachiningTemplateTrigger}
          onCreateTriggerConsumed={() => setCreateMachiningTemplateTrigger(false)}
        />
      )}
      {activeTab === "pozycje-faktur" && (
        <InvoiceItemsTab
          createTrigger={createInvoiceItemTrigger}
          onCreateTriggerConsumed={() => setCreateInvoiceItemTrigger(false)}
        />
      )}
        </div>
      </main>
    </>
  );
}
