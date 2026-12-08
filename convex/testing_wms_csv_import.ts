import { mutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { approveDocument } from "./_lib/wmsCore";
import { importPzFromCsvCore } from "./wmsCsvImport";

/**
 * Test automatyczny importu CSV -> PZ w WMS (zapis i odczyt w bazie Convex).
 * Uruchomienie: npx convex run testing_wms_csv_import:runCsvImportTest
 *           lub npx tsx scripts/test-wms-csv-import.ts
 */
export const runCsvImportTest = mutation({
  args: {},
  handler: async (ctx) => {
    const results: string[] = [];
    const assert = (cond: unknown, msg: string) => {
      if (!cond) throw new Error(`❌ ASERCJA NIEUDANA: ${msg}`);
      results.push(`✅ ${msg}`);
    };

    const now = Date.now();
    const tag = `TEST-CSV-${now}`;
    const year = new Date(now).getFullYear();
    const counterKey = `PZ/${year}`;
    const counterBefore = await ctx.db
      .query("wms_counters")
      .withIndex("by_key", (q) => q.eq("key", counterKey))
      .unique();
    const prevCounterVal = counterBefore ? counterBefore.value : null;

    const existingSpecMat = await ctx.db
      .query("materials")
      .withIndex("by_sku", (q) => q.eq("sku", "GLASS-SPEC"))
      .first();

    const userId = await ctx.db.insert("users", { name: tag });
    let createdDocId: Id<"wms_documents"> | null = null;
    let createdProfileId: Id<"wms_csv_import_profiles"> | null = null;

    try {
      // 1. Zapis i odczyt profilu mapowania CSV
      const sig = `test-sig-${now}`;
      createdProfileId = await ctx.db.insert("wms_csv_import_profiles", {
        name: "Test Profil Pilkington",
        headerSignature: sig,
        supplierName: "Pilkington",
        delimiter: ";",
        decimalSeparator: ",",
        mapping: { dimensionUnit: "mm", extractThicknessFromDescription: true },
        createdBy: userId,
        createdAt: now,
        updatedAt: now,
      });
      const readProfile = await ctx.db
        .query("wms_csv_import_profiles")
        .withIndex("by_signature", (q) => q.eq("headerSignature", sig))
        .first();
      assert(readProfile && readProfile.name === "Test Profil Pilkington", "Zapis i odczyt wms_csv_import_profiles");

      // 2. Import pozycji z próbki CSV do nowego dokumentu PZ
      const sampleLines = [
        {
          quantityPieces: 1,
          widthMm: 1917,
          heightMm: 1875,
          thicknessMm: 50,
          weightKg: 161.75,
          ssccCode: `${tag}-05340269002001`,
          heatNumber: "X52064AA1Z",
          customAttributes: {
            glazingType: "PLTHXN6/RCCZ16GASAR/PLC6/RCCZ16GASAR/PLTHXN6",
            areaM2: 3.59,
            rackNumber: "X52064AA1Z",
            recipientOrderNumber: "ST-260806624",
            supplierOrderNumber: "5340269",
            positionNo: "2",
          },
          note: "Stojak: X52064AA1Z | Zam: ST-260806624 | Poz: 2",
        },
        {
          quantityPieces: 1,
          widthMm: 1134,
          heightMm: 230,
          thicknessMm: 48,
          weightKg: 4.36,
          ssccCode: `${tag}-05340269009001`,
          heatNumber: "X04089AL1Z",
          customAttributes: {
            glazingType: "PLTHXN4/RCCZ18GASAR/PLC4/RCCZ18GASAR/PLTHXN4",
            areaM2: 0.15,
            rackNumber: "X04089AL1Z",
            recipientOrderNumber: "ST-260806624",
            supplierOrderNumber: "5340269",
            positionNo: "9",
          },
          note: "Stojak: X04089AL1Z | Zam: ST-260806624 | Poz: 9",
        },
        {
          quantityPieces: 1,
          widthMm: 2280,
          heightMm: 573,
          weightKg: 19.6,
          ssccCode: `${tag}-05340830001001`,
          heatNumber: "X49817AL1Z",
          customAttributes: {
            areaM2: 1.31,
            rackNumber: "X49817AL1Z",
            recipientOrderNumber: "ST-260909104",
            supplierOrderNumber: "5340830",
            positionNo: "1",
          },
          note: "Stojak: X49817AL1Z | Zam: ST-260909104 | Poz: 1",
        },
      ];

      const imported = await importPzFromCsvCore(ctx, userId, {
        supplier: "Pilkington",
        externalDocNumber: "5340269, 5340830",
        expectedBundles: 3,
        notes: "Test importu CSV",
        lines: sampleLines,
      });
      createdDocId = imported.documentId;

      assert(imported.insertedCount === 3, "Zaimportowano 3 linie do szkicu PZ");

      const doc = await ctx.db.get(createdDocId);
      assert(doc?.type === "PZ" && doc.status === "DRAFT" && doc.expectedBundles === 3, "Nagłówek PZ utworzony poprawnie (DRAFT, expectedBundles=3)");

      const lines = await ctx.db
        .query("wms_document_lines")
        .withIndex("by_document", (q) => q.eq("documentId", createdDocId!))
        .collect();
      assert(lines.length === 3, "Odczytano 3 linie z wms_document_lines");
      assert(lines[0].ssccCode === `${tag}-05340269002001` && lines[0].widthMm === 1917, "Wymiary i kod szyby (SSCC) zapisane poprawnie");

      // 3. Zatwierdzenie dokumentu PZ -> utworzenie partii wms_lots i ruchów
      await approveDocument(ctx, userId, createdDocId);
      const approvedDoc = await ctx.db.get(createdDocId);
      assert(approvedDoc?.status === "ZATWIERDZONY", "Dokument PZ zatwierdzony poprawnie");

      const lotCheck = await ctx.db
        .query("wms_lots")
        .withIndex("by_sscc", (q) => q.eq("ssccCode", `${tag}-05340269002001`))
        .first();
      assert(lotCheck && lotCheck.widthMm === 1917 && lotCheck.weightKg === 161.75, "Utworzono partię wms_lots wyszukiwalną po ssccCode");

      return results;
    } finally {
      // Sprzątanie danych testowych
      if (createdDocId) {
        const lines = await ctx.db
          .query("wms_document_lines")
          .withIndex("by_document", (q) => q.eq("documentId", createdDocId!))
          .collect();
        for (const l of lines) {
          if (l.lotId) {
            const movements = await ctx.db
              .query("wms_movements")
              .withIndex("by_lot", (q) => q.eq("lotId", l.lotId!))
              .collect();
            for (const m of movements) await ctx.db.delete(m._id);
            await ctx.db.delete(l.lotId);
          }
          await ctx.db.delete(l._id);
        }
        await ctx.db.delete(createdDocId);
      }

      if (createdProfileId) await ctx.db.delete(createdProfileId);

      // Jeśli test utworzył domyślny materiał GLASS-SPEC, usuń go, aby nie zostawić śmieci
      if (!existingSpecMat) {
        const createdSpec = await ctx.db
          .query("materials")
          .withIndex("by_sku", (q) => q.eq("sku", "GLASS-SPEC"))
          .first();
        if (createdSpec) await ctx.db.delete(createdSpec._id);
      }

      await ctx.db.delete(userId);

      // Przywróć licznik numeracji PZ
      const counterNow = await ctx.db
        .query("wms_counters")
        .withIndex("by_key", (q) => q.eq("key", counterKey))
        .unique();
      if (prevCounterVal === null) {
        if (counterNow) await ctx.db.delete(counterNow._id);
      } else if (counterNow) {
        await ctx.db.patch(counterNow._id, { value: prevCounterVal });
      }
    }
  },
});
