import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { saveOcrVersionCore } from "./quoteVersions";
import { convertQuoteToOrderCore } from "./orders";

export const _runPaintShopOcrTest = internalMutation({
  args: { tag: v.string() },
  handler: async (ctx, { tag }) => {
    const quoteId = await ctx.db.insert("quotes", {
      code: `__TEST-PAINT-${tag}`,
      status: "Do zrobienia",
      contact: {
        name: "Klient Testowy Lakiernia",
      },
      value: 1000,
      projectType: ["stolarka_aluminiowa"],
      ownerId: null,
    });

    let createdOrderId: Id<"orders"> | null = null;

    try {
      // 1. Save OCR version with lakiernia.zaplanowana = true
      const version1Id = await saveOcrVersionCore(ctx, {
        quoteId,
        fileItemId: `file-1-${tag}`,
        fileName: "oferta-lakiernia.pdf",
        valueNetto: 1000,
        valueVat: 230,
        valueBrutto: 1230,
        vatRate: 23,
        items: [
          {
            lp: 1,
            description: "Okno aluminiowe RAL 7016 MATT",
            quantity: 1,
            unit: "szt.",
            priceNetto: 1000,
            valueNetto: 1000,
          },
        ],
        additionalData: {
          lakiernia: {
            zaplanowana: true,
            szczegoly: "RAL 7016 MATT",
          },
        },
      });

      let quote = await ctx.db.get(quoteId);
      if (quote?.requiresPaintShop !== true || quote.paintShopDetails !== "RAL 7016 MATT") {
        throw new Error("Flaga requiresPaintShop nie została zapisana na wycenie po OCR.");
      }

      // 2. Second file without paint shop must NOT overwrite existing true
      await saveOcrVersionCore(ctx, {
        quoteId,
        fileItemId: `file-2-${tag}`,
        fileName: "transport.pdf",
        valueNetto: 200,
        valueVat: 46,
        valueBrutto: 246,
        vatRate: 23,
        items: [
          {
            lp: 1,
            description: "Transport",
            quantity: 1,
            unit: "usł.",
            priceNetto: 200,
            valueNetto: 200,
          },
        ],
        additionalData: {
          lakiernia: {
            zaplanowana: false,
            szczegoly: null,
          },
        },
      });

      quote = await ctx.db.get(quoteId);
      if (quote?.requiresPaintShop !== true) {
        throw new Error("Drugi plik bez lakierni nie powinien nadpisywać requiresPaintShop=true.");
      }

      // 3. Convert quote to order and verify propagation
      createdOrderId = await convertQuoteToOrderCore(
        ctx,
        { quoteId, quoteVersionId: version1Id },
        null
      );

      const order = await ctx.db.get(createdOrderId);
      if (order?.requiresPaintShop !== true || order.paintShopDetails !== "RAL 7016 MATT") {
        throw new Error("Flaga requiresPaintShop nie została przekazana do zlecenia przy konwersji.");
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
      internal.testing_paint_shop_ocr._runPaintShopOcrTest,
      { tag }
    );
  },
});
