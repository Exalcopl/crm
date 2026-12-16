import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { approveDocument, deleteDocumentCore } from "./_lib/wmsCore";
import {
  buildAiMatchCandidatesContext,
  matchCsvLinesCore,
  validateAndBuildAiMatchResult,
} from "./_lib/pzOrderMatcher";
import { importPzFromCsvCore, parseAiPzMatchingDecisions } from "./wmsCsvImport";

/**
 * Automatyczny test weryfikacyjny algorytmu dopasowania CSV PZ <-> zamówienia w zleceniach.
 * Uruchomienie:
 *   npx convex run testing_pz_order_matching:runPzOrderMatchingTest
 */
export const runPzOrderMatchingTest = internalMutation({
  args: {},
  handler: async (ctx) => {
    const checks: string[] = [];
    const assert = (cond: unknown, msg: string) => {
      if (!cond) throw new Error(`ASERCJA NIEUDANA: ${msg}`);
      checks.push(msg);
    };

    const now = Date.now();
    const tag = `TEST-PZ-MATCH-${now}`;
    const year = new Date(now).getFullYear();
    const counterKey = `PZ/${year}`;
    const counterBefore = await ctx.db
      .query("wms_counters")
      .withIndex("by_key", (q) => q.eq("key", counterKey))
      .unique();
    const prevCounterVal = counterBefore ? counterBefore.value : null;

    const userId = await ctx.db.insert("users", { name: tag });
    let locId: Id<"wms_locations"> | null = null;
    let order1Id: Id<"orders"> | null = null;
    let order2Id: Id<"orders"> | null = null;
    let matOrder1Id: Id<"orderMaterialOrders"> | null = null;
    let matOrder2Id: Id<"orderMaterialOrders"> | null = null;
    let pz1Id: Id<"wms_documents"> | null = null;
    let pz2Id: Id<"wms_documents"> | null = null;
    let pz3Id: Id<"wms_documents"> | null = null;

    try {
      // Upewnij się, że istnieje lokalizacja odbiorcza w WMS
      const existingLoc = await ctx.db.query("wms_locations").first();
      let targetLocId: Id<"wms_locations">;
      if (existingLoc) {
        targetLocId = existingLoc._id;
      } else {
        locId = await ctx.db.insert("wms_locations", {
          code: `TEST-LOC-${now}`,
          name: "Testowa strefa przyjęć",
          zone: "MAGAZYN_GLOWNY",
          type: "FLOOR",
          isActive: true,
          createdAt: now,
        });
        targetLocId = locId;
      }

      // 1. Utwórz 2 zlecenia testowe
      const ref1 = `ST-${String(now).slice(-9)}`;
      const ref2 = `ZL/2026/T${String(now).slice(-5)}`;

      order1Id = await ctx.db.insert("orders", {
        orderNumber: `ZL/2026/A${String(now).slice(-5)}`,
        status: "kompletacja",
        valueNetto: 10000,
        valueVat: 2300,
        valueBrutto: 12300,
        vatRate: 23,
        items: [],
        clientName: "Test Klient 1",
        createdAt: now,
      });

      order2Id = await ctx.db.insert("orders", {
        orderNumber: ref2,
        status: "kompletacja",
        valueNetto: 8000,
        valueVat: 1840,
        valueBrutto: 9840,
        vatRate: 23,
        items: [],
        clientName: "Test Klient 2",
        createdAt: now,
      });

      // Zlecenie 1: dopasowanie po prefiksie w glassPosition (np. ST-260806724-produkcja:1:2)
      matOrder1Id = await ctx.db.insert("orderMaterialOrders", {
        orderId: order1Id,
        sourceType: "ocr",
        orderNumber: `ZM_GLASS_TEST_${now}`,
        supplierName: "SGG Lubartów",
        materialName: "33.1/14Ar/33.1TM",
        pickedUp: false,
        items: [
          {
            lp: 1,
            widthMm: 804,
            heightMm: 1876,
            quantity: 1,
            priceTotal: 437.41,
            glassPosition: `${ref1}-produkcja:1:1`,
            pickedUp: false,
          },
          {
            lp: 2,
            widthMm: 855,
            heightMm: 1802,
            quantity: 2,
            priceTotal: 890.0,
            glassPosition: `${ref1}-produkcja:1:2`,
            pickedUp: false,
          },
          {
            lp: 3,
            widthMm: 952,
            heightMm: 1802,
            quantity: 1,
            priceTotal: 501.11,
            glassPosition: `${ref1}-produkcja:1:3`,
            pickedUp: false,
          },
        ],
        totals: {
          quantity: 4,
          areaTotalM2: 6.31,
          weightTotalKg: 192.82,
          priceTotal: 1828.52,
          positionsCount: 3,
        },
        createdAt: now,
        updatedAt: now,
      });

      // Zlecenie 2: test tolerancji ±1mm
      matOrder2Id = await ctx.db.insert("orderMaterialOrders", {
        orderId: order2Id,
        sourceType: "ocr",
        orderNumber: `ZM_GLASS_TEST2_${now}`,
        supplierName: "SGG Lubartów",
        materialName: "44.2/16Ar/4TM",
        pickedUp: false,
        items: [
          {
            lp: 1,
            widthMm: 1000,
            heightMm: 2000,
            quantity: 1,
            priceTotal: 600,
            pickedUp: false,
          },
        ],
        totals: {
          quantity: 1,
          areaTotalM2: 2,
          weightTotalKg: 60,
          priceTotal: 600,
          positionsCount: 1,
        },
        createdAt: now,
        updatedAt: now,
      });

      // 2. Test wielostopniowego dopasowania dla jednego pliku CSV z 2 zleceniami + 1 niedopasowanym
      const ssccPos1 = `TESTSSCC-${now}-001`;
      const ssccPos2A = `TESTSSCC-${now}-002A`;
      const ssccPos2B = `TESTSSCC-${now}-002B`;
      const ssccPos3 = `TESTSSCC-${now}-003`;
      const ssccOrd2 = `TESTSSCC-${now}-004`;

      const csvBatch1 = [
        // EXACT: LP 1 + 804x1876 + prefiks ST-...
        {
          rowIndex: 1,
          productionJob: ref1,
          positionNo: "1",
          widthMm: 804,
          heightMm: 1876,
          quantityPieces: 1,
          ssccCode: ssccPos1,
        },
        // EXACT (częściowe 1/2): LP 2 + 855x1802
        {
          rowIndex: 2,
          productionJob: ref1,
          positionNo: "2",
          widthMm: 855,
          heightMm: 1802,
          quantityPieces: 1,
          ssccCode: ssccPos2A,
        },
        // DIMENSION_EXACT (zamienione Szer<->Wys, inny nr pozycji): 1802x952 -> LP 3 (952x1802)
        {
          rowIndex: 3,
          productionJob: ref1,
          positionNo: "99",
          widthMm: 1802,
          heightMm: 952,
          quantityPieces: 1,
          ssccCode: ssccPos3,
        },
        // DIMENSION_TOLERANCE (±1 mm) na drugim zleceniu: 1001x2000 -> LP 1 (1000x2000)
        {
          rowIndex: 4,
          productionJob: ref2,
          positionNo: "5",
          widthMm: 1001,
          heightMm: 2000,
          quantityPieces: 1,
          ssccCode: ssccOrd2,
        },
        // UNMATCHED: nieistniejące zlecenie
        {
          rowIndex: 5,
          productionJob: "ST-NIEISTNIEJE-9999",
          positionNo: "1",
          widthMm: 500,
          heightMm: 500,
          quantityPieces: 1,
        },
      ];

      const matchRes1 = await matchCsvLinesCore(ctx, csvBatch1, "SGG Lubartów");
      assert(matchRes1.matches[0]?.confidence === "EXACT" && matchRes1.matches[0]?.matchedItemLp === 1, "Poziom 1 (EXACT) + prefiks glassPosition");
      assert(matchRes1.matches[1]?.confidence === "EXACT" && matchRes1.matches[1]?.matchedItemLp === 2, "Poziom 1 (EXACT) dla pozycji 2 (częściowa 1/2)");
      assert(matchRes1.matches[2]?.confidence === "DIMENSION_EXACT" && matchRes1.matches[2]?.matchedItemLp === 3, "Poziom 2 (DIMENSION_EXACT) z zamianą Szer↔Wys");
      assert(matchRes1.matches[3]?.confidence === "DIMENSION_TOLERANCE" && matchRes1.matches[3]?.matchedOrderId === order2Id, "Poziom 3 (DIMENSION_TOLERANCE ±1 mm) na drugim zleceniu");
      assert(matchRes1.matches[4]?.confidence === "UNMATCHED", "Poziom 4 (UNMATCHED) dla nieistniejącego zlecenia");
      assert(matchRes1.summary.matchedOrdersCount === 2, "Wykryto 2 różne zlecenia w jednym pliku CSV");

      // 3. Utwórz szkic PZ 1 -> w zleceniu nadal NIE może być „Odebrano”
      const pz1Created = await importPzFromCsvCore(ctx, userId, {
        supplier: "SGG Lubartów",
        defaultToLocationId: targetLocId,
        lines: csvBatch1.map((l, idx) => ({
          quantityPieces: l.quantityPieces,
          widthMm: l.widthMm,
          heightMm: l.heightMm,
          ssccCode: l.ssccCode,
          matchedOrderId: matchRes1.matches[idx]?.matchedOrderId,
          matchedMaterialOrderId: matchRes1.matches[idx]?.matchedMaterialOrderId,
          matchedItemLp: matchRes1.matches[idx]?.matchedItemLp,
          matchConfidence: matchRes1.matches[idx]?.confidence,
        })),
      });
      pz1Id = pz1Created.documentId;

      const mo1Draft = await ctx.db.get(matOrder1Id);
      assert(mo1Draft?.pickedUp === false && mo1Draft.items.every((it) => !it.pickedUp), "Szkic PZ nie zmienia jeszcze statusu Odebrano w zleceniu");

      // 4. Zatwierdź PZ 1 -> LP 1 i LP 3 odebrane w pełni, LP 2 częściowo (1/2), zamówienie 2 w pełni odebrane
      await approveDocument(ctx, userId, pz1Id);

      const mo1AfterPz1 = await ctx.db.get(matOrder1Id);
      const mo2AfterPz1 = await ctx.db.get(matOrder2Id);
      assert(mo1AfterPz1?.items[0]?.pickedUp === true && mo1AfterPz1.items[0]?.pickedUpQuantity === 1, "Po zatwierdzeniu PZ 1: LP 1 oznaczone jako Odebrano (1/1)");
      assert(mo1AfterPz1?.items[1]?.pickedUp === false && mo1AfterPz1.items[1]?.pickedUpQuantity === 1, "Po zatwierdzeniu PZ 1: LP 2 częściowo odebrane (1/2, pickedUp=false)");
      assert(mo1AfterPz1?.items[2]?.pickedUp === true && mo1AfterPz1.items[2]?.pickedUpQuantity === 1, "Po zatwierdzeniu PZ 1: LP 3 oznaczone jako Odebrano (1/1)");
      assert(mo1AfterPz1?.pickedUp === false, "Zamówienie 1 nadal nie w pełni odebrane (brakuje 1 szt. z LP 2)");
      assert(mo2AfterPz1?.pickedUp === true && mo2AfterPz1.items[0]?.pickedUp === true, "Zamówienie 2 automatycznie oznaczone jako w pełni Odebrano");

      // 5. Drugi plik CSV: duplikat SSCC dla LP 1 + brakująca 2. sztuka dla LP 2
      const csvBatch2 = [
        {
          rowIndex: 1,
          productionJob: ref1,
          positionNo: "1",
          widthMm: 804,
          heightMm: 1876,
          quantityPieces: 1,
          ssccCode: ssccPos1, // DUPLIKAT!
        },
        {
          rowIndex: 2,
          productionJob: ref1,
          positionNo: "2",
          widthMm: 855,
          heightMm: 1802,
          quantityPieces: 1,
          ssccCode: ssccPos2B, // 2. sztuka
        },
      ];
      const matchRes2 = await matchCsvLinesCore(ctx, csvBatch2, "SGG Lubartów");
      assert(matchRes2.matches[0]?.duplicateSscc === true && matchRes2.matches[0]?.alreadyFullyPickedUp === true, "Wykryto duplikat KOD SZYBY (SSCC) i ostrzeżenie o pełnym odbiorze");

      const pz2Created = await importPzFromCsvCore(ctx, userId, {
        supplier: "SGG Lubartów",
        defaultToLocationId: targetLocId,
        lines: [
          {
            quantityPieces: 1,
            widthMm: 855,
            heightMm: 1802,
            ssccCode: ssccPos2B,
            matchedOrderId: matchRes2.matches[1]?.matchedOrderId,
            matchedMaterialOrderId: matchRes2.matches[1]?.matchedMaterialOrderId,
            matchedItemLp: matchRes2.matches[1]?.matchedItemLp,
            matchConfidence: matchRes2.matches[1]?.confidence,
          },
        ],
      });
      pz2Id = pz2Created.documentId;
      await approveDocument(ctx, userId, pz2Id);

      const mo1AfterPz2 = await ctx.db.get(matOrder1Id);
      assert(mo1AfterPz2?.items[1]?.pickedUpQuantity === 2 && mo1AfterPz2.items[1]?.pickedUp === true, "Po PZ 2: LP 2 skompletowane (2/2, pickedUp=true)");
      assert(mo1AfterPz2?.pickedUp === true, "Po skompletowaniu wszystkich pozycji całe zamówienie 1 automatycznie oznaczone jako Odebrano");

      const activities = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", order1Id!))
        .collect();
      assert(
        activities.some((a) => a.type === "material_order_received"),
        "Zapisano wpis w historii aktywności zlecenia po skompletowaniu zamówienia",
      );

      // 6. Usunięcie PZ 2 -> cofnięcie odbioru 2. sztuki LP 2 i cofnięcie nagłówka zamówienia 1
      await deleteDocumentCore(ctx, pz2Id);
      pz2Id = null;

      const mo1AfterRevert = await ctx.db.get(matOrder1Id);
      assert(mo1AfterRevert?.items[1]?.pickedUpQuantity === 1 && mo1AfterRevert.items[1]?.pickedUp === false, "Po usunięciu PZ 2: LP 2 cofnięte do 1/2 (pickedUp=false)");
      assert(mo1AfterRevert?.pickedUp === false, "Po usunięciu PZ 2: nagłówek zamówienia 1 cofnięty z Odebrano");

      // 7. Warstwa AI: kontekst kandydatów, walidacja decyzji AI, zapis AI_HIGH + matchReason i zatwierdzenie PZ 3
      const aiCsvBatch = [
        {
          rowIndex: 1,
          recipientOrderNumber: "Nieznany opis klienta bez ST",
          widthMm: 855,
          heightMm: 1802,
          quantityPieces: 1,
          ssccCode: `SSCC-AI-${now}`,
          description: "Szyba zespolona do uzupełnienia LP 2",
        },
        {
          rowIndex: 2,
          recipientOrderNumber: "Brak dopasowania XYZ",
          quantityPieces: 1,
          description: "Pozycja z halucynowanym ID",
        },
      ];

      const aiCtx = await buildAiMatchCandidatesContext(ctx, {
        lines: aiCsvBatch,
        supplierHint: "SGG Lubartów",
      });
      assert(
        aiCtx.candidates.some((c) => c.materialOrderId === matOrder1Id),
        "buildAiMatchCandidatesContext zwraca otwarte zamówienie matOrder1Id",
      );

      const rawAiJson = `\`\`\`json
      [
        {
          "rowIndex": 1,
          "matchedMaterialOrderId": "${String(matOrder1Id)}",
          "matchedItemLp": 2,
          "confidence": "high",
          "reason": "Pasujący dostawca i wymiary 855x1802 z brakującą 1 szt."
        },
        {
          "rowIndex": 2,
          "matchedMaterialOrderId": "fake_nonexistent_id",
          "matchedItemLp": 99,
          "confidence": "high",
          "reason": "Halucynacja"
        }
      ]
      \`\`\``;
      const parsedDecisions = parseAiPzMatchingDecisions(rawAiJson);
      assert(parsedDecisions.length === 2, "parseAiPzMatchingDecisions parsuje JSON z blokiem markdown");

      const validatedAi = validateAndBuildAiMatchResult(
        aiCsvBatch,
        aiCtx.candidates,
        parsedDecisions,
        aiCtx.existingSsccSet,
      );
      assert(
        validatedAi[0]?.confidence === "AI_HIGH" &&
          validatedAi[0]?.matchedMaterialOrderId === matOrder1Id &&
          validatedAi[0]?.matchedItemLp === 2 &&
          Boolean(validatedAi[0]?.reason),
        "validateAndBuildAiMatchResult mapuje poprawne wskazanie AI na AI_HIGH z uzasadnieniem",
      );
      assert(
        validatedAi[1]?.confidence === "UNMATCHED" && validatedAi[1]?.matchedMaterialOrderId === undefined,
        "validateAndBuildAiMatchResult odrzuca halucynowane ID zamówienia",
      );

      const pz3Created = await importPzFromCsvCore(ctx, userId, {
        defaultToLocationId: targetLocId,
        lines: [
          {
            quantityPieces: 1,
            widthMm: 855,
            heightMm: 1802,
            ssccCode: `SSCC-AI-${now}`,
            matchedOrderId: validatedAi[0]?.matchedOrderId,
            matchedMaterialOrderId: validatedAi[0]?.matchedMaterialOrderId,
            matchedItemLp: validatedAi[0]?.matchedItemLp,
            matchConfidence: validatedAi[0]?.confidence,
            matchReason: validatedAi[0]?.reason,
          },
        ],
      });
      pz3Id = pz3Created.documentId;

      const pz3Doc = await ctx.db.get(pz3Id);
      assert(
        pz3Doc !== null && pz3Doc.supplier === undefined,
        "importPzFromCsvCore tworzy PZ bez dostawcy z supplier=undefined (bez fallbacku 'Dostawca CSV')",
      );

      const pz3Lines = await ctx.db
        .query("wms_document_lines")
        .withIndex("by_document", (q) => q.eq("documentId", pz3Id!))
        .collect();
      assert(
        pz3Lines[0]?.matchConfidence === "AI_HIGH" && Boolean(pz3Lines[0]?.matchReason),
        "Linia w bazie zapisuje matchConfidence=AI_HIGH i matchReason",
      );

      await approveDocument(ctx, userId, pz3Id);
      const mo1AfterAiPz = await ctx.db.get(matOrder1Id);
      assert(
        mo1AfterAiPz?.items[1]?.pickedUpQuantity === 2 &&
          mo1AfterAiPz.items[1]?.pickedUp === true &&
          mo1AfterAiPz.pickedUp === true,
        "Zatwierdzenie PZ z dopasowaniem AI_HIGH poprawnie aktualizuje odbiór w zleceniu",
      );

      return { ok: true, checks };
    } finally {
      // Sprzątanie dokumentów PZ (wraz z partiami i ruchami)
      for (const pzDocId of [pz3Id, pz2Id, pz1Id]) {
        if (!pzDocId) continue;
        try {
          await deleteDocumentCore(ctx, pzDocId);
        } catch {
          // ignore
        }
      }
      // Usuń wpisy orderActivity
      for (const oid of [order1Id, order2Id]) {
        if (!oid) continue;
        const acts = await ctx.db
          .query("orderActivity")
          .withIndex("by_order", (q) => q.eq("orderId", oid))
          .collect();
        for (const a of acts) await ctx.db.delete(a._id);
      }
      if (matOrder1Id) await ctx.db.delete(matOrder1Id);
      if (matOrder2Id) await ctx.db.delete(matOrder2Id);
      if (order1Id) await ctx.db.delete(order1Id);
      if (order2Id) await ctx.db.delete(order2Id);
      if (locId) await ctx.db.delete(locId);
      await ctx.db.delete(userId);

      // Przywróć licznik numeracji PZ
      const counterAfter = await ctx.db
        .query("wms_counters")
        .withIndex("by_key", (q) => q.eq("key", counterKey))
        .unique();
      if (counterAfter) {
        if (prevCounterVal === null) await ctx.db.delete(counterAfter._id);
        else await ctx.db.patch(counterAfter._id, { value: prevCounterVal });
      }
    }
  },
});
