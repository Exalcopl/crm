"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  ArrowLeft,
  Edit3,
  Trash2,
  Truck,
  Clock,
  DollarSign,
  FileText,
  Wrench,
  Package,
  Layers,
  CheckCircle2,
  XCircle,
  Building2,
  Phone,
  Mail,
  MapPin,
  Calendar,
  Sliders,
  Image as ImageIcon,
  X,
  Check,
} from "lucide-react";
import { toast } from "sonner";
import { I } from "../../_lib/icons";
import { RibbonBtn, RibbonGroup } from "../../_components/ribbon";
import { ConfirmModal } from "@/components/ui/confirm-modal";

export default function ProductDetailPage() {
  const params = useParams();
  const router = useRouter();
  const productId = params.id as Id<"products">;

  const product = useQuery(api.products.get, { id: productId });
  const suppliers = useQuery(api.suppliers.list, { onlyActive: true });
  const removeProduct = useMutation(api.products.remove);
  const updateProduct = useMutation(api.products.update);

  // Supplier modal state
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [showImageModal, setShowImageModal] = useState(false);
  const [supplierIdState, setSupplierIdState] = useState<string>("");
  const [isSavingSupplier, setIsSavingSupplier] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletingProduct, setDeletingProduct] = useState(false);

  const openSupplierModal = () => {
    setSupplierIdState(product?.supplierId ?? "");
    setShowSupplierModal(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSupplier(true);
    try {
      await updateProduct({
        id: productId,
        supplierId: supplierIdState ? (supplierIdState as Id<"suppliers">) : undefined,
      });
      toast.success("Zaktualizowano wykonawcę/dostawcę obróbki.");
      setShowSupplierModal(false);
    } catch (err) {
      console.error(err);
      toast.error("Błąd podczas przypisywania dostawcy.");
    } finally {
      setIsSavingSupplier(false);
    }
  };

  if (product === undefined) {
    return (
      <div style={{ minHeight: "100vh", background: "var(--bg-base)", padding: 40, color: "var(--text-muted)", textAlign: "center", fontSize: 13 }}>
        Ładowanie szczegółów pozycji...
      </div>
    );
  }

  if (product === null) {
    return (
      <div style={{ minHeight: "100vh", background: "var(--bg-base)", padding: 40, color: "var(--text-muted)", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
        <div style={{ fontSize: 14, color: "var(--text-primary)", fontWeight: 700 }}>Nie znaleziono pozycji w katalogu.</div>
        <Link
          href="/admin/konfiguracje?tab=produkty"
          style={{ background: "#3b82f6", color: "#fff", padding: "8px 16px", borderRadius: 6, textDecoration: "none", fontSize: 12, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 6 }}
        >
          <ArrowLeft size={14} /> Powrót do Katalogu
        </Link>
      </div>
    );
  }

  const handleDelete = () => {
    setShowDeleteModal(true);
  };

  const confirmDelete = async () => {
    if (deletingProduct) return;
    setDeletingProduct(true);
    try {
      await removeProduct({ id: productId });
      toast.success("Pozycja została usunięta.");
      setShowDeleteModal(false);
      router.push("/admin/konfiguracje?tab=produkty");
    } catch (err) {
      console.error(err);
      toast.error("Błąd podczas usuwania.");
    } finally {
      setDeletingProduct(false);
    }
  };

  const getTypeBadge = (type: "product" | "service" | "outsourcing") => {
    switch (type) {
      case "outsourcing":
        return (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "rgba(168, 85, 247, 0.12)", border: "1px solid rgba(168, 85, 247, 0.3)", borderRadius: 4, padding: "3px 8px", fontSize: 11, fontWeight: 700, color: "#c084fc" }}>
            <Wrench size={13} /> Obróbka Zewnętrzna (Outsourcing)
          </span>
        );
      case "service":
        return (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "rgba(59, 130, 246, 0.12)", border: "1px solid rgba(59, 130, 246, 0.3)", borderRadius: 4, padding: "3px 8px", fontSize: 11, fontWeight: 700, color: "var(--tone-info)" }}>
            <Layers size={13} /> Usługa Zewnętrzna
          </span>
        );
      case "product":
        return (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "rgba(34, 197, 94, 0.12)", border: "1px solid rgba(34, 197, 94, 0.3)", borderRadius: 4, padding: "3px 8px", fontSize: 11, fontWeight: 700, color: "var(--tone-success)" }}>
            <Package size={13} /> Produkt / Komponent
          </span>
        );
    }
  };

  const cardStyle: React.CSSProperties = {
    background: "var(--bg-surface)",
    border: "1px solid var(--border-subtle)",
    borderRadius: 8,
    padding: 18,
    color: "var(--text-primary)",
  };

  const sectionTitleStyle: React.CSSProperties = {
    fontSize: 13,
    fontWeight: 700,
    color: "var(--text-muted)",
    textTransform: "uppercase",
    letterSpacing: "0.05em",
    borderBottom: "1px solid var(--border-default)",
    paddingBottom: 8,
    marginBottom: 12,
    display: "flex",
    alignItems: "center",
    gap: 8,
  };

  return (
    <>
      <div className="fluent-ribbon">
        <RibbonGroup label="Nawigacja">
          <RibbonBtn
            icon={<ArrowLeft size={22} />}
            label="Wróć"
            onClick={() => router.push("/admin/konfiguracje?tab=produkty")}
          />
        </RibbonGroup>
        <RibbonGroup label="Akcje">
          <RibbonBtn
            icon={<I.edit s={22} />}
            label="Edytuj"
            onClick={() => router.push(`/admin/produkty/${productId}/edytuj`)}
          />
          <RibbonBtn
            icon={<I.trash s={22} />}
            label="Usuń"
            onClick={handleDelete}
          />
        </RibbonGroup>
      </div>

      <main className="fluent-content">
        <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Header Bar */}
          <div style={{ ...cardStyle, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <h1 style={{ fontSize: 20, fontWeight: 800, color: "var(--text-primary)", margin: 0 }}>{product.name}</h1>
                {getTypeBadge(product.type)}
                {product.isActive ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "rgba(34, 197, 94, 0.1)", border: "1px solid rgba(34, 197, 94, 0.3)", borderRadius: 4, padding: "2px 8px", fontSize: 10, fontWeight: 700, color: "var(--tone-success)" }}>
                    <CheckCircle2 size={11} /> Aktywny
                  </span>
                ) : (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "rgba(139, 148, 158, 0.1)", border: "1px solid rgba(139, 148, 158, 0.3)", borderRadius: 4, padding: "2px 8px", fontSize: 10, fontWeight: 700, color: "var(--text-muted)" }}>
                    <XCircle size={11} /> Nieaktywny
                  </span>
                )}
              </div>
            </div>
          </div>

      {/* Main Grid Layout */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 340px", gap: 16 }}>
        {/* Left Column */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Base Info Card */}
          <div style={cardStyle}>
            <div style={sectionTitleStyle}>
              <FileText size={15} style={{ color: "var(--tone-info)" }} /> Podstawowe Informacje i Klasyfikacja
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginBottom: 16 }}>
              <div style={{ background: "var(--bg-base)", border: "1px solid var(--bg-elevated)", borderRadius: 6, padding: 10 }}>
                <div style={{ fontSize: 10, color: "var(--text-muted)" }}>Kod / SKU Wewnętrzny</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)", marginTop: 2 }}>{product.code ?? "—"}</div>
              </div>

              <div style={{ background: "var(--bg-base)", border: "1px solid var(--bg-elevated)", borderRadius: 6, padding: 10 }}>
                <div style={{ fontSize: 10, color: "var(--text-muted)" }}>Jednostka Miary</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)", marginTop: 2 }}>{product.unit}</div>
              </div>

              <div style={{ background: "var(--bg-base)", border: "1px solid var(--bg-elevated)", borderRadius: 6, padding: 10 }}>
                <div style={{ fontSize: 10, color: "var(--text-muted)" }}>Kategoria</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text-primary)", marginTop: 2 }}>{product.category ?? "Główna"}</div>
              </div>
            </div>

            {/* Price Box */}
            <div style={{ background: "rgba(34, 197, 94, 0.05)", border: "1px solid rgba(34, 197, 94, 0.2)", borderRadius: 6, padding: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--tone-success)", marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}>
                <DollarSign size={14} /> Warunki Cenowe Obróbki
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
                <div>
                  <div style={{ fontSize: 10, color: "var(--text-muted)" }}>Cena Netto</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: "var(--text-primary)" }}>
                    {product.priceNetto !== undefined ? `${product.priceNetto.toFixed(2)} ${product.currency ?? "PLN"}` : "—"}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: 10, color: "var(--text-muted)" }}>Stawka VAT</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: "var(--text-secondary)" }}>{product.vatRate ?? 23}%</div>
                </div>

                <div>
                  <div style={{ fontSize: 10, color: "var(--text-muted)" }}>Wyliczona Cena Brutto</div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: "var(--tone-success)" }}>
                    {product.priceBrutto !== undefined ? `${product.priceBrutto.toFixed(2)} ${product.currency ?? "PLN"}` : "—"}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Technical Specs */}
          <div style={cardStyle}>
            <div style={sectionTitleStyle}>
              <Sliders size={15} style={{ color: "#c084fc" }} /> Specyfikacja i Warianty Techniczne
            </div>

            {!product.parameters || product.parameters.length === 0 ? (
              <div style={{ fontSize: 11, color: "var(--text-muted)", fontStyle: "italic", background: "var(--bg-base)", padding: 12, borderRadius: 6, textAlign: "center" }}>
                Brak zdefiniowanych parametrów technicznych (np. Kolor RAL, Grubość, Typ powłoki).
              </div>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ background: "var(--bg-base)", borderBottom: "1px solid var(--bg-elevated)", color: "var(--text-muted)", fontSize: 10, textTransform: "uppercase" }}>
                    <th style={{ padding: "8px 10px", textAlign: "left" }}>Parametr</th>
                    <th style={{ padding: "8px 10px", textAlign: "left" }}>Wartość</th>
                    <th style={{ padding: "8px 10px", textAlign: "left" }}>Jednostka</th>
                  </tr>
                </thead>
                <tbody>
                  {product.parameters.map((param, i) => (
                    <tr key={i} style={{ borderBottom: "1px solid var(--border-default)" }}>
                      <td style={{ padding: "8px 10px", fontWeight: 700, color: "var(--text-primary)" }}>{param.key}</td>
                      <td style={{ padding: "8px 10px", color: "var(--text-secondary)" }}>{param.value}</td>
                      <td style={{ padding: "8px 10px", color: "var(--text-muted)" }}>{param.unit ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Description & Notes */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <div style={cardStyle}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-primary)", marginBottom: 6 }}>Opis Techniczny / Zakres Obróbki</div>
              <div style={{ fontSize: 11, color: "var(--text-muted)", lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
                {product.description || "Brak opisu."}
              </div>
            </div>

            <div style={cardStyle}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-primary)", marginBottom: 6 }}>Notatki Wewnętrzne</div>
              <div style={{ fontSize: 11, color: "var(--text-muted)", lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
                {product.notes || "Brak notatek."}
              </div>
            </div>
          </div>
        </div>

        {/* Right Sidebar Column */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Image Display Card */}
          <div style={cardStyle}>
            <div style={sectionTitleStyle}>
              <ImageIcon size={15} style={{ color: "var(--tone-info)" }} /> Zdjęcie / Podgląd Pozycji
            </div>

            {product.imageUrl ? (
              <div
                onClick={() => setShowImageModal(true)}
                title="Kliknij, aby powiększyć zdjęcie"
                style={{
                  width: "100%",
                  height: 220,
                  borderRadius: 6,
                  overflow: "hidden",
                  border: "1px solid var(--border-subtle)",
                  background: "var(--bg-base)",
                  cursor: "pointer",
                  position: "relative",
                  transition: "border-color 0.15s ease",
                }}
                onMouseEnter={(e) => (e.currentTarget.style.borderColor = "#58a6ff")}
                onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border-subtle)")}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={product.imageUrl}
                  alt={product.name}
                  style={{ width: "100%", height: "100%", objectFit: "contain" }}
                />
              </div>
            ) : (
              <div style={{ padding: 30, textAlign: "center", background: "var(--bg-base)", borderRadius: 6, border: "1px dashed var(--border-subtle)", color: "var(--text-faint)" }}>
                <ImageIcon size={32} style={{ margin: "0 auto 8px auto" }} />
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Brak wgranego zdjęcia.</div>
                <Link
                  href={`/admin/produkty/${productId}/edytuj`}
                  style={{ fontSize: 11, color: "var(--tone-info)", fontWeight: 700, textDecoration: "none", marginTop: 4, display: "inline-block" }}
                >
                  + Dodaj zdjęcie w edycji
                </Link>
              </div>
            )}
          </div>

          {/* Supplier Card */}
          <div style={cardStyle}>
            <div style={{ ...sectionTitleStyle, justifyContent: "space-between" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Truck size={15} style={{ color: "var(--tone-info)" }} /> Wykonawca Obróbki
              </span>
              <button
                type="button"
                onClick={openSupplierModal}
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--tone-info)",
                  cursor: "pointer",
                  fontSize: 11,
                  fontWeight: 600,
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "2px 6px",
                  borderRadius: 4,
                }}
              >
                <Edit3 size={12} /> {product.supplier ? "Zmień" : "Przypisz"}
              </button>
            </div>

            {product.supplier ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text-primary)" }}>{product.supplier.name}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)", fontFamily: "monospace", marginTop: 2 }}>NIP: {product.supplier.nip}</div>
                  </div>
                  <Link
                    href="/admin/konfiguracje"
                    style={{ padding: 6, background: "rgba(59, 130, 246, 0.15)", border: "1px solid rgba(59, 130, 246, 0.3)", borderRadius: 6, color: "var(--tone-info)" }}
                    title="Przejdź do dostawców"
                  >
                    <Building2 size={15} />
                  </Link>
                </div>

                <div style={{ borderTop: "1px solid var(--border-default)", paddingTop: 8, display: "flex", flexDirection: "column", gap: 6, fontSize: 11, color: "var(--text-secondary)" }}>
                  {product.supplier.phone && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <Phone size={12} style={{ color: "var(--text-muted)" }} /> {product.supplier.phone}
                    </div>
                  )}
                  {product.supplier.email && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <Mail size={12} style={{ color: "var(--text-muted)" }} /> {product.supplier.email}
                    </div>
                  )}
                  {product.supplier.city && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <MapPin size={12} style={{ color: "var(--text-muted)" }} /> {product.supplier.city}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div style={{ padding: 20, textAlign: "center", background: "var(--bg-base)", borderRadius: 6, border: "1px dashed var(--border-subtle)", display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                <Building2 size={24} style={{ color: "var(--text-faint)" }} />
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Brak przypisanego dostawcy.</div>
                <button
                  type="button"
                  onClick={openSupplierModal}
                  style={{
                    fontSize: 11,
                    color: "var(--tone-info)",
                    fontWeight: 700,
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    padding: "4px 8px",
                    borderRadius: 4,
                  }}
                >
                  + Przypisz dostawcę
                </button>
              </div>
            )}
          </div>

          {/* Lead Time Card */}
          <div style={cardStyle}>
            <div style={sectionTitleStyle}>
              <Clock size={15} style={{ color: "var(--tone-warning)" }} /> Czas Realizacji
            </div>

            {product.leadTimeDays !== undefined ? (
              <div style={{ background: "rgba(245, 158, 11, 0.1)", border: "1px solid rgba(245, 158, 11, 0.3)", borderRadius: 6, padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 36, height: 36, borderRadius: 6, background: "var(--tone-warning)", color: "#000", display: "grid", placeItems: "center" }}>
                  <Clock size={20} />
                </div>
                <div>
                  <div style={{ fontSize: 20, fontWeight: 900, color: "var(--tone-warning)" }}>{product.leadTimeDays}</div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-secondary)" }}>
                    {product.leadTimeDays === 1 ? "Dzień roboczy" : "Dni robocze"}
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ fontSize: 11, color: "var(--text-muted)", fontStyle: "italic" }}>Nie określono czasu realizacji.</div>
            )}
          </div>

          {/* Dates Card */}
          <div style={{ ...cardStyle, fontSize: 11, color: "var(--text-muted)", display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <Calendar size={12} /> Utworzono: <strong style={{ color: "var(--text-secondary)" }}>{new Date(product.createdAt).toLocaleDateString("pl-PL")}</strong>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <Calendar size={12} /> Modyfikacja: <strong style={{ color: "var(--text-secondary)" }}>{new Date(product.updatedAt).toLocaleDateString("pl-PL")}</strong>
            </div>
          </div>
        </div>
      </div>
        </div>
      </main>

      {/* Modal: Przypisz Dostawcę */}
      {showSupplierModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.75)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 999,
            padding: 20,
          }}
          onClick={() => setShowSupplierModal(false)}
        >
          <div
            style={{
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
              width: "100%",
              maxWidth: 460,
              padding: 20,
              color: "var(--text-primary)",
              boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.5)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16, borderBottom: "1px solid var(--border-default)", paddingBottom: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 700 }}>
                <Truck size={16} style={{ color: "var(--tone-info)" }} /> Przypisz Dostawcę / Wykonawcę
              </div>
              <button
                type="button"
                onClick={() => setShowSupplierModal(false)}
                style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveSupplier} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", display: "block", marginBottom: 6 }}>
                  Wybierz Wykonawcę / Dostawcę
                </label>
                <select
                  value={supplierIdState}
                  onChange={(e) => setSupplierIdState(e.target.value)}
                  style={{
                    width: "100%",
                    background: "var(--bg-base)",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 6,
                    padding: "8px 12px",
                    color: "var(--text-primary)",
                    fontSize: 13,
                    outline: "none",
                  }}
                >
                  <option value="">— Brak dostawcy —</option>
                  {suppliers?.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.name} (NIP: {s.nip})
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 10, borderTop: "1px solid var(--border-default)", paddingTop: 14 }}>
                <button
                  type="button"
                  onClick={() => setShowSupplierModal(false)}
                  style={{
                    background: "var(--bg-elevated)",
                    border: "1px solid var(--border-subtle)",
                    color: "var(--text-secondary)",
                    padding: "8px 14px",
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={isSavingSupplier}
                  style={{
                    background: "#3b82f6",
                    border: "none",
                    color: "#ffffff",
                    padding: "8px 16px",
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <Check size={14} /> Zapisz Dostawcę
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* MODAL PODGLĄDU ZDJĘCIA */}
      {showImageModal && product.imageUrl && (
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
          onClick={() => setShowImageModal(false)}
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
                <ImageIcon size={18} color="#58a6ff" /> {product.name}
              </span>
              <button
                type="button"
                onClick={() => setShowImageModal(false)}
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
                src={product.imageUrl}
                alt={product.name}
                style={{ maxWidth: "82vw", maxHeight: "75vh", objectFit: "contain", borderRadius: 6 }}
              />
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={showDeleteModal}
        title="Usuń pozycję"
        description={
          <>
            Czy na pewno chcesz usunąć pozycję <strong>„{product.name}”</strong>?
          </>
        }
        loading={deletingProduct}
        onCancel={() => {
          if (!deletingProduct) setShowDeleteModal(false);
        }}
        onConfirm={confirmDelete}
      />
    </>
  );
}

