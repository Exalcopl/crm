import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { createQuoteBatchCore } from "./quotes";
import { convertQuoteToOrderCore } from "./orders";

export const _runBatchAndConvert = internalMutation({
  args: { uniqueTag: v.string() },
  handler: async (ctx, { uniqueTag }) => {
    // 1. Utwórz grupę 2 powiązanych wycen (różne typy projektu + osobne customLabel)
    const batch = await createQuoteBatchCore(
      ctx,
      {
        contact: {
          name: `Klient Test Grupy ${uniqueTag}`,
          email: `grupa-${uniqueTag}@example.com`,
        },
        status: "Do zrobienia",
        ownerId: null,
        groupName: `Inwestycja Testowa ${uniqueTag}`,
        entries: [
          { projectType: "Zadaszenia", customLabel: "Zadaszenie tarasu" },
          { projectType: "Stolarka aluminiowa", customLabel: "Okna parter" },
        ],
      },
      null,
      { skipSideEffects: true },
    );

    if (!batch.groupId) throw new Error("Oczekiwano wygenerowanego groupId dla >1 wyceny");
    if (batch.groupName !== `Inwestycja Testowa ${uniqueTag}`) {
      throw new Error(`Nieprawidłowe groupName: ${batch.groupName}`);
    }
    if (batch.created.length !== 2) {
      throw new Error(`Oczekiwano 2 wycen, utworzono: ${batch.created.length}`);
    }
    if (batch.created[0].code === batch.created[1].code) {
      throw new Error("Kody wycen w grupie muszą być unikalne");
    }
    if (batch.created[0].customLabel !== "Zadaszenie tarasu_Zadaszenia") {
      throw new Error(`Oczekiwano końcówki _Zadaszenia, otrzymano: ${batch.created[0].customLabel}`);
    }
    if (batch.created[1].customLabel !== "Okna parter_Stolarka aluminiowa") {
      throw new Error(`Oczekiwano końcówki _Stolarka aluminiowa, otrzymano: ${batch.created[1].customLabel}`);
    }

    // 2. Sprawdź odczyt po indeksie by_group w quotes
    const groupedQuotes = await ctx.db
      .query("quotes")
      .withIndex("by_group", (q) => q.eq("groupId", batch.groupId!))
      .collect();
    if (groupedQuotes.length !== 2) {
      throw new Error(`Oczekiwano 2 wycen po indeksie by_group, znaleziono: ${groupedQuotes.length}`);
    }
    for (const q of groupedQuotes) {
      if (q.value !== null) {
        throw new Error("Nowa wycena z createBatch powinna mieć value === null");
      }
      if (q.deadline !== undefined) {
        throw new Error(`Nowa wycena nie powinna mieć terminu, otrzymano: ${q.deadline}`);
      }
    }

    // 3. Niezależna konwersja obu wycen na zlecenia
    const orderId1 = await convertQuoteToOrderCore(
      ctx,
      { quoteId: batch.created[0]._id },
      null,
    );
    const orderId2 = await convertQuoteToOrderCore(
      ctx,
      { quoteId: batch.created[1]._id },
      null,
    );

    // 4. Sprawdź odczyt po indeksie by_group w orders
    const groupedOrders = await ctx.db
      .query("orders")
      .withIndex("by_group", (q) => q.eq("groupId", batch.groupId!))
      .collect();
    if (groupedOrders.length !== 2) {
      throw new Error(`Oczekiwano 2 powiązanych zleceń po indeksie by_group, znaleziono: ${groupedOrders.length}`);
    }
    for (const o of groupedOrders) {
      if (o.groupName !== batch.groupName) {
        throw new Error(`Zlecenie ${o.orderNumber} nie odziedziczyło groupName`);
      }
    }

    const clientId = groupedQuotes[0].clientId;

    return {
      groupId: batch.groupId,
      groupName: batch.groupName,
      quoteIds: batch.created.map((c) => c._id),
      orderIds: [orderId1, orderId2],
      clientId: clientId ?? null,
      codes: batch.created.map((c) => c.code),
      labels: batch.created.map((c) => c.customLabel ?? null),
    };
  },
});

export const _cleanup = internalMutation({
  args: {
    quoteIds: v.array(v.id("quotes")),
    orderIds: v.array(v.id("orders")),
    clientId: v.union(v.id("clients"), v.null()),
  },
  handler: async (ctx, { quoteIds, orderIds, clientId }) => {
    for (const orderId of orderIds) {
      const notes = await ctx.db
        .query("orderNotes")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      await Promise.all(notes.map((n) => ctx.db.delete(n._id)));

      const notifs = await ctx.db
        .query("notifications")
        .filter((q) => q.eq(q.field("entityId"), orderId))
        .collect();
      await Promise.all(notifs.map((n) => ctx.db.delete(n._id)));

      await ctx.db.delete(orderId);
    }

    for (const quoteId of quoteIds) {
      const activities = await ctx.db
        .query("quoteActivity")
        .withIndex("by_quote", (q) => q.eq("quoteId", quoteId))
        .collect();
      await Promise.all(activities.map((a) => ctx.db.delete(a._id)));

      const tasks = await ctx.db
        .query("tasks")
        .withIndex("by_quote", (q) => q.eq("quoteId", quoteId))
        .collect();
      await Promise.all(tasks.map((t) => ctx.db.delete(t._id)));

      await ctx.db.delete(quoteId);
    }

    if (clientId) {
      await ctx.db.delete(clientId);
    }
  },
});

export const runVerification = internalAction({
  args: {},
  handler: async (
    ctx,
  ): Promise<{
    ok: boolean;
    verified: {
      groupId: string;
      groupName: string | null;
      codes: string[];
      labels: Array<string | null>;
      linkedOrdersCount: number;
    };
  }> => {
    const uniqueTag = String(Date.now());
    const result: {
      groupId: string;
      groupName: string | null;
      quoteIds: Id<"quotes">[];
      orderIds: Id<"orders">[];
      clientId: Id<"clients"> | null;
      codes: string[];
      labels: Array<string | null>;
    } = await ctx.runMutation(internal.testing_quote_groups._runBatchAndConvert, {
      uniqueTag,
    });

    try {
      return {
        ok: true,
        verified: {
          groupId: result.groupId,
          groupName: result.groupName,
          codes: result.codes,
          labels: result.labels,
          linkedOrdersCount: result.orderIds.length,
        },
      };
    } finally {
      await ctx.runMutation(internal.testing_quote_groups._cleanup, {
        quoteIds: result.quoteIds,
        orderIds: result.orderIds,
        clientId: result.clientId,
      });
    }
  },
});
