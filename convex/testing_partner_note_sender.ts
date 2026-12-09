import { mutation } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { extractPartnerSenderName } from "./_lib/partnerSender";

export const verifyPartnerNoteSender = mutation({
  args: {},
  handler: async (ctx) => {
    const tag = `TEST-PARTNER-SENDER-${Date.now()}`;
    const companyNames = ["ADK", "ADK Okna"];

    // 1. Unit tests for payload extraction helper
    if (
      extractPartnerSenderName({ senderName: "Jan Kowalski" }, null, companyNames) !==
      "Jan Kowalski"
    ) {
      throw new Error("Niepoprawna ekstrakcja z pola senderName.");
    }
    if (
      extractPartnerSenderName({ authorName: "Anna Nowak" }, null, companyNames) !==
      "Anna Nowak"
    ) {
      throw new Error("Niepoprawna ekstrakcja imienia i nazwiska z pola authorName.");
    }
    if (
      extractPartnerSenderName(
        { authorName: "ADK Okna - Piotr Wiśniewski" },
        null,
        companyNames
      ) !== "Piotr Wiśniewski"
    ) {
      throw new Error("Niepoprawne oczyszczenie prefiksu firmy z pola authorName.");
    }
    if (
      extractPartnerSenderName(
        { authorName: "ADK Okna (Katarzyna Zielińska)" },
        null,
        companyNames
      ) !== "Katarzyna Zielińska"
    ) {
      throw new Error("Niepoprawne wyodrębnienie imienia i nazwiska z nawiasu.");
    }
    if (
      extractPartnerSenderName(
        { user: { firstName: "Marek", lastName: "Lewandowski" } },
        null,
        companyNames
      ) !== "Marek Lewandowski"
    ) {
      throw new Error("Niepoprawna ekstrakcja z obiektu user { firstName, lastName }.");
    }
    if (
      extractPartnerSenderName({ authorName: "ADK Okna" }, null, companyNames) !== undefined
    ) {
      throw new Error("Sama nazwa firmy 'ADK Okna' nie powinna być traktowana jako imię i nazwisko usera.");
    }

    // 2. Database integration test: createFromPartnerApi + appendNotesFromPartnerApi
    const now = Date.now();
    const clientId = await ctx.db.insert("clients", {
      name: `ADK Okna ${tag}`,
      nameNormalized: `adk okna ${tag}`.toLowerCase(),
      createdAt: now,
    });

    const partnerId = await ctx.db.insert("partners", {
      name: "ADK",
      apiKeyHash: `hash_${tag}`,
      apiKeyPrefix: "pk_live_test123",
      clientId,
      clientName: "ADK Okna",
      projectType: ["Stolarka aluminiowa"],
      margin: 10,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    let createdOrderId: Id<"orders"> | null = null;

    try {
      const created = await ctx.runMutation(internal.orders.createFromPartnerApi, {
        partnerId,
        clientId,
        clientName: "ADK Okna",
        projectType: ["Stolarka aluminiowa"],
        valueNetto: 10000,
        margin: 10,
        authorName: "ADK Okna",
        partnerUserName: "Jan Kowalski",
        skipSharepoint: true,
        notes: [
          "zaliczka na 7 800 brutto",
          { text: "dopisek od drugiego handlowca", partnerUserName: "Anna Nowak" },
        ],
      });
      createdOrderId = created.orderId;

      const appended = await ctx.runMutation(internal.orders.appendNotesFromPartnerApi, {
        orderIdOrNumber: created.orderNumber,
        notes: "Prośba o potwierdzenie terminu dostawy.",
        authorName: "ADK Okna",
        partnerUserName: "Piotr Wiśniewski",
      });

      if (appended.notes.length !== 3) {
        throw new Error(`Oczekiwano 3 notatek w zleceniu, otrzymano ${appended.notes.length}.`);
      }

      const dbNotes = await ctx.db
        .query("orderNotes")
        .withIndex("by_order", (q) => q.eq("orderId", createdOrderId!))
        .order("asc")
        .collect();

      if (
        dbNotes.length !== 3 ||
        dbNotes[0]!.authorName !== "ADK Okna" ||
        dbNotes[0]!.partnerUserName !== "Jan Kowalski" ||
        dbNotes[0]!.isPartner !== true ||
        dbNotes[1]!.partnerUserName !== "Anna Nowak" ||
        dbNotes[2]!.authorName !== "ADK Okna" ||
        dbNotes[2]!.partnerUserName !== "Piotr Wiśniewski"
      ) {
        throw new Error("Niepoprawny zapis authorName lub partnerUserName w tabeli orderNotes.");
      }

      const activities = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", createdOrderId!))
        .collect();
      if (!activities.some((a) => a.authorName.includes("Piotr Wiśniewski"))) {
        throw new Error("Brak imienia i nazwiska nadawcy w dzienniku aktywności zlecenia.");
      }

      return {
        ok: true,
        message: "Wszystkie asercje zapisu i odczytu partnerUserName przeszły pomyślnie.",
      };
    } finally {
      if (createdOrderId) {
        const oid = createdOrderId;
        const notes = await ctx.db
          .query("orderNotes")
          .withIndex("by_order", (q) => q.eq("orderId", oid))
          .collect();
        for (const n of notes) await ctx.db.delete(n._id);

        const acts = await ctx.db
          .query("orderActivity")
          .withIndex("by_order", (q) => q.eq("orderId", oid))
          .collect();
        for (const a of acts) await ctx.db.delete(a._id);

        const notifs = await ctx.db
          .query("notifications")
          .order("desc")
          .take(20);
        for (const notif of notifs) {
          if (notif.entityId === String(oid)) {
            await ctx.db.delete(notif._id);
          }
        }

        await ctx.db.delete(oid);
      }
      await ctx.db.delete(partnerId);
      await ctx.db.delete(clientId);
    }
  },
});
