"use client";

import React, { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Wrench,
  Layers,
  Package,
  Sparkles,
  Image as ImageIcon,
  Upload,
  Trash2,
  ArrowLeft,
  PenTool,
  Truck,
  DollarSign,
  Clock,
  Sliders,
  FileText,
} from "lucide-react";
import { toast } from "sonner";
import { I } from "../../../_lib/icons";
import { RibbonBtn, RibbonGroup } from "../../../_components/ribbon";
import { PaintEditor } from "../../_components/PaintEditor";

const COMMON_UNITS = ["szt.", "mb.", "m²", "kg", "kpl.", "godz.", "usł."];

export default function EditProductPage() {
  const params = useParams();
  const router = useRouter();
  const productId = params.id as Id<"products">;

  const product = useQuery(api.products.get, { id: productId });
  const suppliers = useQuery(api.suppliers.list, { onlyActive: true });
  const updateProduct = useMutation(api.products.update);
  const generateUploadUrl = useMutation(api.products.generateUploadUrl);

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [category, setCategory] = useState("");
  const [type, setType] = useState<"product" | "service" | "outsourcing">("outsourcing");
  const [unit, setUnit] = useState("szt.");
  const [customUnit, setCustomUnit] = useState("");
  const [description, setDescription] = useState("");

  const [supplierId, setSupplierId] = useState("");
  const [priceNetto, setPriceNetto] = useState("");
  const [vatRate, setVatRate] = useState("23");
  const [priceBrutto, setPriceBrutto] = useState("");
  const [leadTimeDays, setLeadTimeDays] = useState("");
  const [notes, setNotes] = useState("");
  const [isActive, setIsActive] = useState(true);

  const [imageSourceMode, setImageSourceMode] = useState<"upload" | "draw">("upload");

  // Image Upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [existingImageId, setExistingImageId] = useState<Id<"_storage"> | undefined>(undefined);
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (product) {
      setName(product.name);
      setCode(product.code ?? "");
      setCategory(product.category ?? "");
      setType(product.type);
      if (COMMON_UNITS.includes(product.unit)) {
        setUnit(product.unit);
        setCustomUnit("");
      } else {
        setUnit("custom");
        setCustomUnit(product.unit);
      }
      setDescription(product.description ?? "");
      setSupplierId(product.supplierId ?? "");
      setPriceNetto(product.priceNetto !== undefined ? product.priceNetto.toString() : "");
      setVatRate(product.vatRate !== undefined ? product.vatRate.toString() : "23");
      setPriceBrutto(product.priceBrutto !== undefined ? product.priceBrutto.toString() : "");
      setLeadTimeDays(product.leadTimeDays !== undefined ? product.leadTimeDays.toString() : "");
      setNotes(product.notes ?? "");
      setIsActive(product.isActive ?? true);

      setExistingImageId(product.imageId);
      setImagePreview(product.imageUrl ?? null);
    }
  }, [product]);

  // Recalculate Brutto when Netto or VAT changes
  const handleNettoChange = (val: string) => {
    setPriceNetto(val);
    const numNetto = parseFloat(val);
    const numVat = parseFloat(vatRate) || 23;
    if (!isNaN(numNetto)) {
      setPriceBrutto((numNetto * (1 + numVat / 100)).toFixed(2));
    } else {
      setPriceBrutto("");
    }
  };

  const handleVatChange = (val: string) => {
    setVatRate(val);
    const numNetto = parseFloat(priceNetto);
    const numVat = parseFloat(val) || 0;
    if (!isNaN(numNetto)) {
      setPriceBrutto((numNetto * (1 + numVat / 100)).toFixed(2));
    }
  };

  if (product === undefined) {
    return (
      <div style={{ padding: 40, background: "var(--bg-base)", minHeight: "100vh", color: "var(--text-muted)", textAlign: "center" }}>
        Ładowanie danych pozycji...
      </div>
    );
  }

  if (product === null) {
    return (
      <div style={{ padding: 40, background: "var(--bg-base)", minHeight: "100vh", color: "var(--text-muted)", textAlign: "center" }}>
        Nie znaleziono pozycji do edycji.
      </div>
    );
  }

  const finalUnit = unit === "custom" ? customUnit.trim() : unit;

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Wybierz plik graficzny (JPG, PNG, WEBP, SVG).");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast.error("Maksymalny rozmiar pliku to 10 MB.");
      return;
    }

    setSelectedFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const handleRemoveImage = () => {
    setSelectedFile(null);
    setImagePreview(null);
    setExistingImageId(undefined);
  };

  const handleApplyDrawing = (file: File) => {
    setSelectedFile(file);
    setImagePreview(URL.createObjectURL(file));
    setImageSourceMode("upload");
    setExistingImageId(undefined);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Nazwa produktu/usługi jest wymagana.");
      return;
    }
    if (!finalUnit) {
      toast.error("Wybierz lub podaj jednostkę miary.");
      return;
    }

    setIsSubmitting(true);

    try {
      let finalStorageId = existingImageId;

      // Upload new image if selected
      if (selectedFile) {
        setIsUploadingImage(true);
        const postUrl = await generateUploadUrl();
        const result = await fetch(postUrl, {
          method: "POST",
          headers: { "Content-Type": selectedFile.type },
          body: selectedFile,
        });

        if (!result.ok) {
          throw new Error("Wgrywanie zdjęcia nie powiodło się.");
        }

        const { storageId } = await result.json();
        finalStorageId = storageId as Id<"_storage">;
        setIsUploadingImage(false);
      }

      await updateProduct({
        id: productId,
        name: name.trim(),
        code: code.trim() || undefined,
        category: category.trim() || undefined,
        type,
        unit: finalUnit,
        description: description.trim() || undefined,
        supplierId: supplierId ? (supplierId as Id<"suppliers">) : undefined,
        priceNetto: priceNetto ? parseFloat(priceNetto) : undefined,
        vatRate: vatRate ? parseFloat(vatRate) : 23,
        priceBrutto: priceBrutto ? parseFloat(priceBrutto) : undefined,
        leadTimeDays: leadTimeDays ? parseInt(leadTimeDays, 10) : undefined,
        notes: notes.trim() || undefined,
        isActive,
        imageId: finalStorageId,
      });

      toast.success("Zmiany zostały zapisane!");
      router.push(`/admin/produkty/${productId}`);
    } catch (err) {
      console.error(err);
      toast.error(
        err instanceof Error ? err.message : "Wystąpił błąd podczas zapisu."
      );
    } finally {
      setIsSubmitting(false);
      setIsUploadingImage(false);
    }
  };

  const cardStyle: React.CSSProperties = {
    background: "var(--bg-surface)",
    border: "1px solid var(--border-subtle)",
    borderRadius: 8,
    padding: 18,
    color: "var(--text-primary)",
  };

  const inputStyle: React.CSSProperties = {
    background: "var(--bg-base)",
    border: "1px solid var(--border-subtle)",
    color: "var(--text-primary)",
    borderRadius: 6,
    padding: "8px 12px",
    fontSize: 13,
    width: "100%",
    outline: "none",
  };

  const labelStyle: React.CSSProperties = {
    fontSize: 11,
    fontWeight: 600,
    color: "var(--text-muted)",
    display: "flex",
    flexDirection: "column",
    gap: 4,
  };

  return (
    <>
      <div className="fluent-ribbon">
        <RibbonGroup label="Nawigacja">
          <RibbonBtn
            icon={<ArrowLeft size={22} />}
            label="Wróć"
            onClick={() => router.push(`/admin/produkty/${productId}`)}
          />
        </RibbonGroup>
        <RibbonGroup label="Akcje">
          <RibbonBtn
            icon={<I.save s={22} />}
            label="Zapisz"
            primary
            onClick={() => {
              const form = document.getElementById("edit-product-form") as HTMLFormElement;
              if (form) form.requestSubmit();
            }}
            disabled={isSubmitting}
          />
        </RibbonGroup>
      </div>

      <main className="fluent-content">
        <div style={{ padding: 20 }}>
          <form id="edit-product-form" onSubmit={handleSubmit} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
            {/* Lewa kolumna: Pola formularza */}
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {/* Wybór typu */}
              <div style={cardStyle}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 12, display: "flex", alignItems: "center", gap: 6 }}>
                  <Sparkles size={14} style={{ color: "var(--tone-info)" }} />
                  Wybór Typu Pozycji *
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
                  <div
                    onClick={() => setType("outsourcing")}
                    style={{
                      background: type === "outsourcing" ? "rgba(168, 85, 247, 0.12)" : "var(--bg-base)",
                      border: type === "outsourcing" ? "1px solid #c084fc" : "1px solid var(--border-default)",
                      borderRadius: 8,
                      padding: "14px 10px",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      transition: "all 120ms ease",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 13, color: type === "outsourcing" ? "#c084fc" : "var(--text-primary)" }}>
                      <Wrench size={16} /> Obróbka
                    </div>
                    <input type="radio" name="productType" checked={type === "outsourcing"} readOnly style={{ accentColor: "#c084fc" }} />
                  </div>

                  <div
                    onClick={() => setType("service")}
                    style={{
                      background: type === "service" ? "rgba(59, 130, 246, 0.12)" : "var(--bg-base)",
                      border: type === "service" ? "1px solid #60a5fa" : "1px solid var(--border-default)",
                      borderRadius: 8,
                      padding: "14px 10px",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      transition: "all 120ms ease",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 13, color: type === "service" ? "#60a5fa" : "var(--text-primary)" }}>
                      <Layers size={16} /> Usługa
                    </div>
                    <input type="radio" name="productType" checked={type === "service"} readOnly style={{ accentColor: "#60a5fa" }} />
                  </div>

                  <div
                    onClick={() => setType("product")}
                    style={{
                      background: type === "product" ? "rgba(34, 197, 94, 0.12)" : "var(--bg-base)",
                      border: type === "product" ? "1px solid #4ade80" : "1px solid var(--border-default)",
                      borderRadius: 8,
                      padding: "14px 10px",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      transition: "all 120ms ease",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, fontSize: 13, color: type === "product" ? "#4ade80" : "var(--text-primary)" }}>
                      <Package size={16} /> Produkt
                    </div>
                    <input type="radio" name="productType" checked={type === "product"} readOnly style={{ accentColor: "#4ade80" }} />
                  </div>
                </div>
              </div>

              {/* Podstawowe dane */}
              <div style={cardStyle}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 12, display: "flex", alignItems: "center", gap: 6 }}>
                  <FileText size={14} style={{ color: "var(--tone-info)" }} />
                  Podstawowe Informacje
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 120px", gap: 12, marginBottom: 12 }}>
                  <label style={labelStyle}>
                    Nazwa Pozycji *
                    <input
                      type="text"
                      required
                      placeholder="np. Lakierowanie proszkowe RAL 9016 MAT"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      style={inputStyle}
                    />
                  </label>
                  <label style={labelStyle}>
                    Jednostka *
                    <select
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                      style={inputStyle}
                    >
                      {COMMON_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                      <option value="custom">Własna...</option>
                    </select>
                  </label>
                </div>
                {unit === "custom" && (
                  <div style={{ marginBottom: 12 }}>
                    <label style={labelStyle}>
                      Wpisz Własną Jednostkę *
                      <input
                        type="text"
                        placeholder="np. m3, paleta"
                        value={customUnit}
                        onChange={(e) => setCustomUnit(e.target.value)}
                        style={inputStyle}
                      />
                    </label>
                  </div>
                )}

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
                  <label style={labelStyle}>
                    Kod / SKU Wewnętrzny
                    <input
                      type="text"
                      placeholder="np. OUT-LAK-001"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      style={inputStyle}
                    />
                  </label>

                  <label style={labelStyle}>
                    Kategoria
                    <input
                      type="text"
                      placeholder="np. Lakierowanie Proszkowe"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      style={inputStyle}
                    />
                  </label>
                </div>
                
                <label style={labelStyle}>
                  Opis Techniczny / Zakres
                  <textarea
                    rows={3}
                    placeholder="Dodatkowy opis techniczny..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    style={{ ...inputStyle, resize: "vertical" }}
                  />
                </label>
              </div>

              {/* Sekcja Dostawcy / Wykonawcy */}
              <div style={cardStyle}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 12, display: "flex", alignItems: "center", gap: 6 }}>
                  <Truck size={14} style={{ color: "var(--tone-info)" }} />
                  Dostawca / Wykonawca Obróbki
                </div>

                <label style={labelStyle}>
                  Wykonawca / Dostawca
                  <select
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    style={inputStyle}
                  >
                    <option value="">— Brak dostawcy —</option>
                    {suppliers?.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.name} (NIP: {s.nip})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Sekcja Cen i Czasu Realizacji */}
              <div style={cardStyle}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 12, display: "flex", alignItems: "center", gap: 6 }}>
                  <DollarSign size={14} style={{ color: "var(--tone-success)" }} />
                  Cena i Czas Realizacji
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 80px 1fr 120px", gap: 10, marginBottom: 12 }}>
                  <label style={labelStyle}>
                    Cena Netto (PLN)
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={priceNetto}
                      onChange={(e) => handleNettoChange(e.target.value)}
                      style={inputStyle}
                    />
                  </label>

                  <label style={labelStyle}>
                    VAT (%)
                    <input
                      type="number"
                      step="1"
                      placeholder="23"
                      value={vatRate}
                      onChange={(e) => handleVatChange(e.target.value)}
                      style={inputStyle}
                    />
                  </label>

                  <label style={labelStyle}>
                    Cena Brutto (PLN)
                    <input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      value={priceBrutto}
                      onChange={(e) => setPriceBrutto(e.target.value)}
                      style={inputStyle}
                    />
                  </label>

                  <label style={labelStyle}>
                    Czas realiz. (dni)
                    <input
                      type="number"
                      step="1"
                      placeholder="np. 3"
                      value={leadTimeDays}
                      onChange={(e) => setLeadTimeDays(e.target.value)}
                      style={inputStyle}
                    />
                  </label>
                </div>

                <label style={labelStyle}>
                  Notatki Wewnętrzne
                  <textarea
                    rows={2}
                    placeholder="Uwagi techniczne, poufne ustalenia z dostawcą..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    style={{ ...inputStyle, resize: "vertical" }}
                  />
                </label>

                <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 8 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 12, color: "var(--text-primary)", fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      style={{ accentColor: "#3b82f6", width: 16, height: 16 }}
                    />
                    Pozycja aktywna w katalogu
                  </label>
                </div>
              </div>
            </div>

            {/* Prawa kolumna: Zdjęcie */}
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ ...cardStyle, flex: 1, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.05em", display: "flex", alignItems: "center", gap: 6 }}>
                    <ImageIcon size={13} style={{ color: "var(--tone-info)" }} /> Grafika Pozycji
                  </div>
                  
                  <div style={{ display: "flex", background: "var(--bg-base)", borderRadius: 6, border: "1px solid var(--border-subtle)", padding: 2 }}>
                    <button
                      type="button"
                      onClick={() => setImageSourceMode("upload")}
                      style={{
                        background: imageSourceMode === "upload" ? "var(--bg-elevated)" : "transparent",
                        color: imageSourceMode === "upload" ? "var(--text-secondary)" : "var(--text-muted)",
                        border: "none",
                        borderRadius: 4,
                        padding: "4px 12px",
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: 6
                      }}
                    >
                      <Upload size={12} /> Wgraj plik
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageSourceMode("draw")}
                      style={{
                        background: imageSourceMode === "draw" ? "var(--bg-elevated)" : "transparent",
                        color: imageSourceMode === "draw" ? "var(--text-secondary)" : "var(--text-muted)",
                        border: "none",
                        borderRadius: 4,
                        padding: "4px 12px",
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: 6
                      }}
                    >
                      <PenTool size={12} /> Stwórz szkic
                    </button>
                  </div>
                </div>

                {imageSourceMode === "draw" ? (
                  <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 400 }}>
                    <PaintEditor onApply={handleApplyDrawing} />
                  </div>
                ) : (
                  <>
                    {imagePreview ? (
                      <div style={{ position: "relative", width: "100%", flex: 1, minHeight: 250, borderRadius: 6, overflow: "hidden", border: "1px solid var(--border-subtle)" }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={imagePreview}
                          alt="Podgląd zdjęcia"
                          style={{ width: "100%", height: "100%", objectFit: "contain", background: "var(--bg-base)" }}
                        />
                        <button
                          type="button"
                          onClick={handleRemoveImage}
                          style={{ position: "absolute", top: 6, right: 6, background: "rgba(248,81,73,0.9)", color: "#fff", border: "none", borderRadius: 4, padding: 6, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
                          title="Usuń zdjęcie"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ) : (
                      <label
                        style={{
                          border: "2px dashed var(--border-subtle)",
                          borderRadius: 6,
                          flex: 1,
                          minHeight: 250,
                          padding: 20,
                          textAlign: "center",
                          cursor: "pointer",
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 8,
                          background: "var(--bg-base)",
                          transition: "border 150ms",
                        }}
                      >
                        <Upload size={32} style={{ color: "var(--text-muted)" }} />
                        <span style={{ fontSize: 12, color: "var(--text-secondary)", fontWeight: 600 }}>Przeciągnij lub kliknij, aby wgrać zdjęcie</span>
                        <span style={{ fontSize: 10, color: "var(--text-muted)" }}>JPG, PNG, WEBP (max 10MB)</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleImageSelect}
                          style={{ display: "none" }}
                        />
                      </label>
                    )}
                  </>
                )}
              </div>
            </div>
          </form>
        </div>
      </main>
    </>
  );
}

