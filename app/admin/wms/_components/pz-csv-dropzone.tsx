"use client";

import { useRef, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useAction, useConvex, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Upload, Sparkles, FileUp, AlertTriangle, CheckCircle2, X } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { SupplierCombobox } from "@/components/ui/supplier-combobox";
import {
  applyMappingToCsv,
  decodeCsvBuffer,
  heuristicSchemaFromHeaders,
  matchPresetSchema,
  parseCsvRaw,
  type CsvMappingSchema,
} from "../_lib/csvPzParser";
import { Btn, C, Field, Grid, errMsg, fmtNum, inputStyle } from "./ui";

type RawCsvState = {
  fileName: string;
  encoding: "utf-8" | "windows-1250";
  headers: string[];
  rows: string[][];
  delimiter: ";" | "," | "\t";
  headerSignature: string;
};

export function PzCsvDropzone({
  documentId,
  compact = false,
  onImported,
}: {
  documentId?: Id<"wms_documents">;
  compact?: boolean;
  onImported?: () => void;
}) {
  const router = useRouter();
  const convex = useConvex();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const materials = useQuery(api.wms.listProfiles, { allCategories: true }) ?? [];
  const locations = useQuery(api.wms.listLocations, { onlyActive: true }) ?? [];
  const suppliers = useQuery(api.suppliers.list, { onlyActive: true }) ?? [];
  const defaultGlassMaterial = useQuery(api.wmsCsvImport.resolveDefaultGlassMaterial, {});

  const analyzeCsvWithAi = useAction(api.wmsCsvImport.analyzeCsvWithAi);
  const saveImportProfile = useMutation(api.wmsCsvImport.saveImportProfile);
  const importPzFromCsv = useMutation(api.wmsCsvImport.importPzFromCsv);

  const [isDragging, setIsDragging] = useState(false);
  const [rawCsv, setRawCsv] = useState<RawCsvState | null>(null);
  const [schema, setSchema] = useState<CsvMappingSchema | null>(null);
  const [schemaSource, setSchemaSource] = useState<"preset" | "profile" | "ai" | "heuristic">("preset");
  const [aiBusy, setAiBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);

  // Pola edytowalne w podglądzie
  const [supplier, setSupplier] = useState("");
  const [externalDocNumber, setExternalDocNumber] = useState("");
  const [materialId, setMaterialId] = useState<string>("__AUTO__");
  const [toLocationId, setToLocationId] = useState<string>("");
  const [saveProfile, setSaveProfile] = useState(true);

  const activeSchema = schema;

  const parsed = useMemo(() => {
    if (!rawCsv || !activeSchema) return null;
    return applyMappingToCsv(rawCsv.headers, rawCsv.rows, activeSchema);
  }, [rawCsv, activeSchema]);

  const ssccList = useMemo(
    () => (parsed ? parsed.lines.map((l) => l.ssccCode).filter(Boolean) as string[] : []),
    [parsed],
  );

  const duplicateSsccInDb = useQuery(
    api.wmsCsvImport.checkDuplicateSscc,
    ssccList.length > 0 ? { ssccCodes: ssccList } : "skip",
  ) ?? [];

  async function processFile(file: File) {
    const ext = file.name.includes(".") ? file.name.split(".").pop()?.toLowerCase() ?? "" : "";
    const isCsv = ext === "csv" || file.type.includes("csv") || file.type.includes("text/plain");
    if (!isCsv) {
      toast.info(
        `Format „.${ext || "nieznany"}” nie jest jeszcze obsługiwany — obecnie zaimportujesz pliki CSV (wkrótce PDF, XLSX).`,
      );
      return;
    }

    return processCsvFile(file);
  }

  async function processCsvFile(file: File) {

    try {
      const buffer = await file.arrayBuffer();
      const { text, encoding } = decodeCsvBuffer(buffer);
      const raw = parseCsvRaw(text);

      if (raw.headers.length === 0 || raw.rows.length === 0) {
        toast.error("Plik CSV jest pusty lub nie zawiera wierszy danych.");
        return;
      }

      const nextRaw: RawCsvState = {
        fileName: file.name,
        encoding,
        ...raw,
      };
      setRawCsv(nextRaw);
      setSupplier("");
      setMaterialId(defaultGlassMaterial?._id ?? "__AUTO__");
      setToLocationId("");

      const preset = matchPresetSchema(raw.headers);
      if (preset) {
        setSchema(preset);
        setSchemaSource("preset");
        const p = applyMappingToCsv(raw.headers, raw.rows, preset);
        setExternalDocNumber(p.supplierOrders.join(", "));
        return;
      }

      const existingProfile = raw.headerSignature
        ? await convex.query(api.wmsCsvImport.getProfileBySignature, {
            headerSignature: raw.headerSignature,
          })
        : null;

      if (existingProfile?.mapping) {
        const profSchema = existingProfile.mapping as CsvMappingSchema;
        setSchema(profSchema);
        setSchemaSource("profile");
        const p = applyMappingToCsv(raw.headers, raw.rows, profSchema);
        setExternalDocNumber(p.supplierOrders.join(", "));
        return;
      }

      // Nieznany format — uruchom AI (z bezpiecznym fallbackiem heurystycznym)
      await runAiAnalysis(nextRaw);
    } catch (e) {
      toast.error(errMsg(e));
    }
  }

  async function runAiAnalysis(targetRaw: RawCsvState) {
    setAiBusy(true);
    try {
      const res = await analyzeCsvWithAi({
        fileName: targetRaw.fileName,
        headers: targetRaw.headers,
        sampleRows: targetRaw.rows.slice(0, 5),
      });

      if (res.success && res.schema) {
        const aiSchema = res.schema as CsvMappingSchema;
        setSchema(aiSchema);
        setSchemaSource("ai");
        const p = applyMappingToCsv(targetRaw.headers, targetRaw.rows, aiSchema);
        setExternalDocNumber(p.supplierOrders.join(", "));
        toast.success("AI dopasowało schemat kolumn pliku CSV");
      } else {
        const fallback = heuristicSchemaFromHeaders(targetRaw.headers);
        setSchema(fallback);
        setSchemaSource("heuristic");
        const p = applyMappingToCsv(targetRaw.headers, targetRaw.rows, fallback);
        setExternalDocNumber(p.supplierOrders.join(", "));
        if (res.message) toast.info(res.message);
      }
    } catch (e) {
      const fallback = heuristicSchemaFromHeaders(targetRaw.headers);
      setSchema(fallback);
      setSchemaSource("heuristic");
      toast.error(`Błąd analizy AI (${errMsg(e)}). Użyto dopasowania lokalnego.`);
    } finally {
      setAiBusy(false);
    }
  }

  function closeModal() {
    setRawCsv(null);
    setSchema(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  const isSupplierValid = useMemo(
    () => suppliers.some((s) => s.name === supplier.trim()),
    [suppliers, supplier],
  );

  async function handleConfirmImport() {
    if (!rawCsv || !activeSchema || !parsed) return;
    if (!documentId && !isSupplierValid) {
      toast.error("Wybierz dostawcę z listy.");
      return;
    }
    if (parsed.lines.length === 0) {
      toast.error("Brak pozycji do zaimportowania.");
      return;
    }

    setImportBusy(true);
    try {
      if (saveProfile && schemaSource !== "preset") {
        await saveImportProfile({
          name: activeSchema.profileName || `Profil CSV (${rawCsv.fileName})`,
          headerSignature: rawCsv.headerSignature,
          supplierName: supplier.trim() || activeSchema.suggestedSupplier || undefined,
          delimiter: rawCsv.delimiter,
          decimalSeparator: activeSchema.decimalSeparator,
          mapping: activeSchema,
        });
      }

      const rackNames = parsed.racks
        .map((r) => r.rackNumber)
        .filter((r) => r !== "BEZ STOJAKA")
        .join(", ");
      const notesSummary = [
        `Import pliku: ${rawCsv.fileName}`,
        rackNames ? `Stojaki: ${rackNames}` : null,
        `Suma: ${fmtNum(parsed.totals.totalM2, 2)} m², ${fmtNum(parsed.totals.totalKg, 2)} kg`,
      ]
        .filter(Boolean)
        .join(" | ");

      const res = await importPzFromCsv({
        documentId,
        supplier: supplier.trim() || undefined,
        externalDocNumber: externalDocNumber.trim() || undefined,
        expectedBundles: parsed.totals.rackCount || undefined,
        notes: notesSummary,
        defaultMaterialId:
          materialId !== "__AUTO__" ? (materialId as Id<"materials">) : undefined,
        defaultToLocationId: toLocationId
          ? (toLocationId as Id<"wms_locations">)
          : undefined,
        lines: parsed.lines.map((l) => ({
          quantityPieces: l.quantityPieces,
          widthMm: l.widthMm,
          heightMm: l.heightMm,
          thicknessMm: l.thicknessMm,
          weightKg: l.weightKg,
          ssccCode: l.ssccCode,
          heatNumber: l.rackNumber,
          externalCode: l.externalCode,
          customAttributes: {
            glazingType: l.description,
            areaM2: l.areaM2,
            rackNumber: l.rackNumber,
            recipientOrderNumber: l.recipientOrderNumber,
            supplierOrderNumber: l.supplierOrderNumber,
            positionNo: l.positionNo,
            productionJob: l.productionJob,
            producedAt: l.producedAt,
          },
          note: l.note,
        })),
      });

      toast.success(
        documentId
          ? `Dodano ${res.insertedCount} pozycji z pliku do dokumentu ${res.number}`
          : `Utworzono szkic ${res.number} z ${res.insertedCount} pozycjami`,
      );

      closeModal();
      onImported?.();
      if (!documentId) {
        router.push(`/admin/wms/pz/${res.documentId}`);
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setImportBusy(false);
    }
  }

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv,.pdf,.xlsx,.xls"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void processFile(f);
        }}
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void processFile(f);
        }}
        onClick={() => fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        style={{
          border: `1.5px dashed ${isDragging ? C.accent : C.border}`,
          background: isDragging ? "rgba(88, 166, 255, 0.08)" : C.card,
          borderRadius: 8,
          padding: compact ? "12px 16px" : "18px 20px",
          marginBottom: compact ? 12 : 16,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          cursor: "pointer",
          transition: "border-color 0.15s, background 0.15s",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div
            style={{
              width: compact ? 34 : 40,
              height: compact ? 34 : 40,
              borderRadius: 8,
              background: "rgba(88, 166, 255, 0.12)",
              color: C.accent,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <Upload size={compact ? 17 : 20} />
          </div>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 600, color: C.text }}>
              {documentId
                ? "Przeciągnij i upuść plik dostawcy, aby dograć pozycje do tego PZ"
                : "Przeciągnij i upuść plik z dokumentem dostawcy, aby utworzyć PZ"}
            </div>
            <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
              Automatyczne rozpoznawanie struktury dokumentu i dopasowanie przez AI · Obsługiwane formaty: CSV (wkrótce PDF, XLSX)
            </div>
          </div>
        </div>
        <span onClick={(e) => e.stopPropagation()}>
          <Btn onClick={() => fileInputRef.current?.click()}>
            <FileUp size={14} style={{ marginRight: 6, verticalAlign: -2 }} />
            Wybierz plik
          </Btn>
        </span>
      </div>

      {/* Modal podglądu importu CSV */}
      {rawCsv && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.72)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            style={{
              background: C.card,
              border: `1px solid ${C.border}`,
              borderRadius: 10,
              width: "min(1080px, 100%)",
              maxHeight: "90vh",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            {/* Nagłówek modala */}
            <div
              style={{
                padding: "14px 18px",
                borderBottom: `1px solid ${C.border}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                background: C.head,
              }}
            >
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: C.text }}>
                  Import pliku → {documentId ? "Dogranie pozycji do PZ" : "Nowy dokument PZ"}
                </div>
                <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
                  Plik: <strong style={{ color: C.text }}>{rawCsv.fileName}</strong> · Kodowanie:{" "}
                  {rawCsv.encoding} · Separator: <code>{rawCsv.delimiter === "\t" ? "TAB" : rawCsv.delimiter}</code>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{
                    fontSize: 11.5,
                    padding: "4px 9px",
                    borderRadius: 999,
                    background:
                      schemaSource === "ai"
                        ? "rgba(163, 113, 247, 0.16)"
                        : "rgba(63, 185, 80, 0.14)",
                    color: schemaSource === "ai" ? "#d2a8ff" : C.green,
                    fontWeight: 600,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                  }}
                >
                  <CheckCircle2 size={13} />
                  {schemaSource === "preset"
                    ? "Preset: Pilkington"
                    : schemaSource === "profile"
                      ? "Zapisany profil"
                      : schemaSource === "ai"
                        ? "Dopasowano przez AI"
                        : "Dopasowanie lokalne"}
                </span>
                <Btn
                  onClick={() => void runAiAnalysis(rawCsv)}
                  disabled={aiBusy}
                >
                  <Sparkles size={13} style={{ marginRight: 5, verticalAlign: -2 }} />
                  {aiBusy ? "Analiza AI…" : "Dopasuj AI"}
                </Btn>
                <button
                  type="button"
                  onClick={closeModal}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: C.muted,
                    cursor: "pointer",
                    padding: 4,
                  }}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Treść przewijalna */}
            <div style={{ padding: 18, overflowY: "auto", flex: 1 }}>
              {aiBusy ? (
                <div style={{ padding: 32, textAlign: "center", color: C.muted, fontSize: 13 }}>
                  AI analizuje nagłówki i strukturę pliku CSV…
                </div>
              ) : parsed ? (
                <>
                  {!documentId && (
                    <Grid cols={4}>
                      <Field label="Dostawca *">
                        <SupplierCombobox
                          value={supplier}
                          onChange={setSupplier}
                          placeholder="Szukaj lub wybierz dostawcę..."
                          required
                          style={{
                            height: 33,
                            borderColor: !isSupplierValid ? C.amber : undefined,
                          }}
                        />
                      </Field>
                      <Field label="Nr zam. / WZ dostawcy">
                        <input
                          style={inputStyle}
                          value={externalDocNumber}
                          onChange={(e) => setExternalDocNumber(e.target.value)}
                          placeholder="np. 5340269"
                        />
                      </Field>
                      <Field label="Domyślny indeks materiałowy">
                        <select
                          style={inputStyle}
                          value={materialId}
                          onChange={(e) => setMaterialId(e.target.value)}
                        >
                          <option value="__AUTO__">
                            {defaultGlassMaterial
                              ? `Auto: ${defaultGlassMaterial.name}`
                              : "Auto: Szyba zespolona — wg specyfikacji"}
                          </option>
                          {materials.map((m) => (
                            <option key={m.material._id} value={m.material._id}>
                              {m.material.name}
                              {m.material.sku ? ` (${m.material.sku})` : ""}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Lokalizacja przyjęcia (opcjonalnie)">
                        <select
                          style={inputStyle}
                          value={toLocationId}
                          onChange={(e) => setToLocationId(e.target.value)}
                        >
                          <option value="">— Brak (strefa domyślna) —</option>
                          {locations.map((loc) => (
                            <option key={loc._id} value={loc._id}>
                              {loc.code} — {loc.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </Grid>
                  )}

                  <div style={{ marginTop: documentId ? 0 : 14 }} />

                  {/* Ostrzeżenia */}
                  {(parsed.warnings.length > 0 || duplicateSsccInDb.length > 0) && (
                    <div
                      style={{
                        background: "rgba(210, 153, 34, 0.12)",
                        border: `1px solid ${C.amber}`,
                        borderRadius: 8,
                        padding: "10px 12px",
                        marginBottom: 14,
                        fontSize: 12,
                        color: C.text,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          fontWeight: 600,
                          color: C.amber,
                          marginBottom: 4,
                        }}
                      >
                        <AlertTriangle size={14} />
                        Uwagi przed importem
                      </div>
                      <ul style={{ margin: 0, paddingLeft: 18 }}>
                        {parsed.warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                        {duplicateSsccInDb.length > 0 && (
                          <li>
                            Kody szyb już istniejące w WMS ({duplicateSsccInDb.length}):{" "}
                            {duplicateSsccInDb.slice(0, 5).join(", ")}
                            {duplicateSsccInDb.length > 5 ? "…" : ""}
                          </li>
                        )}
                      </ul>
                    </div>
                  )}

                  {/* Tabela podglądu */}
                  <div
                    style={{
                      border: `1px solid ${C.border}`,
                      borderRadius: 8,
                      overflow: "auto",
                      maxHeight: 320,
                    }}
                  >
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                      <thead>
                        <tr style={{ background: C.head, textAlign: "left", color: C.muted }}>
                          <th style={{ padding: "8px 10px" }}>#</th>
                          <th style={{ padding: "8px 10px" }}>Stojak</th>
                          <th style={{ padding: "8px 10px" }}>Zam. odb.</th>
                          <th style={{ padding: "8px 10px" }}>Wymiary (mm)</th>
                          <th style={{ padding: "8px 10px" }}>Opis pakietu</th>
                          <th style={{ padding: "8px 10px" }}>m²</th>
                          <th style={{ padding: "8px 10px" }}>kg</th>
                          <th style={{ padding: "8px 10px" }}>Szt</th>
                          <th style={{ padding: "8px 10px" }}>Kod szyby (SSCC)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsed.lines.map((line) => (
                          <tr
                            key={line.rowIndex}
                            style={{ borderTop: `1px solid ${C.border}`, color: C.text }}
                          >
                            <td style={{ padding: "7px 10px", color: C.muted }}>{line.rowIndex}</td>
                            <td style={{ padding: "7px 10px", fontFamily: "monospace" }}>
                              {line.rackNumber ?? "—"}
                            </td>
                            <td style={{ padding: "7px 10px" }}>
                              {line.recipientOrderNumber ?? "—"}
                            </td>
                            <td style={{ padding: "7px 10px", whiteSpace: "nowrap" }}>
                              {line.widthMm ?? "?"} × {line.heightMm ?? "?"}
                              {line.thicknessMm ? ` × ${line.thicknessMm}` : ""}
                            </td>
                            <td
                              style={{
                                padding: "7px 10px",
                                maxWidth: 260,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                color: line.description ? C.text : C.amber,
                              }}
                              title={line.description ?? "Brak opisu"}
                            >
                              {line.description ?? "(brak opisu)"}
                            </td>
                            <td style={{ padding: "7px 10px" }}>
                              {line.areaM2 !== undefined ? fmtNum(line.areaM2, 2) : "—"}
                            </td>
                            <td style={{ padding: "7px 10px" }}>
                              {line.weightKg !== undefined ? fmtNum(line.weightKg, 2) : "—"}
                            </td>
                            <td style={{ padding: "7px 10px" }}>{line.quantityPieces}</td>
                            <td style={{ padding: "7px 10px", fontFamily: "monospace" }}>
                              {line.ssccCode ?? "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </div>

            {/* Stopka modala */}
            <div
              style={{
                padding: "12px 18px",
                borderTop: `1px solid ${C.border}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                background: C.head,
              }}
            >
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 12,
                  color: C.muted,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={saveProfile}
                  onChange={(e) => setSaveProfile(e.target.checked)}
                />
                Zapamiętaj układ danych dla kolejnych plików
              </label>

              <div style={{ display: "flex", gap: 8 }}>
                <Btn onClick={closeModal}>Anuluj</Btn>
                <Btn
                  primary
                  onClick={() => void handleConfirmImport()}
                  disabled={
                    importBusy ||
                    aiBusy ||
                    !parsed ||
                    parsed.lines.length === 0 ||
                    (!documentId && !isSupplierValid)
                  }
                >
                  {importBusy
                    ? "Importowanie…"
                    : documentId
                      ? `Dodaj ${parsed?.lines.length ?? 0} pozycji do PZ`
                      : `Utwórz szkic PZ (${parsed?.lines.length ?? 0} poz.)`}
                </Btn>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
