import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { acceptPartnerOrderCore, updateOrderStatusCore } from "./orders";
import {
  needsPartnerAcceptance,
  PARTNER_ACCEPTANCE_REQUIRED_ERROR,
} from "./_lib/partnerAcceptance";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`TEST FAILED: ${message}`);
  }
}

export const runPartnerAcceptanceTests = internalMutation({
  args: {},
  handler: async (ctx) => {
    const users = await ctx.db.query("users").collect();
    const actor = users.find((u) => (u.isActive ?? true)) ?? users[0];
    if (!actor) throw new Error("Brak użytkownika w bazie do uruchomienia testu.");

    const now = Date.now();
    const cleanupIds: {
      clientId?: Id<"clients">;
      partnerId?: Id<"partners">;
      partnerOrderId?: Id<"orders">;
      regularOrderId?: Id<"orders">;
    } = {};

    try {
      // 1. Utwórz tymczasowego klienta + partnera testowego (bez webhookUrl, żeby nie wysyłać HTTP)
      const clientId = await ctx.db.insert("clients", {
        name: "Test Partner Acceptance Client",
        nameNormalized: "test partner acceptance client",
        createdAt: now,
      });
      cleanupIds.clientId = clientId;

      const partnerId = await ctx.db.insert("partners", {
        name: "Test Partner Acceptance",
        apiKeyHash: `test-hash-${now}`,
        apiKeyPrefix: "pk_test_",
        clientId,
        clientName: "Test Partner Acceptance Client",
        projectType: ["Stolarka aluminiowa"],
        margin: 10,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
      cleanupIds.partnerId = partnerId;

      // 2. Zlecenie od partnera w statusie "nowe" (bez akceptacji)
      const partnerOrderId = await ctx.db.insert("orders", {
        orderNumber: `TEST-PARTNER-${now}`,
        status: "nowe",
        clientId,
        partnerId,
        projectType: ["Stolarka aluminiowa"],
        valueNetto: 10000,
        valueVat: 2300,
        valueBrutto: 12300,
        vatRate: 23,
        items: [
          {
            lp: 1,
            description: "Konstrukcja testowa",
            quantity: 1,
            unit: "kpl.",
            priceNetto: 10000,
            valueNetto: 10000,
          },
        ],
        clientName: "Test Partner Acceptance Client",
        createdAt: now,
      });
      cleanupIds.partnerOrderId = partnerOrderId;

      // 3. Zwykłe zlecenie (bez partnerId) w statusie "nowe"
      const regularOrderId = await ctx.db.insert("orders", {
        orderNumber: `TEST-REGULAR-${now}`,
        status: "nowe",
        clientId,
        projectType: ["Stolarka aluminiowa"],
        valueNetto: 5000,
        valueVat: 1150,
        valueBrutto: 6150,
        vatRate: 23,
        items: [],
        clientName: "Test Partner Acceptance Client",
        createdAt: now,
      });
      cleanupIds.regularOrderId = regularOrderId;

      const partnerOrderBefore = await ctx.db.get(partnerOrderId);
      const regularOrderBefore = await ctx.db.get(regularOrderId);
      assert(partnerOrderBefore !== null, "Zlecenie partnerskie nie zostało zapisane");
      assert(regularOrderBefore !== null, "Zwykłe zlecenie nie zostało zapisane");

      assert(
        needsPartnerAcceptance(partnerOrderBefore) === true,
        "Nowe zlecenie partnerskie musi wymagać akceptacji",
      );
      assert(
        needsPartnerAcceptance(regularOrderBefore) === false,
        "Zwykłe zlecenie (bez partnerId) nie może wymagać akceptacji",
      );

      // 4. Próba przeniesienia niezaakceptowanego zlecenia partnerskiego -> MUSI zostać zablokowana
      let blockedError: string | null = null;
      try {
        await updateOrderStatusCore(
          ctx,
          { id: partnerOrderId, status: "kompletacja" },
          actor._id,
        );
      } catch (err) {
        blockedError = err instanceof Error ? err.message : String(err);
      }
      assert(
        blockedError === PARTNER_ACCEPTANCE_REQUIRED_ERROR,
        `Oczekiwano blokady zmiany statusu niezaakceptowanego zlecenia partnerskiego, otrzymano: ${blockedError}`,
      );

      const stillNowe = await ctx.db.get(partnerOrderId);
      assert(stillNowe?.status === "nowe", "Status po zablokowanej próbie nadal musi wynosić nowe");

      // 5. Zwykłe zlecenie (bez partnerId) daje się swobodnie przenieść bez akceptacji
      await updateOrderStatusCore(
        ctx,
        { id: regularOrderId, status: "kompletacja" },
        actor._id,
      );
      const regularMoved = await ctx.db.get(regularOrderId);
      assert(
        regularMoved?.status === "kompletacja",
        "Zwykłe zlecenie powinno przenieść się do kompletacja bez akceptacji",
      );

      // 6. Wywołanie acceptPartnerOrderCore na zwykłym zleceniu -> odrzucone
      let nonPartnerAcceptErr: string | null = null;
      try {
        await acceptPartnerOrderCore(ctx, regularOrderId, actor._id);
      } catch (err) {
        nonPartnerAcceptErr = err instanceof Error ? err.message : String(err);
      }
      assert(
        Boolean(nonPartnerAcceptErr),
        "Akceptacja zwykłego zlecenia (bez partnerId) powinna zostać odrzucona",
      );

      // 7. Akceptacja zlecenia partnerskiego -> zapisuje acceptanceDate + partnerAcceptedAt, zostaje w "nowe"
      const acceptResult = await acceptPartnerOrderCore(ctx, partnerOrderId, actor._id);
      assert(Boolean(acceptResult.acceptanceDate), "Brak acceptanceDate po akceptacji");
      assert(typeof acceptResult.partnerAcceptedAt === "number", "Brak partnerAcceptedAt po akceptacji");

      const partnerOrderAccepted = await ctx.db.get(partnerOrderId);
      assert(partnerOrderAccepted !== null, "Zlecenie partnerskie zniknęło");
      assert(
        partnerOrderAccepted.status === "nowe",
        `Po akceptacji zlecenie powinno pozostać w statusie nowe, jest: ${partnerOrderAccepted.status}`,
      );
      assert(
        partnerOrderAccepted.acceptanceDate === acceptResult.acceptanceDate,
        "acceptanceDate nie zostało zapisane w bazie",
      );
      assert(
        partnerOrderAccepted.partnerAcceptedBy === actor._id,
        "partnerAcceptedBy nie zostało zapisane w bazie",
      );
      assert(
        needsPartnerAcceptance(partnerOrderAccepted) === false,
        "Po akceptacji needsPartnerAcceptance musi zwracać false",
      );

      // Sprawdź log aktywności
      const activities = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", partnerOrderId))
        .collect();
      assert(
        activities.some((a) => a.type === "order_partner_accepted"),
        "Brak wpisu order_partner_accepted w orderActivity",
      );

      // 8. Ponowna akceptacja tego samego zlecenia -> odrzucona
      let duplicateAcceptErr: string | null = null;
      try {
        await acceptPartnerOrderCore(ctx, partnerOrderId, actor._id);
      } catch (err) {
        duplicateAcceptErr = err instanceof Error ? err.message : String(err);
      }
      assert(Boolean(duplicateAcceptErr), "Ponowna akceptacja powinna zostać odrzucona");

      // 9. Po akceptacji zlecenie partnerskie można już swobodnie przenieść do "kompletacja"
      await updateOrderStatusCore(
        ctx,
        { id: partnerOrderId, status: "kompletacja" },
        actor._id,
      );
      const partnerOrderMoved = await ctx.db.get(partnerOrderId);
      assert(
        partnerOrderMoved?.status === "kompletacja",
        "Zaakceptowane zlecenie partnerskie powinno dać się przenieść do kompletacja",
      );

      return {
        status: "PASS",
        checksPassed: 9,
        acceptanceDate: acceptResult.acceptanceDate,
      };
    } finally {
      // Sprzątanie danych testowych (nie zostawiamy śmieci w lokalnej bazie)
      for (const oid of [cleanupIds.partnerOrderId, cleanupIds.regularOrderId]) {
        if (!oid) continue;
        const acts = await ctx.db
          .query("orderActivity")
          .withIndex("by_order", (q) => q.eq("orderId", oid))
          .collect();
        for (const a of acts) await ctx.db.delete(a._id);
        await ctx.db.delete(oid);
      }
      if (cleanupIds.partnerId) await ctx.db.delete(cleanupIds.partnerId);
      if (cleanupIds.clientId) await ctx.db.delete(cleanupIds.clientId);
    }
  },
});

export const createUiTestPartnerOrder = internalMutation({
  args: {},
  handler: async (ctx) => {
    const partners = await ctx.db.query("partners").collect();
    let partner = partners.find((p) => p.isActive) ?? partners[0];
    let createdPartner = false;
    let createdClient = false;
    const now = Date.now();

    let clientId = partner?.clientId;
    if (!clientId) {
      clientId = await ctx.db.insert("clients", {
        name: "Partner Demo API Sp. z o.o.",
        nameNormalized: "partner demo api sp. z o.o.",
        createdAt: now,
      });
      createdClient = true;
    }

    if (!partner) {
      const pid = await ctx.db.insert("partners", {
        name: "ADK Partner Demo",
        apiKeyHash: `ui-test-${now}`,
        apiKeyPrefix: "pk_ui_",
        clientId,
        clientName: "Partner Demo API Sp. z o.o.",
        projectType: ["Stolarka aluminiowa"],
        margin: 10,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
      partner = (await ctx.db.get(pid))!;
      createdPartner = true;
    }

    const orderId = await ctx.db.insert("orders", {
      orderNumber: "PA-2612-901",
      customLabel: "Zlecenie partnerskie API — test akceptacji",
      status: "nowe",
      clientId,
      partnerId: partner._id,
      projectType: ["Stolarka aluminiowa"],
      valueNetto: 18500,
      valueVat: 4255,
      valueBrutto: 22755,
      vatRate: 23,
      items: [
        {
          lp: 1,
          description: "Witryny aluminiowe PE78N — zamówienie partnerskie API",
          quantity: 1,
          unit: "kpl.",
          priceNetto: 18500,
          valueNetto: 18500,
        },
      ],
      clientName: partner.clientName || "Partner Demo API Sp. z o.o.",
      createdAt: now,
    });

    return {
      orderId,
      partnerId: createdPartner ? partner._id : null,
      clientId: createdClient ? clientId : null,
    };
  },
});

export const cleanupUiTestPartnerOrder = internalMutation({
  args: {
    orderId: v.id("orders"),
    partnerId: v.optional(v.union(v.id("partners"), v.null())),
    clientId: v.optional(v.union(v.id("clients"), v.null())),
  },
  handler: async (ctx, args) => {
    const acts = await ctx.db
      .query("orderActivity")
      .withIndex("by_order", (q) => q.eq("orderId", args.orderId))
      .collect();
    for (const a of acts) await ctx.db.delete(a._id);
    const order = await ctx.db.get(args.orderId);
    if (order) await ctx.db.delete(args.orderId);
    if (args.partnerId) await ctx.db.delete(args.partnerId);
    if (args.clientId) await ctx.db.delete(args.clientId);
    return { cleaned: true };
  },
});
