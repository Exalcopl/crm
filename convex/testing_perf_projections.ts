import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";

export const _runPerfProjectionsTest = internalMutation({
  args: { tag: v.string() },
  handler: async (ctx, { tag }) => {
    const now = Date.now();

    const activeQuoteId = await ctx.db.insert("quotes", {
      code: `__TEST-Q-ACT-${tag}`,
      status: "Do zrobienia",
      contact: {
        name: "Klient Test Perf",
        email: "perf@example.com",
        phone: "123456789",
      },
      investment: { name: "Inwestycja Testowa" },
      value: 2500,
      deadline: "2026-12-31",
      projectType: ["Aluminiowa"],
      ownerId: null,
      notes: "Ciężka notatka testowa do pominięcia w listSummary",
      items: [
        {
          lp: 1,
          description: "Pozycja testowa 1",
          quantity: 2,
          unit: "szt.",
          priceNetto: 1250,
          valueNetto: 2500,
        },
      ],
      checklists: [{ id: "cl1", title: "Lista", items: [] }],
      archived: false,
    });

    const archivedQuoteId = await ctx.db.insert("quotes", {
      code: `__TEST-Q-ARC-${tag}`,
      status: "Zrobione",
      contact: {
        name: "Klient Archiwum",
        email: "arc@example.com",
        phone: "123456789",
      },
      investment: { name: "Inwestycja Archiwum" },
      value: 1000,
      deadline: "2026-12-31",
      projectType: ["Aluminiowa"],
      ownerId: null,
      archived: true,
    });

    const paintOrderId = await ctx.db.insert("orders", {
      orderNumber: `__TEST-O-PS-${tag}`,
      status: "produkcja",
      clientName: "Klient Lakiernia Perf",
      valueNetto: 1500,
      valueVat: 345,
      valueBrutto: 1845,
      vatRate: 23,
      items: [
        {
          lp: 1,
          description: "Profil RAL 7016",
          quantity: 1,
          unit: "szt.",
          priceNetto: 1500,
          valueNetto: 1500,
        },
      ],
      notes: "Notatka zlecenia do pominięcia w projekcji Gantta",
      requiresPaintShop: true,
      paintShopDetails: "RAL 7016",
      createdAt: now,
      archived: false,
    });

    const archivedOrderId = await ctx.db.insert("orders", {
      orderNumber: `__TEST-O-ARC-${tag}`,
      status: "gotowe",
      clientName: "Klient Zlecenie Archiwum",
      valueNetto: 500,
      valueVat: 115,
      valueBrutto: 615,
      vatRate: 23,
      items: [],
      requiresPaintShop: false,
      createdAt: now,
      archived: true,
    });

    try {
      // 1. Weryfikacja indeksu by_requires_paint_shop na orders
      const paintOrders = await ctx.db
        .query("orders")
        .withIndex("by_requires_paint_shop", (q) => q.eq("requiresPaintShop", true))
        .collect();
      if (!paintOrders.some((o) => o._id === paintOrderId)) {
        throw new Error("Indeks by_requires_paint_shop nie zwrócił zlecenia wymagającego lakierni.");
      }
      if (paintOrders.some((o) => o._id === archivedOrderId)) {
        throw new Error("Indeks by_requires_paint_shop zwrócił zlecenie z requiresPaintShop=false.");
      }

      // 2. Weryfikacja indeksu by_archived na orders
      const archivedOrders = await ctx.db
        .query("orders")
        .withIndex("by_archived", (q) => q.eq("archived", true))
        .collect();
      if (!archivedOrders.some((o) => o._id === archivedOrderId)) {
        throw new Error("Indeks by_archived na orders nie zwrócił zarchiwizowanego zlecenia.");
      }
      if (archivedOrders.some((o) => o._id === paintOrderId)) {
        throw new Error("Indeks by_archived na orders zwrócił aktywne zlecenie.");
      }

      // 3. Weryfikacja indeksu by_archived na quotes
      const archivedQuotes = await ctx.db
        .query("quotes")
        .withIndex("by_archived", (q) => q.eq("archived", true))
        .collect();
      if (!archivedQuotes.some((q) => q._id === archivedQuoteId)) {
        throw new Error("Indeks by_archived na quotes nie zwrócił zarchiwizowanej wyceny.");
      }
      if (archivedQuotes.some((q) => q._id === activeQuoteId)) {
        throw new Error("Indeks by_archived na quotes zwrócił aktywną wycenę.");
      }

      return { ok: true };
    } finally {
      await ctx.db.delete(activeQuoteId);
      await ctx.db.delete(archivedQuoteId);
      await ctx.db.delete(paintOrderId);
      await ctx.db.delete(archivedOrderId);
    }
  },
});

export const verify = internalAction({
  args: {},
  handler: async (ctx): Promise<{ ok: boolean }> => {
    const tag = `${Date.now()}`;
    return await ctx.runMutation(
      internal.testing_perf_projections._runPerfProjectionsTest,
      { tag },
    );
  },
});
