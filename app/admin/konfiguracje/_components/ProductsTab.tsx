"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Search,
  Filter,
  Layers,
  Truck,
  ExternalLink,
  Clock,
  Trash2,
  Edit3,
  CheckCircle2,
  XCircle,
  Wrench,
  Package,
  Boxes,
  Image as ImageIcon,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmModal } from "@/components/ui/confirm-modal";

type ProductType = "product" | "service" | "outsourcing";

export function ProductsTab() {
  const [search, setSearch] = useState("");
  const [selectedType, setSelectedType] = useState<string>("all");
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>("all");
  const [onlyActive, setOnlyActive] = useState(false);
  const [selectedModalImage, setSelectedModalImage] = useState<{ url: string; name: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ id: Id<"products">; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const suppliers = useQuery(api.suppliers.list, { onlyActive: true });
  const products = useQuery(api.products.list, {
    search: search.trim() || undefined,
    type: selectedType !== "all" ? (selectedType as ProductType) : undefined,
    supplierId: selectedSupplierId !== "all" ? (selectedSupplierId as Id<"suppliers">) : undefined,
    onlyActive: onlyActive || undefined,
  });

  const removeProduct = useMutation(api.products.remove);

  const handleDelete = (id: Id<"products">, name: string) => {
    setPendingDelete({ id, name });
  };

  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await removeProduct({ id: pendingDelete.id });
      toast.success("Pozycja została usunięta.");
      setPendingDelete(null);
    } catch (err) {
      console.error(err);
      toast.error("Błąd podczas usuwania pozycji.");
    } finally {
      setDeleting(false);
    }
  };

  const getTypeBadge = (type: ProductType) => {
    switch (type) {
      case "outsourcing":
        return (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              background: "rgba(168, 85, 247, 0.12)",
              border: "1px solid rgba(168, 85, 247, 0.3)",
              borderRadius: 4,
              padding: "2px 7px",
              fontSize: 10,
              fontWeight: 700,
              color: "#c084fc",
            }}
          >
            <Wrench size={11} /> Obróbka Zewnętrzna
          </span>
        );
      case "service":
        return (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              background: "rgba(59, 130, 246, 0.12)",
              border: "1px solid rgba(59, 130, 246, 0.3)",
              borderRadius: 4,
              padding: "2px 7px",
              fontSize: 10,
              fontWeight: 700,
              color: "var(--tone-info)",
            }}
          >
            <Layers size={11} /> Usługa
          </span>
        );
      case "product":
        return (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              background: "rgba(34, 197, 94, 0.12)",
              border: "1px solid rgba(34, 197, 94, 0.3)",
              borderRadius: 4,
              padding: "2px 7px",
              fontSize: 10,
              fontWeight: 700,
              color: "var(--tone-success)",
            }}
          >
            <Package size={11} /> Produkt / Materiał
          </span>
        );
    }
  };

  const totalCount = products?.length ?? 0;
  const outsourcingCount = products?.filter((p) => p.type === "outsourcing").length ?? 0;
  const withSupplierCount = products?.filter((p) => p.supplierId).length ?? 0;

  const inputStyle: React.CSSProperties = {
    background: "var(--bg-base)",
    border: "1px solid var(--border-subtle)",
    color: "var(--text-primary)",
    borderRadius: 6,
    padding: "6px 10px",
    fontSize: 12,
    outline: "none",
  };

  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {/* Stat Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
          <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: 8, padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ padding: 8, background: "rgba(59,130,246,0.12)", color: "var(--tone-info)", borderRadius: 6 }}>
              <Boxes size={18} />
            </div>
            <div>
              <div style={{ fontSize: 10, color: "var(--text-muted)", fontWeight: 600 }}>Wszystkie Pozycje</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: "var(--text-primary)" }}>{totalCount}</div>
            </div>
          </div>

          <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: 8, padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ padding: 8, background: "rgba(168,85,247,0.12)", color: "#c084fc", borderRadius: 6 }}>
              <Wrench size={18} />
            </div>
            <div>
              <div style={{ fontSize: 10, color: "var(--text-muted)", fontWeight: 600 }}>Obróbka Zewnętrzna</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: "var(--text-primary)" }}>{outsourcingCount}</div>
            </div>
          </div>

          <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: 8, padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ padding: 8, background: "rgba(34,197,94,0.12)", color: "var(--tone-success)", borderRadius: 6 }}>
              <Truck size={18} />
            </div>
            <div>
              <div style={{ fontSize: 10, color: "var(--text-muted)", fontWeight: 600 }}>Z Przypisanym Dostawcą</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: "var(--text-primary)" }}>{withSupplierCount}</div>
            </div>
          </div>
        </div>

        {/* Filters Bar */}
        <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: 8, padding: 12, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ position: "relative", flex: 1, minWidth: 240 }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
            <input
              type="text"
              placeholder="Szukaj po nazwie, SKU, kodzie dostawcy, kategorii..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ ...inputStyle, width: "100%", paddingLeft: 32 }}
            />
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, color: "var(--text-muted)", display: "flex", alignItems: "center", gap: 4 }}>
              <Filter size={12} /> Filtry:
            </span>

            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              style={inputStyle}
            >
              <option value="all">Wszystkie typy</option>
              <option value="outsourcing">Obróbka Zewnętrzna</option>
              <option value="service">Usługi</option>
              <option value="product">Produkty</option>
            </select>

            <select
              value={selectedSupplierId}
              onChange={(e) => setSelectedSupplierId(e.target.value)}
              style={inputStyle}
            >
              <option value="all">Wszyscy Dostawcy</option>
              {suppliers?.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name}
                </option>
              ))}
            </select>

            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "var(--text-secondary)", cursor: "pointer", marginLeft: 4 }}>
              <input
                type="checkbox"
                checked={onlyActive}
                onChange={(e) => setOnlyActive(e.target.checked)}
                style={{ accentColor: "#3b82f6" }}
              />
              Tylko aktywne
            </label>
          </div>
        </div>

        {/* Main Table Container */}
        <div style={{ background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", borderRadius: 8, overflow: "hidden" }}>
          {products === undefined ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)", fontSize: 12 }}>Ładowanie katalogu...</div>
          ) : products.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)", display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
              <Boxes size={32} style={{ color: "var(--text-faint)", margin: "0 auto" }} />
              <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)" }}>Brak pozycji w katalogu.</div>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Nie znaleziono pozycji spełniających podane kryteria.</div>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: 12 }}>
                <thead>
                  <tr style={{ background: "var(--bg-base)", borderBottom: "1px solid var(--border-subtle)", color: "var(--text-muted)", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.03em" }}>
                    <th style={{ padding: "10px 14px", width: 44 }}>Obraz</th>
                    <th style={{ padding: "10px 14px" }}>Nazwa & SKU</th>
                    <th style={{ padding: "10px 14px" }}>Typ & Kategoria</th>
                    <th style={{ padding: "10px 14px" }}>Dostawca / Wykonawca</th>
                    <th style={{ padding: "10px 14px", textAlign: "right" }}>Cena Netto</th>
                    <th style={{ padding: "10px 14px" }}>Czas Realizacji</th>
                    <th style={{ padding: "10px 14px" }}>Status</th>
                    <th style={{ padding: "10px 14px", textAlign: "right" }}>Akcje</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((item) => (
                    <tr
                      key={item._id}
                      style={{ borderBottom: "1px solid var(--bg-elevated)", transition: "background 100ms" }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-elevated)")}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                    >
                      <td style={{ padding: "10px 14px", verticalAlign: "middle" }}>
                        {item.imageUrl ? (
                          <div
                            onClick={() => setSelectedModalImage({ url: item.imageUrl!, name: item.name })}
                            title="Kliknij, aby powiększyć zdjęcie"
                            style={{
                              width: 38,
                              height: 38,
                              borderRadius: 6,
                              overflow: "hidden",
                              border: "1px solid var(--border-subtle)",
                              background: "var(--bg-base)",
                              cursor: "pointer",
                              position: "relative",
                              transition: "transform 0.15s ease, border-color 0.15s ease",
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.transform = "scale(1.08)";
                              e.currentTarget.style.borderColor = "#58a6ff";
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.transform = "scale(1)";
                              e.currentTarget.style.borderColor = "var(--border-subtle)";
                            }}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.imageUrl}
                              alt={item.name}
                              style={{ width: "100%", height: "100%", objectFit: "cover" }}
                            />
                          </div>
                        ) : (
                          <div style={{ width: 38, height: 38, borderRadius: 6, background: "var(--bg-base)", border: "1px solid var(--bg-elevated)", display: "grid", placeItems: "center", color: "var(--text-faint)" }}>
                            <ImageIcon size={16} />
                          </div>
                        )}
                      </td>

                      <td style={{ padding: "12px 14px" }}>
                        <Link
                          href={`/admin/produkty/${item._id}`}
                          style={{ fontWeight: 700, color: "var(--text-primary)", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4 }}
                        >
                          {item.name}
                          <ExternalLink size={11} style={{ color: "var(--text-muted)" }} />
                        </Link>
                        <div style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 2 }}>
                          {item.code ? `SKU: ${item.code} • ` : ""}Jednostka: {item.unit}
                        </div>
                      </td>

                      <td style={{ padding: "12px 14px" }}>
                        <div>{getTypeBadge(item.type)}</div>
                        {item.category && (
                          <div style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 3 }}>
                            {item.category}
                          </div>
                        )}
                      </td>

                      <td style={{ padding: "12px 14px" }}>
                        {item.supplier ? (
                          <div>
                            <Link
                              href="/admin/konfiguracje?tab=dostawcy"
                              style={{ fontWeight: 600, color: "var(--tone-info)", textDecoration: "none", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 4 }}
                            >
                              <Truck size={11} />
                              {item.supplier.name}
                            </Link>
                          </div>
                        ) : (
                          <span style={{ fontSize: 11, color: "var(--text-dim)", fontStyle: "italic" }}>Brak dostawcy</span>
                        )}
                      </td>

                      <td style={{ padding: "12px 14px", textAlign: "right" }}>
                        {item.priceNetto !== undefined ? (
                          <div>
                            <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>
                              {item.priceNetto.toFixed(2)} {item.currency ?? "PLN"}
                            </div>
                            <div style={{ fontSize: 10, color: "var(--text-muted)" }}>
                              +{item.vatRate}% VAT
                            </div>
                          </div>
                        ) : (
                          <span style={{ fontSize: 11, color: "var(--text-dim)" }}>—</span>
                        )}
                      </td>

                      <td style={{ padding: "12px 14px" }}>
                        {item.leadTimeDays !== undefined ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "rgba(245, 158, 11, 0.12)", border: "1px solid rgba(245, 158, 11, 0.3)", borderRadius: 4, padding: "2px 6px", fontSize: 10, fontWeight: 700, color: "var(--tone-warning)" }}>
                            <Clock size={11} />
                            {item.leadTimeDays} {item.leadTimeDays === 1 ? "dzień" : "dni"}
                          </span>
                        ) : (
                          <span style={{ fontSize: 11, color: "var(--text-dim)" }}>—</span>
                        )}
                      </td>

                      <td style={{ padding: "12px 14px" }}>
                        {item.isActive ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 3, background: "rgba(34, 197, 94, 0.1)", border: "1px solid rgba(34, 197, 94, 0.3)", borderRadius: 4, padding: "2px 6px", fontSize: 10, fontWeight: 700, color: "var(--tone-success)" }}>
                            <CheckCircle2 size={11} /> Aktywny
                          </span>
                        ) : (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 3, background: "rgba(139, 148, 158, 0.1)", border: "1px solid rgba(139, 148, 158, 0.3)", borderRadius: 4, padding: "2px 6px", fontSize: 10, fontWeight: 700, color: "var(--text-muted)" }}>
                            <XCircle size={11} /> Nieaktywny
                          </span>
                        )}
                      </td>

                      <td style={{ padding: "12px 14px", textAlign: "right" }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 4 }}>
                          <Link
                            href={`/admin/produkty/${item._id}`}
                            style={{ padding: 4, color: "var(--tone-info)", background: "rgba(59, 130, 246, 0.1)", border: "1px solid rgba(59, 130, 246, 0.2)", borderRadius: 4 }}
                            title="Widok szczegółów"
                          >
                            <ExternalLink size={13} />
                          </Link>

                          <Link
                            href={`/admin/produkty/${item._id}/edytuj`}
                            style={{ padding: 4, color: "var(--text-secondary)", background: "rgba(255, 255, 255, 0.05)", border: "1px solid var(--border-subtle)", borderRadius: 4, textDecoration: "none" }}
                            title="Edytuj"
                          >
                            <Edit3 size={13} />
                          </Link>

                          <button
                            onClick={() => handleDelete(item._id, item.name)}
                            style={{ padding: 4, color: "var(--tone-danger)", background: "rgba(248, 81, 73, 0.1)", border: "1px solid rgba(248, 81, 73, 0.2)", borderRadius: 4, cursor: "pointer" }}
                            title="Usuń"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* MODAL PODGLĄDU ZDJĘCIA DLA POZYCJI KATALOGOWYCH */}
      {selectedModalImage && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "rgba(0, 0, 0, 0.85)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
            animation: "fadeIn 0.15s ease",
          }}
          onClick={() => setSelectedModalImage(null)}
        >
          <div
            style={{
              position: "relative",
              maxWidth: "90vw",
              maxHeight: "90vh",
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 12,
              padding: 20,
              boxShadow: "0 20px 50px rgba(0,0,0,0.7)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 14,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", gap: 16, borderBottom: "1px solid var(--border-default)", paddingBottom: 12 }}>
              <span style={{ fontWeight: 700, color: "var(--text-primary)", fontSize: 16, display: "flex", alignItems: "center", gap: 8 }}>
                <ImageIcon size={18} color="#58a6ff" /> {selectedModalImage.name}
              </span>
              <button
                type="button"
                onClick={() => setSelectedModalImage(null)}
                style={{
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-subtle)",
                  color: "var(--text-secondary)",
                  borderRadius: 6,
                  padding: "6px 12px",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                  fontWeight: 600,
                }}
                onMouseEnter={(e) => (e.currentTarget.style.color = "var(--text-primary)")}
                onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-secondary)")}
              >
                <X size={16} /> Zamknij
              </button>
            </div>
            <div style={{ background: "var(--bg-base)", borderRadius: 8, padding: 8, border: "1px solid var(--bg-elevated)", display: "grid", placeItems: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={selectedModalImage.url}
                alt={selectedModalImage.name}
                style={{ maxWidth: "82vw", maxHeight: "75vh", objectFit: "contain", borderRadius: 6 }}
              />
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={pendingDelete !== null}
        title="Usuń pozycję"
        description={
          <>
            Czy na pewno chcesz usunąć pozycję <strong>„{pendingDelete?.name}”</strong>?
          </>
        }
        loading={deleting}
        onCancel={() => {
          if (!deleting) setPendingDelete(null);
        }}
        onConfirm={confirmDelete}
      />
    </>
  );
}
