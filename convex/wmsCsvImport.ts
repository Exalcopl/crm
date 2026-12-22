import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { createDocument } from "./_lib/wmsCore";
import {
  buildAiMatchCandidatesContext,
  matchCsvLinesCore,
  validateAndBuildAiMatchResult,
  type CsvLineMatchResult,
  type MatchConfidence,
  type RawAiLineMatchDecision,
} from "./_lib/pzOrderMatcher";

async function requireUser(ctx: { auth: QueryCtx["auth"] }) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new Error("Wymagane zalogowanie.");
  return userId;
}

const matchConfidenceValidator = v.union(
  v.literal("EXACT"),
  v.literal("DIMENSION_EXACT"),
  v.literal("DIMENSION_TOLERANCE"),
  v.literal("AI_HIGH"),
  v.literal("AI_SUGGESTION"),
  v.literal("MANUAL"),
  v.literal("UNMATCHED"),
);

const csvLineInput = v.object({
  quantityPieces: v.number(),
  widthMm: v.optional(v.number()),
  heightMm: v.optional(v.number()),
  thicknessMm: v.optional(v.number()),
  weightKg: v.optional(v.number()),
  ssccCode: v.optional(v.string()),
  heatNumber: v.optional(v.string()),
  externalCode: v.optional(v.string()),
  customAttributes: v.optional(v.any()),
  note: v.optional(v.string()),
  matchedOrderId: v.optional(v.id("orders")),
  matchedMaterialOrderId: v.optional(v.id("orderMaterialOrders")),
  matchedItemLp: v.optional(v.number()),
  matchConfidence: v.optional(matchConfidenceValidator),
  matchReason: v.optional(v.string()),
});

export const getProfileBySignature = query({
  args: { headerSignature: v.string() },
  handler: async (ctx, { headerSignature }) => {
    if (!headerSignature) return null;
    return ctx.db
      .query("wms_csv_import_profiles")
      .withIndex("by_signature", (q) => q.eq("headerSignature", headerSignature))
      .first();
  },
});

export const saveImportProfile = mutation({
  args: {
    name: v.string(),
    headerSignature: v.string(),
    supplierName: v.optional(v.string()),
    delimiter: v.string(),
    decimalSeparator: v.union(v.literal(","), v.literal(".")),
    mapping: v.any(),
  },
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);
    const now = Date.now();
    const existing = await ctx.db
      .query("wms_csv_import_profiles")
      .withIndex("by_signature", (q) => q.eq("headerSignature", args.headerSignature))
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        name: args.name,
        supplierName: args.supplierName,
        delimiter: args.delimiter,
        decimalSeparator: args.decimalSeparator,
        mapping: args.mapping,
        updatedAt: now,
      });
      return existing._id;
    }

    return ctx.db.insert("wms_csv_import_profiles", {
      ...args,
      createdBy: userId,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const checkDuplicateSscc = query({
  args: { ssccCodes: v.array(v.string()) },
  handler: async (ctx, { ssccCodes }) => {
    const unique = Array.from(new Set(ssccCodes.map((s) => s.trim()).filter(Boolean))).slice(0, 500);
    const duplicates: string[] = [];
    for (const code of unique) {
      const existing = await ctx.db
        .query("wms_lots")
        .withIndex("by_sscc", (q) => q.eq("ssccCode", code))
        .first();
      if (existing) duplicates.push(code);
    }
    return duplicates;
  },
});

export const resolveDefaultGlassMaterial = query({
  args: {},
  handler: async (ctx) => {
    const bySku = await ctx.db
      .query("materials")
      .withIndex("by_sku", (q) => q.eq("sku", "GLASS-SPEC"))
      .first();
    if (bySku) return bySku;

    const glassCat = await ctx.db
      .query("wms_categories")
      .withIndex("by_code", (q) => q.eq("code", "GLASS"))
      .first();
    if (glassCat) {
      const all = await ctx.db.query("materials").collect();
      const match = all.find(
        (m) => m.isActive !== false && m.wmsCategoryId === glassCat._id,
      );
      if (match) return match;
    }
    return null;
  },
});

export async function ensureDefaultGlassMaterial(ctx: MutationCtx): Promise<{
  materialId: Id<"materials">;
  objectId?: Id<"wms_objects">;
}> {
  const glassCat = await ctx.db
    .query("wms_categories")
    .withIndex("by_code", (q) => q.eq("code", "GLASS"))
    .first();

  let glassObjId: Id<"wms_objects"> | undefined;
  if (glassCat) {
    const obj = await ctx.db
      .query("wms_objects")
      .withIndex("by_category", (q) => q.eq("categoryId", glassCat._id))
      .first();
    glassObjId = obj?._id;
  }

  const existing = await ctx.db
    .query("materials")
    .withIndex("by_sku", (q) => q.eq("sku", "GLASS-SPEC"))
    .first();

  if (existing) {
    return {
      materialId: existing._id,
      objectId: existing.wmsObjectId ?? glassObjId,
    };
  }

  const now = Date.now();
  const materialId = await ctx.db.insert("materials", {
    name: "Szyba zespolona — wg specyfikacji",
    description: "Indeks zbiorczy dla szyb zespolonych importowanych z CSV na wymiar",
    unit: "m²",
    priceUnit: 0,
    category: "WYPELNIENIA",
    sku: "GLASS-SPEC",
    wmsCategoryId: glassCat?._id,
    wmsObjectId: glassObjId,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });

  return { materialId, objectId: glassObjId };
}

export async function importPzFromCsvCore(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: {
    documentId?: Id<"wms_documents">;
    supplier?: string;
    externalDocNumber?: string;
    expectedBundles?: number;
    notes?: string;
    defaultMaterialId?: Id<"materials">;
    defaultToLocationId?: Id<"wms_locations">;
    lines: Array<{
      quantityPieces: number;
      widthMm?: number;
      heightMm?: number;
      thicknessMm?: number;
      weightKg?: number;
      ssccCode?: string;
      heatNumber?: string;
      externalCode?: string;
      customAttributes?: unknown;
      note?: string;
      matchedOrderId?: Id<"orders">;
      matchedMaterialOrderId?: Id<"orderMaterialOrders">;
      matchedItemLp?: number;
      matchConfidence?: MatchConfidence;
      matchReason?: string;
    }>;
  },
): Promise<{
  documentId: Id<"wms_documents">;
  number: string;
  insertedCount: number;
}> {
  if (args.lines.length === 0) {
    throw new Error("Plik CSV nie zawiera żadnych pozycji do zaimportowania.");
  }

  let documentId = args.documentId;
  let docNumber = "";

  if (documentId) {
    const existingDoc = await ctx.db.get(documentId);
    if (!existingDoc) throw new Error("Docelowy dokument PZ nie istnieje.");
    if (existingDoc.type !== "PZ") throw new Error("Import CSV obsługuje wyłącznie dokumenty PZ.");
    if (existingDoc.status !== "DRAFT") {
      throw new Error("Nie można dograć pozycji — dokument PZ nie jest w statusie Szkic.");
    }
    docNumber = existingDoc.number;
  } else {
    const created = await createDocument(ctx, userId, {
      type: "PZ",
      supplier: args.supplier?.trim() || undefined,
      externalDocNumber: args.externalDocNumber?.trim() || undefined,
      expectedBundles: args.expectedBundles,
      notes: args.notes?.trim() || undefined,
    });
    documentId = created.id;
    docNumber = created.number;
  }

  let fallbackMaterialId: Id<"materials"> | undefined = args.defaultMaterialId;
  let fallbackObjectId: Id<"wms_objects"> | undefined;

  if (fallbackMaterialId) {
    const mat = await ctx.db.get(fallbackMaterialId);
    if (!mat) throw new Error("Wybrany indeks materiałowy nie istnieje.");
    fallbackObjectId = mat.wmsObjectId;
  } else {
    const ensured = await ensureDefaultGlassMaterial(ctx);
    fallbackMaterialId = ensured.materialId;
    fallbackObjectId = ensured.objectId;
  }

  // Opcjonalne dopasowanie po SKU z kolumny externalCode (jeśli podano)
  const externalCodes = Array.from(
    new Set(args.lines.map((l) => l.externalCode?.trim()).filter(Boolean) as string[]),
  );
  const skuMap = new Map<string, { materialId: Id<"materials">; objectId?: Id<"wms_objects"> }>();
  for (const sku of externalCodes) {
    const mat = await ctx.db
      .query("materials")
      .withIndex("by_sku", (q) => q.eq("sku", sku))
      .first();
    if (mat) {
      skuMap.set(sku, { materialId: mat._id, objectId: mat.wmsObjectId });
    }
  }

  let insertedCount = 0;
  for (const line of args.lines) {
    const matched = line.externalCode ? skuMap.get(line.externalCode.trim()) : undefined;
    const materialId = matched?.materialId ?? fallbackMaterialId;
    const objectId = matched?.objectId ?? fallbackObjectId;

    await ctx.db.insert("wms_document_lines", {
      documentId,
      materialId,
      objectId,
      quantityPieces: line.quantityPieces > 0 ? Math.round(line.quantityPieces) : 1,
      widthMm: line.widthMm,
      heightMm: line.heightMm,
      thicknessMm: line.thicknessMm,
      weightKg: line.weightKg,
      ssccCode: line.ssccCode,
      heatNumber: line.heatNumber,
      customAttributes: line.customAttributes,
      toLocationId: args.defaultToLocationId,
      note: line.note,
      matchedOrderId: line.matchedOrderId,
      matchedMaterialOrderId: line.matchedMaterialOrderId,
      matchedItemLp: line.matchedItemLp,
      matchConfidence: line.matchConfidence,
      matchReason: line.matchReason,
    });
    insertedCount++;
  }

  return { documentId, number: docNumber, insertedCount };
}

export const importPzFromCsv = mutation({
  args: {
    documentId: v.optional(v.id("wms_documents")),
    supplier: v.optional(v.string()),
    externalDocNumber: v.optional(v.string()),
    expectedBundles: v.optional(v.number()),
    notes: v.optional(v.string()),
    defaultMaterialId: v.optional(v.id("materials")),
    defaultToLocationId: v.optional(v.id("wms_locations")),
    lines: v.array(csvLineInput),
  },
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);
    return importPzFromCsvCore(ctx, userId, args);
  },
});

export const analyzeCsvWithAi = action({
  args: {
    fileName: v.string(),
    headers: v.array(v.string()),
    sampleRows: v.array(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Wymagane zalogowanie.");

    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    if (!anthropicKey) {
      return {
        success: true,
        isMock: true,
        schema: null,
        message: "Brak klucza ANTHROPIC_API_KEY — użyto lokalnego dopasowania kolumn.",
      };
    }

    const systemPrompt = `Jesteś ekspertem ds. logistyki magazynowej WMS w branży stolarki otworowej i szkła budowlanego.
Otrzymujesz nagłówki oraz pierwsze wiersze nieznanego pliku CSV ze specyfikacją dostawy (PZ).
Twoim zadaniem jest ZMAPOWANIE dokładnych nazw kolumn z pliku CSV na schemat dokumentu PZ w WMS.

Zwróć WYŁĄCZNIE poprawny JSON (bez znaczników markdown) o strukturze:
{
  "profileName": "krótka nazwa formatu np. Saint-Gobain Szyby",
  "suggestedSupplier": "nazwa dostawcy jeśli wynika z danych/nazwy pliku lub null",
  "dimensionUnit": "mm" | "cm" | "m",
  "decimalSeparator": "," | ".",
  "columns": {
    "rackNumber": null,
    "recipientOrderNumber": "dokładna nazwa kolumny lub null",
    "supplierOrderNumber": "dokładna nazwa kolumny lub null",
    "positionNo": "dokładna nazwa kolumny lub null",
    "width": "dokładna nazwa kolumny lub null",
    "height": "dokładna nazwa kolumny lub null",
    "thickness": "dokładna nazwa kolumny lub null",
    "areaM2": "dokładna nazwa kolumny lub null",
    "weightKg": "dokładna nazwa kolumny lub null",
    "quantityPieces": "dokładna nazwa kolumny lub null",
    "description": "dokładna nazwa kolumny lub null",
    "ssccCode": "dokładna nazwa kolumny lub null",
    "externalCode": "dokładna nazwa kolumny lub null",
    "producedAt": "dokładna nazwa kolumny lub null",
    "rackTotalM2": null,
    "rackTotalPieces": null
  },
  "extractThicknessFromDescription": true,
  "warnings": ["lista ewentualnych uwag lub niejednoznaczności"]
}
WAŻNE: Kolumny stojaków (Nr stojaka, M2/stojak, Szt/stojak) należy ZAWSZE pomijać (zwracaj null dla rackNumber, rackTotalM2, rackTotalPieces).`;

    const userContent = JSON.stringify({
      fileName: args.fileName,
      headers: args.headers,
      sampleRows: args.sampleRows.slice(0, 5),
    });

    const modelsToTry = [
      "claude-sonnet-4-5-20250929",
      "claude-sonnet-4-6",
      "claude-haiku-4-5-20251001",
      "claude-3-5-sonnet-20241022",
    ];

    let lastErr = "";
    for (const model of modelsToTry) {
      try {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "x-api-key": anthropicKey,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model,
            max_tokens: 1500,
            system: systemPrompt,
            messages: [{ role: "user", content: userContent }],
          }),
        });

        if (!res.ok) {
          lastErr = await res.text();
          continue;
        }

        const data = (await res.json()) as {
          content?: Array<{ type: string; text?: string }>;
        };
        const rawText = data.content?.find((c) => c.type === "text")?.text ?? "";
        const cleaned = rawText
          .replace(/^```json\s*/i, "")
          .replace(/^```\s*/i, "")
          .replace(/```$/i, "")
          .trim();
        const parsed = JSON.parse(cleaned);
        return {
          success: true,
          isMock: false,
          schema: parsed,
          model,
        };
      } catch (err) {
        lastErr = (err as Error).message;
      }
    }

    return {
      success: false,
      isMock: true,
      schema: null,
      message: `Nie udało się przeanalizować pliku przez AI (${lastErr.slice(0, 120)}). Użyto dopasowania lokalnego.`,
    };
  },
});

async function buildOrderMatchOptions(ctx: QueryCtx) {
  const [orders, matOrders] = await Promise.all([
    ctx.db.query("orders").order("desc").take(200),
    ctx.db.query("orderMaterialOrders").collect(),
  ]);

  const byOrder = new Map<Id<"orders">, typeof matOrders>();
  for (const mo of matOrders) {
    const arr = byOrder.get(mo.orderId);
    if (arr) arr.push(mo);
    else byOrder.set(mo.orderId, [mo]);
  }

  return orders
    .map((o) => {
      const mos = byOrder.get(o._id) ?? [];
      if (mos.length === 0) return null;
      return {
        orderId: o._id,
        orderNumber: o.orderNumber,
        clientName: o.clientName,
        materialOrders: mos.map((mo) => ({
          id: mo._id,
          orderNumber: mo.orderNumber,
          materialName: mo.materialName,
          supplierName: mo.supplierName,
          pickedUp: mo.pickedUp,
          items: mo.items.map((it) => ({
            lp: it.lp,
            label:
              it.widthMm && it.heightMm
                ? `LP ${it.lp} · ${it.widthMm}×${it.heightMm} mm (${it.pickedUpQuantity ?? (it.pickedUp ? it.quantity : 0)}/${it.quantity} szt.)`
                : `LP ${it.lp} · ${it.description || "Pozycja"} (${it.pickedUpQuantity ?? (it.pickedUp ? it.quantity : 0)}/${it.quantity} szt.)`,
            quantity: it.quantity,
            pickedUpQuantity: it.pickedUpQuantity ?? (it.pickedUp ? it.quantity : 0),
            pickedUp: it.pickedUp,
          })),
        })),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

export const matchCsvLinesToOrders = query({
  args: {
    supplierHint: v.optional(v.string()),
    lines: v.array(
      v.object({
        rowIndex: v.number(),
        productionJob: v.optional(v.string()),
        recipientOrderNumber: v.optional(v.string()),
        supplierOrderNumber: v.optional(v.string()),
        positionNo: v.optional(v.string()),
        widthMm: v.optional(v.number()),
        heightMm: v.optional(v.number()),
        quantityPieces: v.number(),
        ssccCode: v.optional(v.string()),
        description: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, { lines, supplierHint }) => {
    const [result, orderOptions] = await Promise.all([
      matchCsvLinesCore(ctx, lines, supplierHint),
      buildOrderMatchOptions(ctx),
    ]);
    return {
      ...result,
      orderOptions,
    };
  },
});

export const listOrderMatchOptions = query({
  args: {},
  handler: async (ctx) => {
    return await buildOrderMatchOptions(ctx);
  },
});

export const updateDocumentLineMatch = mutation({
  args: {
    lineId: v.id("wms_document_lines"),
    matchedOrderId: v.optional(v.id("orders")),
    matchedMaterialOrderId: v.optional(v.id("orderMaterialOrders")),
    matchedItemLp: v.optional(v.number()),
    clear: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireUser(ctx);
    const line = await ctx.db.get(args.lineId);
    if (!line) throw new Error("Pozycja dokumentu PZ nie istnieje.");
    const doc = await ctx.db.get(line.documentId);
    if (!doc) throw new Error("Dokument nie istnieje.");
    if (doc.status !== "DRAFT") {
      throw new Error("Powiązania można zmieniać wyłącznie w szkicu dokumentu PZ.");
    }

    if (args.clear || !args.matchedMaterialOrderId || args.matchedItemLp === undefined) {
      await ctx.db.patch(args.lineId, {
        matchedOrderId: undefined,
        matchedMaterialOrderId: undefined,
        matchedItemLp: undefined,
        matchConfidence: "UNMATCHED",
        matchReason: undefined,
      });
      return { ok: true };
    }

    const matOrder = await ctx.db.get(args.matchedMaterialOrderId);
    if (!matOrder) throw new Error("Wybrane zamówienie materiałowe nie istnieje.");

    await ctx.db.patch(args.lineId, {
      matchedOrderId: args.matchedOrderId ?? matOrder.orderId,
      matchedMaterialOrderId: args.matchedMaterialOrderId,
      matchedItemLp: args.matchedItemLp,
      matchConfidence: "MANUAL",
      matchReason: undefined,
    });
    return { ok: true };
  },
});

export const PZ_MATCHING_SYSTEM_PROMPT = `Jesteś ekspertem logistyki magazynowej i zakupów w firmie Exalco (stolarka aluminiowa, szyby zespolone, profile, okucia i akcesoria).
Otrzymujesz:
1) "csvLines": nierozpoznane automatycznie pozycje z dokumentu dostawy PZ (CSV) — zawierają m.in. rowIndex, referencje z CSV (productionJob, recipientOrderNumber, supplierOrderNumber), numer pozycji (positionNo), wymiary (widthMm, heightMm), ilość (quantityPieces), opis (description) i kod dostawy.
2) "candidates": listę realnych zamówień materiałowych w zleceniach CRM (każde ma materialOrderId, orderNumber, customLabel, clientName, supplierName, materialName oraz pozycje items z lp, description, materialSku, glassPosition, widthMm, heightMm, remainingQty).

Twoim zadaniem jest dopasowanie każdej linii z "csvLines" do dokładnie jednego kandydata (materialOrderId + lp), jeśli dane z wysokim lub sensownym prawdopodobieństwem wskazują na tę pozycję.

Zasady dopasowania:
1. Zlecenie / klient / inwestycja: dostawcy często wpisują w CSV nazwę własną inwestycji (customLabel), nazwę klienta (clientName), skróty lub warianty numeru zlecenia (np. bez prefiksu, z dodatkowymi opisami po myślniku lub dwukropku).
2. Wymiary i pakiety szybowe: porównuj wymiary (szerokość × wysokość w mm, dopuszczalna zamiana stron lub różnica ±1–2 mm przy szybach) oraz budowę pakietu szybowego w opisach (np. "PLTHXN6/16/4" odpowiada "6/16Ar/4" itp.).
3. Okucia, profile i akcesoria bez wymiarów: dopasowuj po kodach SKU (materialSku / externalCode) oraz podobieństwie opisów (np. klamka, zamek, zawias, profil, kod RAL).
4. Priorytet nieodebranych pozycji: preferuj pozycje z remainingQty > 0 oraz zamówienia pasującego dostawcy (supplierName).
5. ZERO ZGADYWANIA: jeśli nie ma wyraźnego powiązania ani po zleceniu/kliencie/inwestycji, ani po wymiarach/opisie/SKU, ustaw matchedMaterialOrderId: null i matchedItemLp: null.
6. Nigdy nie wymyślaj ID ani lp — używaj wyłącznie dokładnych wartości materialOrderId i lp z listy "candidates".

Zwróć WYŁĄCZNIE poprawny JSON (tablica obiektów, bez markdown i bez dodatkowego tekstu):
[
  {
    "rowIndex": number,
    "matchedMaterialOrderId": string | null,
    "matchedItemLp": number | null,
    "confidence": "high" | "medium" | "low",
    "reason": "krótkie wyjaśnienie po polsku (maks. 110 znaków)"
  }
]`;

const csvLineMatchValidator = v.object({
  rowIndex: v.number(),
  productionJob: v.optional(v.string()),
  recipientOrderNumber: v.optional(v.string()),
  supplierOrderNumber: v.optional(v.string()),
  positionNo: v.optional(v.string()),
  widthMm: v.optional(v.number()),
  heightMm: v.optional(v.number()),
  quantityPieces: v.number(),
  ssccCode: v.optional(v.string()),
  description: v.optional(v.string()),
});

export function parseAiPzMatchingDecisions(raw: string): RawAiLineMatchDecision[] {
  const cleaned = raw
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  const arrStart = cleaned.indexOf("[");
  const arrEnd = cleaned.lastIndexOf("]");
  if (arrStart === -1 || arrEnd === -1 || arrEnd <= arrStart) return [];

  try {
    const parsed = JSON.parse(cleaned.slice(arrStart, arrEnd + 1)) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: RawAiLineMatchDecision[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const rowIndex = typeof obj.rowIndex === "number" ? obj.rowIndex : Number(obj.rowIndex);
      if (!Number.isFinite(rowIndex)) continue;
      const matchedMaterialOrderId =
        typeof obj.matchedMaterialOrderId === "string" && obj.matchedMaterialOrderId.trim()
          ? obj.matchedMaterialOrderId.trim()
          : null;
      const rawLp = obj.matchedItemLp;
      const matchedItemLp =
        typeof rawLp === "number" && Number.isFinite(rawLp)
          ? rawLp
          : typeof rawLp === "string" && /^\d+$/.test(rawLp.trim())
            ? Number(rawLp.trim())
            : null;
      const confidence =
        obj.confidence === "high" || obj.confidence === "medium" || obj.confidence === "low"
          ? obj.confidence
          : "medium";
      const reason = typeof obj.reason === "string" ? obj.reason.trim().slice(0, 120) : undefined;
      out.push({
        rowIndex,
        matchedMaterialOrderId,
        matchedItemLp,
        confidence,
        reason,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function runAiMatchingBatch(
  ctx: ActionCtx,
  params: {
    csvLines: Array<{
      rowIndex: number;
      productionJob?: string;
      recipientOrderNumber?: string;
      supplierOrderNumber?: string;
      positionNo?: string;
      widthMm?: number;
      heightMm?: number;
      quantityPieces: number;
      ssccCode?: string;
      description?: string;
    }>;
    candidates: Awaited<ReturnType<typeof buildAiMatchCandidatesContext>>["candidates"];
    supplierHint?: string;
  },
): Promise<{ decisions: RawAiLineMatchDecision[]; provider: string | null; error?: string }> {
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!anthropicKey && !geminiKey) {
    return {
      decisions: [],
      provider: null,
      error: "Brak kluczy API (ANTHROPIC_API_KEY / GEMINI_API_KEY) w konfiguracji Convex.",
    };
  }

  const preferred = await ctx.runQuery(api.systemSettings.getOcrProvider, {});
  const useGemini = (preferred === "gemini" && Boolean(geminiKey)) || (!anthropicKey && Boolean(geminiKey));

  const userPayload = JSON.stringify({
    supplierHint: params.supplierHint ?? null,
    csvLines: params.csvLines,
    candidates: params.candidates,
  });

  let lastErr = "";

  if (useGemini && geminiKey) {
    for (const gModel of ["gemini-2.0-flash", "gemini-1.5-flash"]) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${gModel}:generateContent?key=${geminiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: PZ_MATCHING_SYSTEM_PROMPT }] },
              contents: [{ parts: [{ text: userPayload }] }],
              generationConfig: {
                responseMimeType: "application/json",
                temperature: 0,
                maxOutputTokens: 2048,
              },
            }),
          },
        );
        if (!res.ok) {
          lastErr = await res.text();
          continue;
        }
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        const decisions = parseAiPzMatchingDecisions(rawText);
        if (decisions.length > 0 || rawText.trim().startsWith("[")) {
          return { decisions, provider: `gemini:${gModel}` };
        }
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
    }
  }

  if (anthropicKey) {
    for (const aModel of ["claude-haiku-4-5-20251001", "claude-sonnet-4-5-20250929"]) {
      try {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "x-api-key": anthropicKey,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: aModel,
            max_tokens: 2048,
            temperature: 0,
            system: PZ_MATCHING_SYSTEM_PROMPT,
            messages: [{ role: "user", content: userPayload }],
          }),
        });
        if (!res.ok) {
          lastErr = await res.text();
          continue;
        }
        const json = (await res.json()) as {
          content?: Array<{ type?: string; text?: string }>;
        };
        const rawText = json.content?.find((c) => c.type === "text")?.text ?? "";
        const decisions = parseAiPzMatchingDecisions(rawText);
        if (decisions.length > 0 || rawText.trim().startsWith("[")) {
          return { decisions, provider: `anthropic:${aModel}` };
        }
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
    }
  }

  return {
    decisions: [],
    provider: null,
    error: lastErr ? lastErr.slice(0, 140) : "Model AI nie zwrócił poprawnej listy dopasowań.",
  };
}

export const _getAiMatchContext = internalQuery({
  args: {
    supplierHint: v.optional(v.string()),
    lines: v.array(csvLineMatchValidator),
  },
  handler: async (ctx, args) => {
    return buildAiMatchCandidatesContext(ctx, {
      lines: args.lines,
      supplierHint: args.supplierHint,
      maxOrders: 40,
    });
  },
});

async function runAiMatchingForLines(
  ctx: ActionCtx,
  params: {
    lines: Array<{
      rowIndex: number;
      productionJob?: string;
      recipientOrderNumber?: string;
      supplierOrderNumber?: string;
      positionNo?: string;
      widthMm?: number;
      heightMm?: number;
      quantityPieces: number;
      ssccCode?: string;
      description?: string;
    }>;
    candidates: Awaited<ReturnType<typeof buildAiMatchCandidatesContext>>["candidates"];
    existingSsccSet: string[];
    supplierHint?: string;
  },
): Promise<{
  matches: CsvLineMatchResult[];
  provider: string | null;
  firstWarning?: string;
}> {
  const allDecisions: RawAiLineMatchDecision[] = [];
  let usedProvider: string | null = null;
  let firstWarning: string | undefined;

  const batchSize = 30;
  for (let i = 0; i < params.lines.length; i += batchSize) {
    const slice = params.lines.slice(i, i + batchSize);
    const res = await runAiMatchingBatch(ctx, {
      csvLines: slice,
      candidates: params.candidates,
      supplierHint: params.supplierHint,
    });
    if (res.provider) usedProvider = res.provider;
    if (res.error && !firstWarning) firstWarning = res.error;
    allDecisions.push(...res.decisions);
  }

  const matches = validateAndBuildAiMatchResult(
    params.lines,
    params.candidates,
    allDecisions,
    params.existingSsccSet,
  );
  return { matches, provider: usedProvider, firstWarning };
}

export const matchUnmatchedLinesWithAi = action({
  args: {
    supplierHint: v.optional(v.string()),
    lines: v.array(csvLineMatchValidator),
  },
  handler: async (
    ctx,
    args,
  ): Promise<{
    matches: CsvLineMatchResult[];
    matchedCount: number;
    provider: string | null;
    warning?: string;
  }> => {
    await requireUser(ctx);
    if (args.lines.length === 0) {
      return { matches: [], matchedCount: 0, provider: null };
    }

    const { candidates, existingSsccSet } = await ctx.runQuery(
      internal.wmsCsvImport._getAiMatchContext,
      {
        supplierHint: args.supplierHint,
        lines: args.lines,
      },
    );

    if (candidates.length === 0) {
      return {
        matches: [],
        matchedCount: 0,
        provider: null,
        warning: "Brak otwartych zamówień materiałowych w zleceniach do dopasowania.",
      };
    }

    const { matches, provider, firstWarning } = await runAiMatchingForLines(ctx, {
      lines: args.lines,
      candidates,
      existingSsccSet,
      supplierHint: args.supplierHint,
    });
    const matchedCount = matches.filter(
      (m) => m.matchedMaterialOrderId !== undefined && m.matchedItemLp !== undefined,
    ).length;

    return {
      matches,
      matchedCount,
      provider,
      ...(firstWarning && matchedCount === 0 ? { warning: firstWarning } : {}),
    };
  },
});

export const _getDraftUnmatchedLines = internalQuery({
  args: { documentId: v.id("wms_documents") },
  handler: async (ctx, { documentId }) => {
    const doc = await ctx.db.get(documentId);
    if (!doc || doc.type !== "PZ" || doc.status !== "DRAFT") return null;

    const lines = await ctx.db
      .query("wms_document_lines")
      .withIndex("by_document", (q) => q.eq("documentId", documentId))
      .collect();

    const unmatched = lines
      .map((l, idx) => ({ line: l, rowIndex: idx + 1 }))
      .filter(({ line }) => !line.matchedMaterialOrderId || line.matchedItemLp === undefined);

    const formatted = await Promise.all(
      unmatched.map(async ({ line, rowIndex }) => {
        const mat = line.materialId ? await ctx.db.get(line.materialId) : null;
        const attrs = (line.customAttributes ?? {}) as Record<string, unknown>;
        return {
          lineId: line._id,
          rowIndex,
          productionJob:
            typeof attrs.productionJob === "string" ? attrs.productionJob : undefined,
          recipientOrderNumber:
            typeof attrs.recipientOrderNumber === "string" ? attrs.recipientOrderNumber : undefined,
          supplierOrderNumber:
            typeof attrs.supplierOrderNumber === "string" ? attrs.supplierOrderNumber : undefined,
          positionNo: typeof attrs.positionNo === "string" ? attrs.positionNo : undefined,
          widthMm: line.widthMm,
          heightMm: line.heightMm,
          quantityPieces: line.quantityPieces,
          ssccCode: line.ssccCode,
          description:
            typeof attrs.glazingType === "string"
              ? attrs.glazingType
              : mat?.name || line.note || undefined,
        };
      }),
    );

    return {
      supplier: doc.supplier,
      unmatched: formatted,
    };
  },
});

export const _applyAiMatchesToDraft = internalMutation({
  args: {
    documentId: v.id("wms_documents"),
    updates: v.array(
      v.object({
        lineId: v.id("wms_document_lines"),
        matchedOrderId: v.id("orders"),
        matchedMaterialOrderId: v.id("orderMaterialOrders"),
        matchedItemLp: v.number(),
        matchConfidence: v.union(v.literal("AI_HIGH"), v.literal("AI_SUGGESTION")),
        matchReason: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, { documentId, updates }) => {
    const doc = await ctx.db.get(documentId);
    if (!doc || doc.status !== "DRAFT") return { updated: 0 };

    let updated = 0;
    for (const u of updates) {
      const line = await ctx.db.get(u.lineId);
      if (!line || line.documentId !== documentId) continue;
      if (line.matchedMaterialOrderId && line.matchedItemLp !== undefined) continue;
      await ctx.db.patch(u.lineId, {
        matchedOrderId: u.matchedOrderId,
        matchedMaterialOrderId: u.matchedMaterialOrderId,
        matchedItemLp: u.matchedItemLp,
        matchConfidence: u.matchConfidence,
        matchReason: u.matchReason,
      });
      updated++;
    }
    return { updated };
  },
});

async function aiMatchDocumentDraftLinesCore(
  ctx: ActionCtx,
  documentId: Id<"wms_documents">,
): Promise<{ updated: number; totalUnmatched: number; provider: string | null; warning?: string }> {
  const draft = await ctx.runQuery(internal.wmsCsvImport._getDraftUnmatchedLines, {
    documentId,
  });
  if (!draft) {
    throw new Error("Dokument PZ musi być w statusie Szkic.");
  }
  if (draft.unmatched.length === 0) {
    return { updated: 0, totalUnmatched: 0, provider: null };
  }

  const csvLines = draft.unmatched.map((u: (typeof draft.unmatched)[number]) => ({
    rowIndex: u.rowIndex,
    productionJob: u.productionJob,
    recipientOrderNumber: u.recipientOrderNumber,
    supplierOrderNumber: u.supplierOrderNumber,
    positionNo: u.positionNo,
    widthMm: u.widthMm,
    heightMm: u.heightMm,
    quantityPieces: u.quantityPieces,
    ssccCode: u.ssccCode,
    description: u.description,
  }));

  const { candidates, existingSsccSet } = await ctx.runQuery(
    internal.wmsCsvImport._getAiMatchContext,
    {
      supplierHint: draft.supplier,
      lines: csvLines,
    },
  );

  if (candidates.length === 0) {
    return {
      updated: 0,
      totalUnmatched: draft.unmatched.length,
      provider: null,
      warning: "Brak otwartych zamówień materiałowych do dopasowania.",
    };
  }

  const { matches: validated, provider: usedProvider, firstWarning } = await runAiMatchingForLines(
    ctx,
    {
      lines: csvLines,
      candidates,
      existingSsccSet,
      supplierHint: draft.supplier,
    },
  );

  const lineIdByRow = new Map(draft.unmatched.map((u: (typeof draft.unmatched)[number]) => [u.rowIndex, u.lineId]));
  const updates = validated
    .filter(
      (m) =>
        !m.duplicateSscc &&
        m.matchedOrderId &&
        m.matchedMaterialOrderId &&
        m.matchedItemLp !== undefined &&
        (m.confidence === "AI_HIGH" || m.confidence === "AI_SUGGESTION"),
    )
    .map((m) => ({
      lineId: lineIdByRow.get(m.rowIndex)!,
      matchedOrderId: m.matchedOrderId!,
      matchedMaterialOrderId: m.matchedMaterialOrderId!,
      matchedItemLp: m.matchedItemLp!,
      matchConfidence: m.confidence as "AI_HIGH" | "AI_SUGGESTION",
      ...(m.reason ? { matchReason: m.reason } : {}),
    }));

  if (updates.length === 0) {
    return {
      updated: 0,
      totalUnmatched: draft.unmatched.length,
      provider: usedProvider,
      ...(firstWarning ? { warning: firstWarning } : {}),
    };
  }

  const applied = await ctx.runMutation(internal.wmsCsvImport._applyAiMatchesToDraft, {
    documentId,
    updates,
  });
  return {
    updated: applied.updated,
    totalUnmatched: draft.unmatched.length,
    provider: usedProvider,
  };
}

export const aiMatchDocumentDraftLines = action({
  args: { documentId: v.id("wms_documents") },
  handler: async (ctx, { documentId }) => {
    await requireUser(ctx);
    return aiMatchDocumentDraftLinesCore(ctx, documentId);
  },
});

export const _aiMatchDraftLinesInternal = internalAction({
  args: { documentId: v.id("wms_documents") },
  handler: async (ctx, { documentId }) => {
    return aiMatchDocumentDraftLinesCore(ctx, documentId);
  },
});
