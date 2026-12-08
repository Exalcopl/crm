/**
 * Wspólny parser i silnik mapowania plików CSV na dokumenty PZ w WMS.
 * Obsługuje dekodowanie UTF-8 / Windows-1250, auto-detekcję separatora,
 * presety dostawców (np. Pilkington) oraz schematy wygenerowane przez AI.
 */

export type CsvColumnsMap = {
  rackNumber: string | null;
  recipientOrderNumber: string | null;
  supplierOrderNumber: string | null;
  positionNo: string | null;
  width: string | null;
  height: string | null;
  thickness: string | null;
  areaM2: string | null;
  weightKg: string | null;
  quantityPieces: string | null;
  description: string | null;
  ssccCode: string | null;
  externalCode: string | null;
  producedAt: string | null;
  rackTotalM2: string | null;
  rackTotalPieces: string | null;
};

export type CsvMappingSchema = {
  profileName: string;
  suggestedSupplier: string | null;
  dimensionUnit: "mm" | "cm" | "m";
  decimalSeparator: "," | ".";
  columns: CsvColumnsMap;
  extractThicknessFromDescription: boolean;
  warnings?: string[];
};

export type ParsedPzLine = {
  rowIndex: number;
  rackNumber?: string;
  recipientOrderNumber?: string;
  supplierOrderNumber?: string;
  positionNo?: string;
  widthMm?: number;
  heightMm?: number;
  thicknessMm?: number;
  areaM2?: number;
  weightKg?: number;
  quantityPieces: number;
  description?: string;
  ssccCode?: string;
  externalCode?: string;
  productionJob?: string;
  producedAt?: string;
  note?: string;
};

export type RackSummary = {
  rackNumber: string;
  piecesCount: number;
  declaredPieces?: number;
  sumM2: number;
  declaredM2?: number;
  sumKg: number;
  mismatchWarning?: string;
};

export type ParsedPzResult = {
  lines: ParsedPzLine[];
  racks: RackSummary[];
  supplierOrders: string[];
  recipientOrders: string[];
  totals: {
    totalLines: number;
    totalPieces: number;
    totalM2: number;
    totalKg: number;
    rackCount: number;
  };
  warnings: string[];
};

export function decodeCsvBuffer(buffer: ArrayBuffer): {
  text: string;
  encoding: "utf-8" | "windows-1250";
} {
  try {
    const utf8 = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return { text: utf8.replace(/^\uFEFF/, ""), encoding: "utf-8" };
  } catch {
    const win1250 = new TextDecoder("windows-1250").decode(buffer);
    return { text: win1250.replace(/^\uFEFF/, ""), encoding: "windows-1250" };
  }
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function detectDelimiter(text: string): ";" | "," | "\t" {
  const sampleLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 5);

  const candidates: Array<";" | "," | "\t"> = [";", ",", "\t"];
  let best: ";" | "," | "\t" = ";";
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = sampleLines.map((l) => splitCsvLine(l, delim).length);
    if (counts.length === 0 || counts[0] <= 1) continue;
    const consistent = counts.every((c) => c === counts[0]);
    const score = counts[0] * (consistent ? 10 : 1);
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

export function computeHeaderSignature(headers: string[]): string {
  return headers
    .map((h) => h.trim().toLowerCase().replace(/\s+/g, " "))
    .join("|");
}

export function parseCsvRaw(
  text: string,
  forcedDelimiter?: ";" | "," | "\t",
): {
  headers: string[];
  rows: string[][];
  delimiter: ";" | "," | "\t";
  headerSignature: string;
} {
  const delimiter = forcedDelimiter ?? detectDelimiter(text);
  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (rawLines.length === 0) {
    return { headers: [], rows: [], delimiter, headerSignature: "" };
  }

  let headers = splitCsvLine(rawLines[0], delimiter);
  const hasTrailingEmptyHeader =
    headers.length > 1 && headers[headers.length - 1] === "";
  if (hasTrailingEmptyHeader) {
    headers = headers.slice(0, -1);
  }

  const rows: string[][] = [];
  for (let i = 1; i < rawLines.length; i++) {
    let cols = splitCsvLine(rawLines[i], delimiter);
    if (hasTrailingEmptyHeader && cols.length > headers.length && cols[cols.length - 1] === "") {
      cols = cols.slice(0, -1);
    }
    while (cols.length < headers.length) cols.push("");
    rows.push(cols.slice(0, headers.length));
  }

  return {
    headers,
    rows,
    delimiter,
    headerSignature: computeHeaderSignature(headers),
  };
}

export const PILKINGTON_GLASS_PRESET: CsvMappingSchema = {
  profileName: "Pilkington / Specyfikacja stojakowa (CSV)",
  suggestedSupplier: "Pilkington",
  dimensionUnit: "mm",
  decimalSeparator: ",",
  columns: {
    rackNumber: "Nr stojaka",
    recipientOrderNumber: "Nr zam. wg odb.",
    supplierOrderNumber: "Nr zam. wg dost.",
    positionNo: "Pozycja",
    width: "Szer",
    height: "Wys",
    thickness: null,
    areaM2: "M2",
    weightKg: "Kg",
    quantityPieces: "Szt",
    description: "Opis",
    ssccCode: "KOD SZYBY",
    externalCode: "Kod",
    producedAt: "S",
    rackTotalM2: "M2/stojak",
    rackTotalPieces: "Szt/stojak",
  },
  extractThicknessFromDescription: true,
};

function normHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

export function matchPresetSchema(headers: string[]): CsvMappingSchema | null {
  const normalized = new Set(headers.map(normHeader));
  const requiredPilkington = ["nr stojaka", "szer", "wys", "kod szyby"];
  if (requiredPilkington.every((r) => normalized.has(r))) {
    return PILKINGTON_GLASS_PRESET;
  }
  return null;
}

export function heuristicSchemaFromHeaders(headers: string[]): CsvMappingSchema {
  const findCol = (patterns: RegExp[]): string | null => {
    for (const h of headers) {
      const nh = normHeader(h);
      if (patterns.some((p) => p.test(nh))) return h;
    }
    return null;
  };

  return {
    profileName: "Dopasowanie automatyczne (heurystyka)",
    suggestedSupplier: null,
    dimensionUnit: "mm",
    decimalSeparator: ",",
    columns: {
      rackNumber: findCol([/stojak/, /rack/, /palet/]),
      recipientOrderNumber: findCol([/wg odb/, /zlecenie/, /order/]),
      supplierOrderNumber: findCol([/wg dost/, /wz/, /dostaw/]),
      positionNo: findCol([/^poz/, /pozycja/, /pos/]),
      width: findCol([/^szer/, /width/]),
      height: findCol([/^wys/, /height/]),
      thickness: findCol([/grub/, /thick/]),
      areaM2: findCol([/^m2$/, /powierzchni/, /area/]),
      weightKg: findCol([/^kg$/, /masa/, /waga/, /weight/]),
      quantityPieces: findCol([/^szt$/, /ilosc/, /qty/, /quantity/]),
      description: findCol([/^opis$/, /budowa/, /pakiet/, /desc/]),
      ssccCode: findCol([/kod szyby/, /sscc/, /barcode/, /ean/]),
      externalCode: findCol([/^kod$/, /sku/, /indeks/]),
      producedAt: findCol([/^s$/, /data/, /date/]),
      rackTotalM2: findCol([/m2\/stojak/]),
      rackTotalPieces: findCol([/szt\/stojak/]),
    },
    extractThicknessFromDescription: true,
    warnings: ["Użyto heurystycznego dopasowania kolumn na podstawie nazw nagłówków."],
  };
}

/**
 * Wylicza szacowaną grubość pakietu szybowego w mm z opisu budowy, np.:
 * - PLTHXN6/RCCZ16GASAR/PLC6/RCCZ16GASAR/PLTHXN6 -> 6+16+6+16+6 = 50 mm
 * - L331PLTHXN/RCCZ18GASAR/PLC4/RCCZ16GASAR/PLTHXN4 -> 6+18+4+16+4 = 48 mm
 */
export function computeGlassThicknessMm(description?: string): number | undefined {
  if (!description) return undefined;
  const parts = description
    .split("/")
    .map((p) => p.trim().toUpperCase())
    .filter(Boolean);
  if (parts.length === 0) return undefined;

  let total = 0;
  let matchedSegments = 0;

  for (const part of parts) {
    // Szyby laminowane np. L331, 33.1, 44.1, 44.2, 55.2, 66.2
    const lamMatch = part.match(/(?:^|L)(\d)\1([124])/);
    if (lamMatch) {
      const singlePane = Number(lamMatch[1]);
      total += singlePane * 2;
      matchedSegments++;
      continue;
    }

    // Ramki dystansowe np. RCCZ16GASAR, 18GASAR, ALU14
    const spacerMatch = part.match(/(\d{1,2})(?:GAS|AR|ALU|SW|CH|TP|CR)/);
    if (spacerMatch) {
      total += Number(spacerMatch[1]);
      matchedSegments++;
      continue;
    }

    // Standardowa tafla np. PLTHXN6, PLC4, ESG8, VSG10
    const paneMatch = part.match(/(\d{1,2})(?:$|[^0-9])/);
    if (paneMatch) {
      total += Number(paneMatch[1]);
      matchedSegments++;
    }
  }

  return matchedSegments > 0 && total > 0 ? total : undefined;
}

function parseLocaleNumber(
  raw: string | undefined,
  decimalSeparator: "," | ".",
): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/\s+/g, "").replace(decimalSeparator === "," ? /,/g : /\./g, ".");
  if (!cleaned) return undefined;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

function toMm(val: number | undefined, unit: "mm" | "cm" | "m"): number | undefined {
  if (val === undefined) return undefined;
  if (unit === "cm") return Math.round(val * 10);
  if (unit === "m") return Math.round(val * 1000);
  return Math.round(val);
}

export function applyMappingToCsv(
  headers: string[],
  rows: string[][],
  schema: CsvMappingSchema,
): ParsedPzResult {
  const colIndex = new Map<string, number>();
  headers.forEach((h, i) => colIndex.set(h, i));

  // Fallback case-insensitive lookup if AI returned slightly different casing/whitespace
  const colIndexNorm = new Map<string, number>();
  headers.forEach((h, i) => colIndexNorm.set(normHeader(h), i));

  const getCell = (row: string[], colName: string | null): string | undefined => {
    if (!colName) return undefined;
    const idx = colIndex.get(colName) ?? colIndexNorm.get(normHeader(colName));
    if (idx === undefined) return undefined;
    const val = row[idx]?.trim();
    return val ? val : undefined;
  };

  // Szukaj dodatkowej kolumny "Zlecenie" jeśli istnieje (np. obok "Nr zam. wg odb.")
  const jobCol = headers.find((h) => normHeader(h) === "zlecenie") ?? null;

  const lines: ParsedPzLine[] = [];
  const warnings: string[] = [...(schema.warnings ?? [])];
  const ssccSeen = new Set<string>();
  const duplicateSsccInFile = new Set<string>();
  let missingDescriptionCount = 0;

  const rackMap = new Map<
    string,
    {
      piecesCount: number;
      declaredPieces?: number;
      sumM2: number;
      declaredM2?: number;
      sumKg: number;
    }
  >();
  const supplierOrdersSet = new Set<string>();
  const recipientOrdersSet = new Set<string>();

  rows.forEach((row, idx) => {
    const rackNumber = getCell(row, schema.columns.rackNumber);
    const recipientOrderNumber = getCell(row, schema.columns.recipientOrderNumber);
    const supplierOrderNumber = getCell(row, schema.columns.supplierOrderNumber);
    const positionNo = getCell(row, schema.columns.positionNo);
    const widthMm = toMm(
      parseLocaleNumber(getCell(row, schema.columns.width), schema.decimalSeparator),
      schema.dimensionUnit,
    );
    const heightMm = toMm(
      parseLocaleNumber(getCell(row, schema.columns.height), schema.decimalSeparator),
      schema.dimensionUnit,
    );
    const areaM2 = parseLocaleNumber(getCell(row, schema.columns.areaM2), schema.decimalSeparator);
    const weightKg = parseLocaleNumber(getCell(row, schema.columns.weightKg), schema.decimalSeparator);
    const rawQty = parseLocaleNumber(
      getCell(row, schema.columns.quantityPieces),
      schema.decimalSeparator,
    );
    const quantityPieces = rawQty && rawQty > 0 ? Math.round(rawQty) : 1;
    const description = getCell(row, schema.columns.description);
    const explicitThickness = toMm(
      parseLocaleNumber(getCell(row, schema.columns.thickness), schema.decimalSeparator),
      schema.dimensionUnit,
    );
    const thicknessMm =
      explicitThickness ??
      (schema.extractThicknessFromDescription ? computeGlassThicknessMm(description) : undefined);

    const ssccCode = getCell(row, schema.columns.ssccCode);
    const externalCode = getCell(row, schema.columns.externalCode);
    const producedAt = getCell(row, schema.columns.producedAt);
    const productionJob = getCell(row, jobCol);

    const rackTotalM2 = parseLocaleNumber(
      getCell(row, schema.columns.rackTotalM2),
      schema.decimalSeparator,
    );
    const rackTotalPieces = parseLocaleNumber(
      getCell(row, schema.columns.rackTotalPieces),
      schema.decimalSeparator,
    );

    if (!description) missingDescriptionCount++;
    if (ssccCode) {
      if (ssccSeen.has(ssccCode)) duplicateSsccInFile.add(ssccCode);
      ssccSeen.add(ssccCode);
    }

    if (supplierOrderNumber) supplierOrdersSet.add(supplierOrderNumber);
    if (recipientOrderNumber) recipientOrdersSet.add(recipientOrderNumber);

    const rackKey = rackNumber ?? "BEZ STOJAKA";
    const rackEntry = rackMap.get(rackKey) ?? {
      piecesCount: 0,
      sumM2: 0,
      sumKg: 0,
    };
    rackEntry.piecesCount += quantityPieces;
    rackEntry.sumM2 += areaM2 ?? 0;
    rackEntry.sumKg += weightKg ?? 0;
    if (rackTotalPieces !== undefined) rackEntry.declaredPieces = Math.round(rackTotalPieces);
    if (rackTotalM2 !== undefined) rackEntry.declaredM2 = rackTotalM2;
    rackMap.set(rackKey, rackEntry);

    const noteParts = [
      rackNumber ? `Stojak: ${rackNumber}` : null,
      recipientOrderNumber ? `Zam: ${recipientOrderNumber}` : null,
      positionNo ? `Poz: ${positionNo}` : null,
    ].filter(Boolean);

    lines.push({
      rowIndex: idx + 1,
      rackNumber,
      recipientOrderNumber,
      supplierOrderNumber,
      positionNo,
      widthMm,
      heightMm,
      thicknessMm,
      areaM2,
      weightKg,
      quantityPieces,
      description,
      ssccCode,
      externalCode,
      productionJob,
      producedAt,
      note: noteParts.length > 0 ? noteParts.join(" | ") : undefined,
    });
  });

  if (missingDescriptionCount > 0) {
    warnings.push(
      `${missingDescriptionCount} poz. nie ma uzupełnionej kolumny „Opis” (budowa pakietu).`,
    );
  }
  if (duplicateSsccInFile.size > 0) {
    warnings.push(
      `Wykryto zduplikowane kody szyb w pliku CSV: ${Array.from(duplicateSsccInFile).join(", ")}.`,
    );
  }

  const racks: RackSummary[] = Array.from(rackMap.entries()).map(([rackNumber, r]) => {
    let mismatchWarning: string | undefined;
    if (r.declaredPieces !== undefined && r.declaredPieces !== r.piecesCount) {
      mismatchWarning = `Stojak ${rackNumber}: w pliku jest ${r.piecesCount} szt., a kolumna Szt/stojak deklaruje ${r.declaredPieces} szt.`;
      warnings.push(mismatchWarning);
    }
    return {
      rackNumber,
      piecesCount: r.piecesCount,
      declaredPieces: r.declaredPieces,
      sumM2: Number(r.sumM2.toFixed(2)),
      declaredM2: r.declaredM2,
      sumKg: Number(r.sumKg.toFixed(2)),
      mismatchWarning,
    };
  });

  const totalPieces = lines.reduce((acc, l) => acc + l.quantityPieces, 0);
  const totalM2 = Number(lines.reduce((acc, l) => acc + (l.areaM2 ?? 0), 0).toFixed(2));
  const totalKg = Number(lines.reduce((acc, l) => acc + (l.weightKg ?? 0), 0).toFixed(2));

  return {
    lines,
    racks,
    supplierOrders: Array.from(supplierOrdersSet),
    recipientOrders: Array.from(recipientOrdersSet),
    totals: {
      totalLines: lines.length,
      totalPieces,
      totalM2,
      totalKg,
      rackCount: racks.filter((r) => r.rackNumber !== "BEZ STOJAKA").length,
    },
    warnings,
  };
}
