import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  saveShareSettingsCore,
  regenerateShareTokenCore,
  getPublicMetaCore,
  authenticateClientGanttCore,
  getClientScheduleCore,
} from "./clientGantt";

export const _runClientGanttTest = internalMutation({
  args: { tag: v.string() },
  handler: async (ctx, { tag }) => {
    const now = Date.now();
    const clientId = await ctx.db.insert("clients", {
      name: `Klient Testowy Gantt ${tag}`,
      nameNormalized: `klient testowy gantt ${tag}`,
      createdAt: now,
    });

    const otherClientId = await ctx.db.insert("clients", {
      name: `Inny Klient ${tag}`,
      nameNormalized: `inny klient ${tag}`,
      createdAt: now,
    });

    const createdOrderIds: Id<"orders">[] = [];
    const insertOrder = async (overrides: Partial<Omit<Doc<"orders">, "_id" | "_creationTime">>) => {
      const id = await ctx.db.insert("orders", {
        orderNumber: `TEST-CG-${tag}-${createdOrderIds.length + 1}`,
        clientId,
        clientName: `Klient Testowy Gantt ${tag}`,
        valueNetto: 12345,
        valueVat: 2839,
        valueBrutto: 15184,
        vatRate: 23,
        items: [],
        notes: "Wewnętrzna poufna notatka",
        status: "produkcja",
        createdAt: now,
        ...overrides,
      });
      createdOrderIds.push(id);
      return id;
    };

    try {
      const visibleOrderId = await insertOrder({
        customLabel: "Okno Testowe",
        kompletacjaStartDate: "2026-12-08",
        kompletacjaEndDate: "2026-12-09",
        productionStartDate: "2026-12-10",
        productionEndDate: "2026-12-14",
        readyForReleaseStartDate: "2026-12-15",
        readyForReleaseEndDate: "2026-12-16",
        deliveryDate: "2026-12-17",
        assemblyStartDate: "2026-12-18",
        assemblyEndDate: "2026-12-20",
      });
      await insertOrder({ status: "nowe", productionStartDate: "2026-12-11", productionEndDate: "2026-12-12" });
      await insertOrder({ hideInGantt: true, productionStartDate: "2026-12-11", productionEndDate: "2026-12-12" });
      await insertOrder({ archived: true, productionStartDate: "2026-12-11", productionEndDate: "2026-12-12" });
      await insertOrder({
        clientId: otherClientId,
        clientName: `Inny Klient ${tag}`,
        productionStartDate: "2026-12-11",
        productionEndDate: "2026-12-12",
      });

      // 1. Save share settings with password and enabled = true
      const settings = await saveShareSettingsCore(ctx, {
        clientId,
        enabled: true,
        password: "tajneHaslo123",
      });
      if (!settings.enabled || !settings.hasPassword || !settings.token) {
        throw new Error("Nie zapisano ustawień udostępniania harmonogramu.");
      }

      // 2. Public meta should report ready
      const meta = await getPublicMetaCore(ctx, settings.token);
      if (meta.status !== "ready" || meta.clientName !== `Klient Testowy Gantt ${tag}`) {
        throw new Error(`Nieprawidłowe getPublicMetaCore: ${JSON.stringify(meta)}`);
      }

      // 3. Wrong password must fail
      const badAuth = await authenticateClientGanttCore(ctx, {
        shareToken: settings.token,
        password: "zle",
      });
      if (badAuth.ok) {
        throw new Error("Błędne hasło zostało zaakceptowane.");
      }

      // 4. Correct password creates valid session
      const goodAuth = await authenticateClientGanttCore(ctx, {
        shareToken: settings.token,
        password: "tajneHaslo123",
      });
      if (!goodAuth.ok || !goodAuth.sessionToken) {
        throw new Error("Poprawne hasło nie utworzyło sesji.");
      }

      // 5. Schedule returns only visibleOrderId and strips internal fields
      const schedule = await getClientScheduleCore(ctx, {
        shareToken: settings.token,
        sessionToken: goodAuth.sessionToken,
      });
      if (!schedule.authorized || schedule.orders.length !== 1 || schedule.orders[0]._id !== visibleOrderId) {
        throw new Error(`Nieprawidłowa lista zleceń w getClientScheduleCore: ${JSON.stringify(schedule)}`);
      }
      const returnedOrder = schedule.orders[0] as Record<string, unknown>;
      if ("valueNetto" in returnedOrder || "notes" in returnedOrder) {
        throw new Error("Wyciekły pola wewnętrzne (valueNetto/notes) w publicznym widoku klienta.");
      }

      // 5b. Restrict visibleStages to ["production", "delivery"] -> other stage dates must be stripped
      await saveShareSettingsCore(ctx, {
        clientId,
        enabled: true,
        visibleStages: ["production", "delivery"],
      });
      const restrictedSchedule = await getClientScheduleCore(ctx, {
        shareToken: settings.token,
        sessionToken: goodAuth.sessionToken,
      });
      if (!restrictedSchedule.authorized || restrictedSchedule.visibleStages.length !== 2) {
        throw new Error(`Nieprawidłowe visibleStages: ${JSON.stringify(restrictedSchedule)}`);
      }
      const restrictedOrder = restrictedSchedule.orders[0];
      if (
        restrictedOrder.productionStartDate !== "2026-12-10" ||
        restrictedOrder.deliveryDate !== "2026-12-17" ||
        restrictedOrder.kompletacjaStartDate !== undefined ||
        restrictedOrder.readyForReleaseStartDate !== undefined ||
        restrictedOrder.assemblyStartDate !== undefined
      ) {
        throw new Error(`Ukryte etapy wyciekły w getClientScheduleCore: ${JSON.stringify(restrictedOrder)}`);
      }

      // 6. Regenerating token invalidates old token & old session
      const regen = await regenerateShareTokenCore(ctx, clientId);
      if (regen.token === settings.token) {
        throw new Error("Regeneracja nie zmieniła tokena.");
      }
      const afterRegenOld = await getClientScheduleCore(ctx, {
        shareToken: settings.token,
        sessionToken: goodAuth.sessionToken,
      });
      if (afterRegenOld.authorized) {
        throw new Error("Stary link/sesja nadal działa po regeneracji tokena.");
      }

      // 7. Re-auth on new token, then disable access -> must invalidate session
      const auth2 = await authenticateClientGanttCore(ctx, {
        shareToken: regen.token,
        password: "tajneHaslo123",
      });
      if (!auth2.ok) {
        throw new Error("Nie udało się zalogować na nowy token.");
      }
      await saveShareSettingsCore(ctx, { clientId, enabled: false });
      const afterDisable = await getClientScheduleCore(ctx, {
        shareToken: regen.token,
        sessionToken: auth2.sessionToken,
      });
      if (afterDisable.authorized) {
        throw new Error("Dostęp nadal działa po wyłączeniu udostępniania.");
      }

      return { ok: true };
    } finally {
      const sessions = await ctx.db
        .query("clientGanttSessions")
        .withIndex("by_client", (q) => q.eq("clientId", clientId))
        .collect();
      await Promise.all(sessions.map((s) => ctx.db.delete(s._id)));
      await Promise.all(createdOrderIds.map((id) => ctx.db.delete(id)));
      await ctx.db.delete(clientId);
      await ctx.db.delete(otherClientId);
    }
  },
});

export const runVerification = internalAction({
  args: {},
  handler: async (ctx): Promise<{ ok: boolean; verified: { clientGanttPortal: boolean } }> => {
    await ctx.runMutation(internal.testing_client_gantt._runClientGanttTest, {
      tag: String(Date.now()),
    });
    return { ok: true, verified: { clientGanttPortal: true } };
  },
});
