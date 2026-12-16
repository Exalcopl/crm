"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAction, useConvex, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import {
  Upload,
  Sparkles,
  FileUp,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  X,
} from "lucide-react";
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
  const matchUnmatchedLinesWithAi = useAction(api.wmsCsvImport.matchUnmatchedLinesWithAi);
  const saveImportProfile = useMutation(api.wmsCsvImport.saveImportProfile);
  const importPzFromCsv = useMutation(api.wmsCsvImport.importPzFromCsv);

  const [isDragging, setIsDragging] = useState(false);
  const [rawCsv, setRawCsv] = useState<RawCsvState | null>(null);
  const [schema, setSchema] = useState<CsvMappingSchema | null>(null);
  const [schemaSource, setSchemaSource] = useState<"preset" | "profile" | "ai" | "heuristic">("preset");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMatchBusy, setAiMatchBusy] = useState(false);
  const [importBusy, setImportBusy] = useState(false);

  // Pola edytowalne w podglądzie
  const [supplier, setSupplier] = useState("");
  const [externalDocNumber, setExternalDocNumber] = useState("");
  const [materialId, setMaterialId] = useState<string>("__AUTO__");
  const [toLocationId, setToLocationId] = useState<string>("");
  const [saveProfile, setSaveProfile] = useState(true);
  const [aiMatchOverrides, setAiMatchOverrides] = useState<
    Record<number, NonNullable<typeof matchData>["matches"][number]>
  >({});
  const lastAutoAiKeyRef = useRef<string>("");
  const [manualMatchOverrides, setManualMatchOverrides] = useState<
    Record<
      number,
      | {
          orderId: Id<"orders">;
          materialOrderId: Id<"orderMaterialOrders">;
          itemLp: number;
        }
      | { clear: true }
    >
  >({});

  const activeSchema = schema;

  const parsed = useMemo(() => {
    if (!rawCsv || !activeSchema) return null;
    return applyMappingToCsv(rawCsv.headers, rawCsv.rows, activeSchema);
  }, [rawCsv, activeSchema]);

  const matchQueryLines = useMemo(
    () =>
      parsed
        ? parsed.lines.map((l) => ({
            rowIndex: l.rowIndex,
            productionJob: l.productionJob,
            recipientOrderNumber: l.recipientOrderNumber,
            supplierOrderNumber: l.supplierOrderNumber,
            positionNo: l.positionNo,
            widthMm: l.widthMm,
            heightMm: l.heightMm,
            quantityPieces: l.quantityPieces,
            ssccCode: l.ssccCode,
            description: l.description,
          }))
        : [],
    [parsed],
  );

  const matchData = useQuery(
    api.wmsCsvImport.matchCsvLinesToOrders,
    matchQueryLines.length > 0
      ? {
          lines: matchQueryLines,
          supplierHint: supplier.trim() || activeSchema?.suggestedSupplier || undefined,
        }
      : "skip",
  );

  const matchByRow = useMemo(() => {
    const map = new Map<
      number,
      NonNullable<typeof matchData>["matches"][number]
    >();
    for (const m of matchData?.matches ?? []) {
      map.set(m.rowIndex, m);
    }
    return map;
  }, [matchData]);

  const getAutoMatch = useCallback(
    (rowIndex: number) => {
      const ruleMatch = matchByRow.get(rowIndex);
      if (
        ruleMatch &&
        ruleMatch.matchedMaterialOrderId &&
        ruleMatch.matchedItemLp !== undefined
      ) {
        return ruleMatch;
      }
      return aiMatchOverrides[rowIndex] ?? ruleMatch;
    },
    [matchByRow, aiMatchOverrides],
  );

  const handleRunAiMatch = useCallback(
    async (silent = false) => {
      if (matchQueryLines.length === 0 || !matchData) return;
      const unmatched = matchQueryLines.filter((l) => {
        const ov = manualMatchOverrides[l.rowIndex];
        if (ov && ("materialOrderId" in ov || "clear" in ov)) return false;
        const rule = matchByRow.get(l.rowIndex);
        if (!rule || rule.duplicateSscc) return false;
        return !rule.matchedMaterialOrderId || rule.matchedItemLp === undefined;
      });
      if (unmatched.length === 0) {
        if (!silent) toast.info("Wszystkie pozycje mają już przypisane powiązanie.");
        return;
      }

      setAiMatchBusy(true);
      try {
        const res = await matchUnmatchedLinesWithAi({
          supplierHint: supplier.trim() || activeSchema?.suggestedSupplier || undefined,
          lines: unmatched,
        });
        if (res.matches.length > 0) {
          setAiMatchOverrides((prev) => {
            const next = { ...prev };
            for (const m of res.matches) {
              next[m.rowIndex] = m;
            }
            return next;
          });
        }
        if (res.matchedCount > 0) {
          toast.success(`AI dopasowało ${res.matchedCount} z ${unmatched.length} nierozpoznanych pozycji`);
        } else if (!silent) {
          toast.info(res.warning || "AI nie znalazło jednoznacznych powiązań dla pozostałych pozycji.");
        }
      } catch (e) {
        if (!silent) toast.error(errMsg(e));
      } finally {
        setAiMatchBusy(false);
      }
    },
    [
      matchQueryLines,
      matchData,
      manualMatchOverrides,
      matchByRow,
      matchUnmatchedLinesWithAi,
      supplier,
      activeSchema,
    ],
  );

  useEffect(() => {
    if (!rawCsv || !matchData || aiMatchBusy) return;
    const unmatchedRows = matchData.matches
      .filter(
        (m) =>
          m.confidence === "UNMATCHED" &&
          !m.duplicateSscc &&
          !manualMatchOverrides[m.rowIndex] &&
          !aiMatchOverrides[m.rowIndex],
      )
      .map((m) => m.rowIndex);
    if (unmatchedRows.length === 0) return;

    const autoKey = `${rawCsv.fileName}:${schemaSource}:${unmatchedRows.join(",")}`;
    if (lastAutoAiKeyRef.current === autoKey) return;
    lastAutoAiKeyRef.current = autoKey;
    void handleRunAiMatch(true);
  }, [
    rawCsv,
    matchData,
    aiMatchBusy,
    schemaSource,
    manualMatchOverrides,
    aiMatchOverrides,
    handleRunAiMatch,
  ]);

  const effectiveSummary = useMemo(() => {
    if (!parsed) return null;
    let matched = 0;
    let unmatched = 0;
    let warnings = 0;
    let dupSscc = 0;
    const orderIds = new Set<string>();
    for (const line of parsed.lines) {
      const auto = getAutoMatch(line.rowIndex);
      const ov = manualMatchOverrides[line.rowIndex];
      if (auto?.duplicateSscc) dupSscc++;
      if (ov && "clear" in ov) {
        unmatched++;
      } else if (ov && "materialOrderId" in ov) {
        matched++;
        orderIds.add(ov.orderId);
      } else if (auto && auto.matchedMaterialOrderId && auto.matchedItemLp !== undefined && !auto.duplicateSscc) {
        matched++;
        if (auto.matchedOrderId) orderIds.add(auto.matchedOrderId);
        if (auto.warning) warnings++;
      } else {
        unmatched++;
        if (auto?.warning) warnings++;
      }
    }
    return { matched, unmatched, warnings, dupSscc, ordersCount: orderIds.size };
  }, [parsed, getAutoMatch, manualMatchOverrides]);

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
      setManualMatchOverrides({});
      setAiMatchOverrides({});
      lastAutoAiKeyRef.current = "";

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
    setAiMatchOverrides({});
    setManualMatchOverrides({});
    lastAutoAiKeyRef.current = "";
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

      const notesSummary = [
        `Import pliku: ${rawCsv.fileName}`,
        `Suma: ${fmtNum(parsed.totals.totalM2, 2)} m², ${fmtNum(parsed.totals.totalKg, 2)} kg`,
      ]
        .filter(Boolean)
        .join(" | ");

      const res = await importPzFromCsv({
        documentId,
        supplier: supplier.trim() || undefined,
        externalDocNumber: externalDocNumber.trim() || undefined,
        notes: notesSummary,
        defaultMaterialId:
          materialId !== "__AUTO__" ? (materialId as Id<"materials">) : undefined,
        defaultToLocationId: toLocationId
          ? (toLocationId as Id<"wms_locations">)
          : undefined,
        lines: parsed.lines.map((l) => {
          const auto = getAutoMatch(l.rowIndex);
          const ov = manualMatchOverrides[l.rowIndex];
          let matchedOrderId: Id<"orders"> | undefined;
          let matchedMaterialOrderId: Id<"orderMaterialOrders"> | undefined;
          let matchedItemLp: number | undefined;
          let matchConfidence:
            | "EXACT"
            | "DIMENSION_EXACT"
            | "DIMENSION_TOLERANCE"
            | "AI_HIGH"
            | "AI_SUGGESTION"
            | "MANUAL"
            | "UNMATCHED" = "UNMATCHED";
          let matchReason: string | undefined;

          if (ov && "clear" in ov) {
            matchConfidence = "UNMATCHED";
          } else if (ov && "materialOrderId" in ov) {
            matchedOrderId = ov.orderId;
            matchedMaterialOrderId = ov.materialOrderId;
            matchedItemLp = ov.itemLp;
            matchConfidence = "MANUAL";
          } else if (
            auto &&
            !auto.duplicateSscc &&
            auto.matchedMaterialOrderId &&
            auto.matchedItemLp !== undefined
          ) {
            matchedOrderId = auto.matchedOrderId;
            matchedMaterialOrderId = auto.matchedMaterialOrderId;
            matchedItemLp = auto.matchedItemLp;
            matchConfidence = auto.confidence;
            if (auto.confidence === "AI_HIGH" || auto.confidence === "AI_SUGGESTION") {
              matchReason = auto.reason;
            }
          }

          return {
            quantityPieces: l.quantityPieces,
            widthMm: l.widthMm,
            heightMm: l.heightMm,
            thicknessMm: l.thicknessMm,
            weightKg: l.weightKg,
            ssccCode: l.ssccCode,
            externalCode: l.externalCode,
            customAttributes: {
              glazingType: l.description,
              areaM2: l.areaM2,
              recipientOrderNumber: l.recipientOrderNumber,
              supplierOrderNumber: l.supplierOrderNumber,
              positionNo: l.positionNo,
              productionJob: l.productionJob,
              producedAt: l.producedAt,
            },
            note: l.note,
            matchedOrderId,
            matchedMaterialOrderId,
            matchedItemLp,
            matchConfidence,
            matchReason,
          };
        }),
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
                  {/* Pasek podsumowania dopasowań ze zleceniami */}
                  {effectiveSummary && (
                    <div
                      style={{
                        marginBottom: 10,
                        padding: "9px 12px",
                        borderRadius: 8,
                        border: `1px solid ${C.border}`,
                        background: "rgba(56, 189, 248, 0.05)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        flexWrap: "wrap",
                        fontSize: 12,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        <strong style={{ color: C.text }}>Dopasowanie do zleceń:</strong>
                        <span style={{ color: "var(--tone-success)", fontWeight: 600 }}>
                          Dopasowano: {effectiveSummary.matched}/{parsed.lines.length}
                        </span>
                        <span style={{ color: C.muted }}>
                          Zlecenia: <strong style={{ color: C.text }}>{effectiveSummary.ordersCount}</strong>
                        </span>
                        {effectiveSummary.unmatched > 0 && (
                          <span style={{ color: C.amber }}>
                            Bez powiązania: {effectiveSummary.unmatched}
                          </span>
                        )}
                        {effectiveSummary.dupSscc > 0 && (
                          <span style={{ color: "var(--tone-danger)", fontWeight: 600 }}>
                            Duplikaty KOD SZYBY: {effectiveSummary.dupSscc} (zablokowane)
                          </span>
                        )}
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        {(effectiveSummary.unmatched > 0 || aiMatchBusy) && (
                          <button
                            type="button"
                            disabled={aiMatchBusy}
                            onClick={() => void handleRunAiMatch(false)}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              padding: "4px 10px",
                              borderRadius: 6,
                              border: "1px solid var(--tone-violet-border)",
                              background: "var(--tone-violet-bg)",
                              color: "var(--tone-violet)",
                              fontSize: 11,
                              fontWeight: 600,
                              cursor: aiMatchBusy ? "wait" : "pointer",
                              opacity: aiMatchBusy ? 0.75 : 1,
                            }}
                          >
                            {aiMatchBusy ? (
                              <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
                            ) : (
                              <Sparkles size={12} />
                            )}
                            {aiMatchBusy
                              ? "AI dopasowuje pozycje…"
                              : "Dopasuj nierozpoznane przez AI"}
                          </button>
                        )}
                        <span style={{ fontSize: 11, color: C.muted }}>
                          Status „Odebrano” zaktualizuje się automatycznie po zatwierdzeniu PZ.
                        </span>
                      </div>
                    </div>
                  )}

                  <div
                    style={{
                      border: `1px solid ${C.border}`,
                      borderRadius: 8,
                      overflow: "auto",
                      maxHeight: 340,
                    }}
                  >
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                      <thead>
                        <tr style={{ background: C.head, textAlign: "left", color: C.muted }}>
                          <th style={{ padding: "8px 10px" }}>#</th>
                          <th style={{ padding: "8px 10px" }}>Zlecenie (CSV)</th>
                          <th style={{ padding: "8px 10px" }}>Wymiary (mm)</th>
                          <th style={{ padding: "8px 10px" }}>Szt</th>
                          <th style={{ padding: "8px 10px" }}>Kod szyby (SSCC)</th>
                          <th style={{ padding: "8px 10px", minWidth: 260 }}>
                            Powiązanie ze zleceniem
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {parsed.lines.map((line) => {
                          const auto = getAutoMatch(line.rowIndex);
                          const ov = manualMatchOverrides[line.rowIndex];
                          const selectedValue =
                            ov && "clear" in ov
                              ? ""
                              : ov && "materialOrderId" in ov
                                ? `${ov.orderId}|${ov.materialOrderId}|${ov.itemLp}`
                                : auto &&
                                    !auto.duplicateSscc &&
                                    auto.matchedOrderId &&
                                    auto.matchedMaterialOrderId &&
                                    auto.matchedItemLp !== undefined
                                  ? `${auto.matchedOrderId}|${auto.matchedMaterialOrderId}|${auto.matchedItemLp}`
                                  : "";

                          const effectiveConfidence =
                            ov && "clear" in ov
                              ? "UNMATCHED"
                              : ov && "materialOrderId" in ov
                                ? "MANUAL"
                                : auto?.duplicateSscc
                                  ? "UNMATCHED"
                                  : auto?.confidence ?? "UNMATCHED";

                          const confBadge = (() => {
                            if (auto?.duplicateSscc && !(ov && "materialOrderId" in ov)) {
                              return { label: "Duplikat SSCC", color: "#f87171", bg: "rgba(248,113,113,0.14)" };
                            }
                            switch (effectiveConfidence) {
                              case "EXACT":
                                return { label: "100%", color: "#34d399", bg: "rgba(52,211,153,0.14)" };
                              case "DIMENSION_EXACT":
                                return { label: "Wymiar", color: "#38bdf8", bg: "rgba(56,189,248,0.14)" };
                              case "DIMENSION_TOLERANCE":
                                return { label: "±1 mm", color: "#f59e0b", bg: "rgba(245,158,11,0.14)" };
                              case "AI_HIGH":
                                return { label: "AI (pewne)", color: "var(--tone-violet)", bg: "rgba(139,92,246,0.2)" };
                              case "AI_SUGGESTION":
                                return { label: "AI (sprawdź)", color: "#fbbf24", bg: "rgba(245,158,11,0.16)" };
                              case "MANUAL":
                                return { label: "Ręczne", color: "#a78bfa", bg: "rgba(167,139,250,0.14)" };
                              default:
                                return { label: "Brak", color: "var(--text-muted)", bg: "rgba(139,148,158,0.12)" };
                            }
                          })();

                          return (
                            <tr
                              key={line.rowIndex}
                              style={{ borderTop: `1px solid ${C.border}`, color: C.text }}
                            >
                              <td style={{ padding: "7px 10px", color: C.muted }}>{line.rowIndex}</td>
                              <td style={{ padding: "7px 10px", whiteSpace: "nowrap" }}>
                                {line.productionJob ?? line.recipientOrderNumber ?? "—"}
                                {line.positionNo ? (
                                  <span style={{ color: C.muted, marginLeft: 5, fontSize: 11 }}>
                                    poz. {line.positionNo}
                                  </span>
                                ) : null}
                              </td>
                              <td style={{ padding: "7px 10px", whiteSpace: "nowrap" }}>
                                {line.widthMm ?? "?"} × {line.heightMm ?? "?"}
                                {line.thicknessMm ? ` × ${line.thicknessMm}` : ""}
                              </td>
                              <td style={{ padding: "7px 10px" }}>{line.quantityPieces}</td>
                              <td style={{ padding: "7px 10px", fontFamily: "monospace", fontSize: 11 }}>
                                {line.ssccCode ?? "—"}
                              </td>
                              <td style={{ padding: "6px 10px" }}>
                                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                    <span
                                      style={{
                                        padding: "1px 6px",
                                        borderRadius: 4,
                                        fontSize: 10,
                                        fontWeight: 700,
                                        color: confBadge.color,
                                        background: confBadge.bg,
                                        whiteSpace: "nowrap",
                                      }}
                                    >
                                      {confBadge.label}
                                    </span>
                                    <select
                                      value={selectedValue}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        if (!val) {
                                          setManualMatchOverrides((prev) => ({
                                            ...prev,
                                            [line.rowIndex]: { clear: true },
                                          }));
                                        } else {
                                          const [oid, moid, lpStr] = val.split("|");
                                          setManualMatchOverrides((prev) => ({
                                            ...prev,
                                            [line.rowIndex]: {
                                              orderId: oid as Id<"orders">,
                                              materialOrderId: moid as Id<"orderMaterialOrders">,
                                              itemLp: Number(lpStr),
                                            },
                                          }));
                                        }
                                      }}
                                      style={{
                                        flex: 1,
                                        minWidth: 190,
                                        background: "var(--bg-base)",
                                        border: `1px solid ${C.border}`,
                                        borderRadius: 5,
                                        padding: "3px 6px",
                                        color: C.text,
                                        fontSize: 11,
                                      }}
                                    >
                                      <option value="">Bez powiązania ze zleceniem</option>
                                      {(matchData?.orderOptions ?? []).map((ord) => (
                                        <optgroup
                                          key={ord.orderId}
                                          label={`${ord.orderNumber} — ${ord.clientName}`}
                                        >
                                          {ord.materialOrders.flatMap((mo) =>
                                            mo.items.map((it) => (
                                              <option
                                                key={`${mo.id}|${it.lp}`}
                                                value={`${ord.orderId}|${mo.id}|${it.lp}`}
                                              >
                                                {mo.materialName} · {it.label}
                                              </option>
                                            )),
                                          )}
                                        </optgroup>
                                      ))}
                                    </select>
                                  </div>
                                  {auto?.warning && (
                                    <div style={{ fontSize: 10.5, color: "#f59e0b" }}>
                                      ⚠ {auto.warning}
                                    </div>
                                  )}
                                  {!(ov && ("materialOrderId" in ov || "clear" in ov)) &&
                                    auto?.reason &&
                                    (effectiveConfidence === "AI_HIGH" ||
                                      effectiveConfidence === "AI_SUGGESTION" ||
                                      effectiveConfidence === "UNMATCHED") && (
                                      <div
                                        style={{
                                          fontSize: 10.5,
                                          color:
                                            effectiveConfidence === "UNMATCHED"
                                              ? C.muted
                                              : "var(--tone-violet)",
                                        }}
                                      >
                                        {effectiveConfidence !== "UNMATCHED" ? "AI: " : ""}
                                        {auto.reason}
                                      </div>
                                    )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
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
