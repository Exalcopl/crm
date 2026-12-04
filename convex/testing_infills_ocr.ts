import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { saveOcrVersionCore } from "./quoteVersions";
import { convertQuoteToOrderCore } from "./orders";

export const _runInfillsOcrTest = internalMutation({
  args: { tag: v.string() },
  handler: async (ctx, { tag }) => {
    const quoteId = await ctx.db.insert("quotes", {
      code: `__TEST-INFILLS-${tag}`,
      status: "Do zrobienia",
      contact: {
        name: "Klient Testowy Wypełnienia",
      },
      value: 2500,
      projectType: ["stolarka_aluminiowa"],
      ownerId: null,
    });

    let createdOrderId: Id<"orders"> | null = null;

    try {
      // 1. Save OCR version with wypelnienia.lista (multiple distinct items)
      const version1Id = await saveOcrVersionCore(ctx, {
        quoteId,
        fileItemId: `file-1-${tag}`,
        fileName: "oferta-wypelnienia.pdf",
        valueNetto: 2500,
        valueVat: 575,
        valueBrutto: 3075,
        vatRate: 23,
        items: [
          {
            lp: 1,
            description: "Drzwi aluminiowe z pakietem 44.2/16Ar/4T",
            quantity: 1,
            unit: "szt.",
            priceNetto: 2500,
            valueNetto: 2500,
          },
        ],
        additionalData: {
          wypelnienia: {
            wystepuja: true,
            lista: [
              { opis: "GS 6 TM/15Ar/6/15Ar/6 TM ciepła ramka", pozycje_lp: [1] },
              { opis: "GS 6 TM/15Ar/6/15Ar/6 TM ciepła ramka", pozycje_lp: [2] },
              { opis: "GS 4 TM/18Ar/4/18Ar/4 TM ciepła ramka", pozycje_lp: [3, 4] },
            ],
          },
        },
      });

      let quote = await ctx.db.get(quoteId);
      if (
        quote?.requiresInfills !== true ||
        !quote.infillsItems ||
        quote.infillsItems.length !== 4 ||
        quote.infillsItems[0].description !== "GS 6 TM/15Ar/6/15Ar/6 TM ciepła ramka" ||
        quote.infillsItems[0].itemLps?.[0] !== 1 ||
        quote.infillsItems[1].description !== "GS 6 TM/15Ar/6/15Ar/6 TM ciepła ramka" ||
        quote.infillsItems[1].itemLps?.[0] !== 2 ||
        quote.infillsItems[2].itemLps?.[0] !== 3 ||
        quote.infillsItems[3].itemLps?.[0] !== 4
      ) {
        throw new Error("Tablica infillsItems nie zachowała wszystkich pozycji wypełnień (w tym identycznych dla różnych lp).");
      }

      // 2. Second file without infills must NOT overwrite existing true / infillsItems
      await saveOcrVersionCore(ctx, {
        quoteId,
        fileItemId: `file-2-${tag}`,
        fileName: "transport.pdf",
        valueNetto: 300,
        valueVat: 69,
        valueBrutto: 369,
        vatRate: 23,
        items: [
          {
            lp: 1,
            description: "Transport",
            quantity: 1,
            unit: "usł.",
            priceNetto: 300,
            valueNetto: 300,
          },
        ],
        additionalData: {
          wypelnienia: {
            wystepuja: false,
            lista: [],
          },
        },
      });

      quote = await ctx.db.get(quoteId);
      if (quote?.requiresInfills !== true || quote.infillsItems?.length !== 4) {
        throw new Error("Drugi plik bez wypełnień nie powinien nadpisywać requiresInfills=true ani infillsItems.");
      }

      // 3. Convert quote to order and verify propagation
      createdOrderId = await convertQuoteToOrderCore(
        ctx,
        { quoteId, quoteVersionId: version1Id },
        null
      );

      const order = await ctx.db.get(createdOrderId);
      if (
        order?.requiresInfills !== true ||
        !order.infillsItems ||
        order.infillsItems.length !== 4 ||
        order.infillsItems[0].itemLps?.[0] !== 1 ||
        order.infillsItems[1].itemLps?.[0] !== 2 ||
        order.infillsItems[2].itemLps?.[0] !== 3 ||
        order.infillsItems[3].itemLps?.[0] !== 4
      ) {
        throw new Error("Tablica infillsItems (wszystkie 4 pozycje z itemLps) nie została przekazana do zlecenia przy konwersji.");
      }

      return { ok: true };
    } finally {
      if (createdOrderId) {
        const activities = await ctx.db
          .query("orderActivity")
          .withIndex("by_order", (q) => q.eq("orderId", createdOrderId!))
          .collect();
        for (const a of activities) await ctx.db.delete(a._id);
        await ctx.db.delete(createdOrderId);
      }
      const versions = await ctx.db
        .query("quoteVersions")
        .withIndex("by_quote", (q) => q.eq("quoteId", quoteId))
        .collect();
      for (const vDoc of versions) await ctx.db.delete(vDoc._id);

      await ctx.db.delete(quoteId);
    }
  },
});

export const runVerification = internalAction({
  args: {},
  handler: async (ctx): Promise<{ ok: boolean }> => {
    const tag = `${Date.now()}`;
    return await ctx.runMutation(
      internal.testing_infills_ocr._runInfillsOcrTest,
      { tag }
    );
  },
});
