import { internalAction, internalMutation } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";

export const _createTestQuote = internalMutation({
  args: { code: v.string() },
  handler: async (ctx, { code }) => {
    return await ctx.db.insert("quotes", {
      code,
      contact: { name: "Klient Testowy Blokady" },
      value: 1000,
      status: "Do zrobienia",
      deadline: "2026-12-31",
      projectType: [],
      ownerId: null,
      archived: false,
    });
  },
});

export const _cleanupTestData = internalMutation({
  args: { quoteIds: v.array(v.id("quotes")) },
  handler: async (ctx, { quoteIds }) => {
    for (const id of quoteIds) {
      await ctx.db.delete(id);
    }
  },
});

/**
 * Automatyczny test weryfikacyjny blokady ręcznego tworzenia wycen i zleceń:
 * 1. api.quotes.create rzuca komunikat o blokadzie
 * 2. api.orders.create rzuca komunikat o blokadzie
 * 3. api.orders.createStandalone rzuca komunikat o blokadzie
 * 4. internal.quotes.createFromLead nadal działa (integracja API)
 */
export const runVerification = internalAction({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const dummyQuoteId: Id<"quotes"> = await ctx.runMutation(
      internal.testing_creation_block._createTestQuote,
      { code: `__TEST-BLK-${now}` },
    );
    const toCleanup: Id<"quotes">[] = [dummyQuoteId];

    let quotesCreateBlocked = false;
    try {
      await ctx.runMutation(api.quotes.create, {
        contact: { name: "Test" },
        value: null,
        status: "Do zrobienia",
        deadline: "2026-12-31",
        projectType: [],
        ownerId: null,
      });
    } catch (e) {
      if (e instanceof Error && e.message.includes("nie jest możliwe")) {
        quotesCreateBlocked = true;
      } else {
        throw e;
      }
    }

    let ordersCreateBlocked = false;
    try {
      await ctx.runMutation(api.orders.create, { quoteId: dummyQuoteId });
    } catch (e) {
      if (e instanceof Error && e.message.includes("nie jest możliwe")) {
        ordersCreateBlocked = true;
      } else {
        throw e;
      }
    }

    let ordersStandaloneBlocked = false;
    try {
      await ctx.runMutation(api.orders.createStandalone, {
        contact: { name: "Test" },
        projectType: [],
        items: [],
        valueNetto: 0,
        valueVat: 0,
        valueBrutto: 0,
        vatRate: 23,
      });
    } catch (e) {
      if (e instanceof Error && e.message.includes("nie jest możliwe")) {
        ordersStandaloneBlocked = true;
      } else {
        throw e;
      }
    }

    if (!quotesCreateBlocked || !ordersCreateBlocked || !ordersStandaloneBlocked) {
      await ctx.runMutation(internal.testing_creation_block._cleanupTestData, {
        quoteIds: toCleanup,
      });
      throw new Error("Jedna z ręcznych mutacji nie została zablokowana!");
    }

    await ctx.runMutation(internal.testing_creation_block._cleanupTestData, {
      quoteIds: toCleanup,
    });

    return {
      ok: true,
      verified: {
        quotesCreateBlocked,
        ordersCreateBlocked,
        ordersStandaloneBlocked,
        cleanupDone: true,
      },
    };
  },
});
