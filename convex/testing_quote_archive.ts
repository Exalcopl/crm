import { internalAction, internalMutation } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { convertQuoteToOrderCore } from "./orders";

export const _createTestQuote = internalMutation({
  args: {
    code: v.string(),
    status: v.union(
      v.literal("Do zrobienia"),
      v.literal("Kontakt z klientem"),
      v.literal("Pomiary i uzgodnienia"),
      v.literal("Zrobione"),
    ),
    projectType: v.array(v.string()),
  },
  handler: async (ctx, { code, status, projectType }) => {
    return await ctx.db.insert("quotes", {
      code,
      contact: { name: "Klient Testowy Archiwum" },
      value: 15000,
      status,
      deadline: "2026-12-31",
      projectType,
      ownerId: null,
      archived: false,
    });
  },
});

export const _setArchived = internalMutation({
  args: { id: v.id("quotes"), archived: v.boolean() },
  handler: async (ctx, { id, archived }) => {
    await ctx.db.patch(id, { archived });
  },
});

export const _convertQuoteToOrder = internalMutation({
  args: { quoteId: v.id("quotes") },
  handler: async (ctx, { quoteId }) => {
    const orderId = await convertQuoteToOrderCore(ctx, { quoteId }, null);
    const order = await ctx.db.get(orderId);
    const quote = await ctx.db.get(quoteId);
    const activities = await ctx.db
      .query("quoteActivity")
      .withIndex("by_quote", (q) => q.eq("quoteId", quoteId))
      .collect();
    return {
      orderId,
      orderProjectType: order?.projectType ?? [],
      quoteStatus: quote?.status,
      quoteArchived: quote?.archived,
      activityDetail: activities.find((a) => a.type === "order_created")?.detail ?? null,
    };
  },
});

export const _cleanup = internalMutation({
  args: {
    quoteIds: v.array(v.id("quotes")),
    orderIds: v.array(v.id("orders")),
  },
  handler: async (ctx, { quoteIds, orderIds }) => {
    for (const orderId of orderIds) {
      const orderNotes = await ctx.db
        .query("orderNotes")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      await Promise.all(orderNotes.map((n) => ctx.db.delete(n._id)));

      const notifications = await ctx.db
        .query("notifications")
        .filter((q) => q.eq(q.field("entityId"), orderId))
        .collect();
      await Promise.all(notifications.map((n) => ctx.db.delete(n._id)));

      await ctx.db.delete(orderId);
    }

    for (const quoteId of quoteIds) {
      const activities = await ctx.db
        .query("quoteActivity")
        .withIndex("by_quote", (q) => q.eq("quoteId", quoteId))
        .collect();
      await Promise.all(activities.map((a) => ctx.db.delete(a._id)));
      await ctx.db.delete(quoteId);
    }
  },
});

/**
 * Automatyczny test weryfikacyjny archiwizacji wycen:
 * 1. Archiwizacja i przywracanie wyceny z kolumny "Zrobione" oraz weryfikacja queries list / listArchived
 * 2. Konwersja wyceny na zlecenie (convertQuoteToOrderCore):
 *    - ustawia status "Zrobione" oraz archived: true na wycenie
 *    - kopiuje projectType na utworzone zlecenie
 *    - usuwa wycenę z listy aktywnej i umieszcza ją na liście archiwum
 */
export const runVerification = internalAction({
  args: {},
  handler: async (
    ctx,
  ): Promise<{
    ok: boolean;
    verified: {
      manualArchiveAndRestore: boolean;
      autoArchiveOnOrderConversion: boolean;
      orderProjectTypeCopied: boolean;
      activityDetail: string | null;
    };
  }> => {
    const now = Date.now();
    const quoteIds: Id<"quotes">[] = [];
    const orderIds: Id<"orders">[] = [];

    try {
      // 1. Test ręcznej archiwizacji i przywracania karty ze statusu "Zrobione"
      const doneQuoteId: Id<"quotes"> = await ctx.runMutation(
        internal.testing_quote_archive._createTestQuote,
        {
          code: `__TEST-ARCH-DONE-${now}`,
          status: "Zrobione",
          projectType: ["Pergole"],
        },
      );
      quoteIds.push(doneQuoteId);

      const activeBefore = await ctx.runQuery(api.quotes.list, {});
      if (!activeBefore.some((q: { _id: Id<"quotes"> }) => q._id === doneQuoteId)) {
        throw new Error("Nowa wycena powinna być widoczna w api.quotes.list");
      }

      await ctx.runMutation(internal.testing_quote_archive._setArchived, {
        id: doneQuoteId,
        archived: true,
      });

      const activeAfterArchive = await ctx.runQuery(api.quotes.list, {});
      const archivedAfterArchive = await ctx.runQuery(api.quotes.listArchived, {});
      if (activeAfterArchive.some((q: { _id: Id<"quotes"> }) => q._id === doneQuoteId)) {
        throw new Error("Zarchiwizowana wycena nie powinna być widoczna w api.quotes.list");
      }
      if (!archivedAfterArchive.some((q: { _id: Id<"quotes"> }) => q._id === doneQuoteId)) {
        throw new Error("Zarchiwizowana wycena powinna być widoczna w api.quotes.listArchived");
      }

      await ctx.runMutation(internal.testing_quote_archive._setArchived, {
        id: doneQuoteId,
        archived: false,
      });

      const activeAfterRestore = await ctx.runQuery(api.quotes.list, {});
      if (!activeAfterRestore.some((q: { _id: Id<"quotes"> }) => q._id === doneQuoteId)) {
        throw new Error("Przywrócona wycena powinna wrócić do api.quotes.list");
      }

      // 2. Test automatycznej archiwizacji przy konwersji wyceny na zlecenie
      const convertQuoteId: Id<"quotes"> = await ctx.runMutation(
        internal.testing_quote_archive._createTestQuote,
        {
          code: `__TEST-ARCH-CONV-${now}`,
          status: "Pomiary i uzgodnienia",
          projectType: ["Pergole", "Rolety"],
        },
      );
      quoteIds.push(convertQuoteId);

      const convResult: {
        orderId: Id<"orders">;
        orderProjectType: string[];
        quoteStatus: string | undefined;
        quoteArchived: boolean | undefined;
        activityDetail: string | null;
      } = await ctx.runMutation(
        internal.testing_quote_archive._convertQuoteToOrder,
        { quoteId: convertQuoteId },
      );
      orderIds.push(convResult.orderId);

      if (convResult.quoteStatus !== "Zrobione") {
        throw new Error(`Oczekiwano statusu "Zrobione", otrzymano: ${convResult.quoteStatus}`);
      }
      if (convResult.quoteArchived !== true) {
        throw new Error("Wycena po konwersji na zlecenie powinna mieć archived === true");
      }
      if (
        convResult.orderProjectType.length !== 2 ||
        !convResult.orderProjectType.includes("Pergole") ||
        !convResult.orderProjectType.includes("Rolety")
      ) {
        throw new Error("Utworzone zlecenie powinno mieć skopiowane projectType z wyceny");
      }

      const activeAfterConvert = await ctx.runQuery(api.quotes.list, {});
      const archivedAfterConvert = await ctx.runQuery(api.quotes.listArchived, {});
      if (activeAfterConvert.some((q: { _id: Id<"quotes"> }) => q._id === convertQuoteId)) {
        throw new Error("Skonwertowana wycena nie powinna być widoczna w api.quotes.list");
      }
      if (!archivedAfterConvert.some((q: { _id: Id<"quotes"> }) => q._id === convertQuoteId)) {
        throw new Error("Skonwertowana wycena powinna być widoczna w api.quotes.listArchived");
      }

      return {
        ok: true,
        verified: {
          manualArchiveAndRestore: true,
          autoArchiveOnOrderConversion: true,
          orderProjectTypeCopied: true,
          activityDetail: convResult.activityDetail,
        },
      };
    } finally {
      await ctx.runMutation(internal.testing_quote_archive._cleanup, {
        quoteIds,
        orderIds,
      });
    }
  },
});
