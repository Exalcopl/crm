import { internalMutation } from "./_generated/server";
import { convertQuoteToOrderCore } from "./orders";

/**
 * Automatyczny test weryfikacyjny dla quotes.items, quotes.vatRate,
 * synchronizacji z quoteVersions oraz kopiowania pozycji do zlecenia.
 * Uruchamianie: npx convex run testing_quote_items:runVerification
 */
export const runVerification = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();

    // 1. Utwórz wycenę testową z pozycjami i VAT 8%
    const items = [
      {
        lp: 1,
        description: "Okno aluminiowe MB-86N",
        quantity: 2,
        unit: "szt.",
        priceNetto: 3500,
        valueNetto: 7000,
      },
      {
        lp: 2,
        description: "Montaż ciepły",
        quantity: 1,
        unit: "usł.",
        priceNetto: 1500,
        valueNetto: 1500,
      },
    ];

    const quoteId = await ctx.db.insert("quotes", {
      code: `__TEST-QI-${now}`,
      contact: { name: "Klient Testowy Pozycje" },
      value: 8500,
      status: "Do zrobienia",
      deadline: "2026-12-31",
      projectType: [],
      ownerId: null,
      archived: false,
      items,
      vatRate: 8,
    });

    // 2. Odczytaj wycenę i zweryfikuj zapisane pozycje oraz stawkę VAT
    const savedQuote = await ctx.db.get(quoteId);
    if (!savedQuote || savedQuote.items?.length !== 2 || savedQuote.vatRate !== 8) {
      throw new Error("Zapis/odczyt quotes.items lub quotes.vatRate nie powiódł się");
    }

    // 3. Utwórz zaakceptowaną wersję OCR i przetestuj aktualizację pozycji
    const versionId = await ctx.db.insert("quoteVersions", {
      quoteId,
      versionNumber: 1,
      source: "ocr",
      title: "Wersja testowa OCR",
      valueNetto: 8500,
      valueVat: 680,
      valueBrutto: 9180,
      vatRate: 8,
      items,
      status: "accepted",
      createdAt: now,
    });

    const updatedItems = [
      ...items,
      {
        lp: 3,
        description: "Transport",
        quantity: 1,
        unit: "kpl.",
        priceNetto: 500,
        valueNetto: 500,
      },
    ];

    await ctx.db.patch(quoteId, {
      items: updatedItems,
      vatRate: 23,
      value: 9000,
    });
    await ctx.db.patch(versionId, {
      items: updatedItems,
      vatRate: 23,
      valueNetto: 9000,
      valueVat: 2070,
      valueBrutto: 11070,
    });

    const reReadVersion = await ctx.db.get(versionId);
    if (!reReadVersion || reReadVersion.items.length !== 3 || reReadVersion.valueBrutto !== 11070) {
      throw new Error("Synchronizacja z quoteVersions nie powiodła się");
    }

    // 4. Przekształć wycenę w zlecenie przez convertQuoteToOrderCore i zweryfikuj przeniesione pozycje
    const orderId = await convertQuoteToOrderCore(
      ctx,
      { quoteId, quoteVersionId: versionId },
      null,
    );

    const savedOrder = await ctx.db.get(orderId);
    if (
      !savedOrder ||
      savedOrder.items.length !== 3 ||
      savedOrder.items[0].lp !== 1 ||
      savedOrder.items[2].lp !== 3 ||
      savedOrder.vatRate !== 23 ||
      savedOrder.valueNetto !== 9000 ||
      savedOrder.valueBrutto !== 11070
    ) {
      throw new Error("Przeniesienie pozycji wyceny do zlecenia nie powiodło się");
    }

    // 4b. Zweryfikuj, że wycena bez pozycji jest zablokowana przy przekształcaniu w zlecenie
    const emptyQuoteId = await ctx.db.insert("quotes", {
      code: `__TEST-EMPTY-QI-${now}`,
      contact: { name: "Klient Testowy Pusta Wycena" },
      projectType: ["Stolarka aluminiowa"],
      status: "Do zrobienia",
      deadline: "2026-12-31",
      ownerId: null,
      archived: false,
      value: 5000,
      items: [],
      vatRate: 23,
    });
    let blockedEmptyOrder = false;
    try {
      await convertQuoteToOrderCore(ctx, { quoteId: emptyQuoteId }, null);
    } catch {
      blockedEmptyOrder = true;
    }
    await ctx.db.delete(emptyQuoteId);
    if (!blockedEmptyOrder) {
      throw new Error("Przekształcenie wyceny bez pozycji nie zostało zablokowane");
    }

    // 5. Sprzątanie danych testowych
    const quoteActivities = await ctx.db
      .query("quoteActivity")
      .withIndex("by_quote", (q) => q.eq("quoteId", quoteId))
      .collect();
    await Promise.all(quoteActivities.map((a) => ctx.db.delete(a._id)));
    await ctx.db.delete(orderId);
    await ctx.db.delete(versionId);
    await ctx.db.delete(quoteId);

    return {
      ok: true,
      verified: {
        quoteItemsSaved: 3,
        versionSynced: true,
        orderItemsCopied: 3,
        emptyQuoteBlocked: true,
        cleanupDone: true,
      },
    };
  },
});
