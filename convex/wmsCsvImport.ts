import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { action, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { createDocument } from "./_lib/wmsCore";
import { matchCsvLinesCore, type MatchConfidence } from "./_lib/pzOrderMatcher";

async function requireUser(ctx: { auth: QueryCtx["auth"] }) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new Error("Wymagane zalogowanie.");
  return userId;
}

const matchConfidenceValidator = v.union(
  v.literal("EXACT"),
  v.literal("DIMENSION_EXACT"),
  v.literal("DIMENSION_TOLERANCE"),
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
      supplier: args.supplier?.trim() || "Dostawca CSV",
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
    });
    return { ok: true };
  },
});
