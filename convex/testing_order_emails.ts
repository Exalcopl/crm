import { mutation } from "./_generated/server";
import {
  addItemCore,
  createManualCore,
  removeCore,
  updateExpectedPickupDateCore,
} from "./orderMaterialOrders";
import {
  applyAiExtractionCore,
  buildThreadTokenForMaterialOrder,
  ingestInboundEmailCore,
  recordOutboundEmailCore,
  resolveSupplierForMaterialOrder,
} from "./orderEmailsDb";

export const verifyOrderEmailsFlow = mutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const supplierName = `TEST Dostawca Mail ${now}`;
    const testNip = `999${String(now).slice(-7)}`;

    const supplierId = await ctx.db.insert("suppliers", {
      nip: testNip,
      nipNormalized: testNip,
      name: supplierName,
      email: "biuro-test@dostawca.pl",
      orderEmail: "zamowienia-test@dostawca.pl",
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const orderId = await ctx.db.insert("orders", {
      orderNumber: `TEST-MAIL-${now}`,
      status: "nowe",
      projectType: ["Stolarka aluminiowa"],
      customLabel: "Inwestycja Testowa Mail",
      valueNetto: 2000,
      valueVat: 460,
      valueBrutto: 2460,
      vatRate: 23,
      items: [],
      clientName: "Klient Testowy Mail",
      createdAt: now,
    });

    try {
      // 1. Utwórz zamówienie ręczne -> createManualCore automatycznie powiąże supplierId po nazwie
      const matOrderId = await createManualCore(
        ctx,
        {
          orderId,
          materialName: "Profile aluminiowe",
          supplierName,
          expectedPickupDate: "2026-12-28",
        },
        null
      );

      await addItemCore(ctx, {
        id: matOrderId,
        materialSku: "PE50",
        description: "Profil ościeżnicy PE50",
        unit: "mb.",
        quantity: 12,
        pricePerUnit: 40,
        priceTotal: 480,
      });

      const matOrder1 = await ctx.db.get(matOrderId);
      if (!matOrder1 || matOrder1.supplierId !== supplierId) {
        throw new Error("createManualCore nie powiązał automatycznie supplierId po nazwie dostawcy.");
      }

      // 2. Rozwiązanie adresu orderEmail dostawcy
      const resolved = await resolveSupplierForMaterialOrder(ctx, matOrder1);
      if (resolved.orderEmail !== "zamowienia-test@dostawca.pl") {
        throw new Error(`Oczekiwano orderEmail='zamowienia-test@dostawca.pl', otrzymano '${resolved.orderEmail}'`);
      }

      // 3. Zapis wychodzącego maila i ustawienie statusu 'zamowione'
      const threadToken = buildThreadTokenForMaterialOrder(matOrderId);
      const outMsgId = `<mo-${String(matOrderId)}-${now}@exalco.pl>`;
      await recordOutboundEmailCore(ctx, {
        materialOrderId: matOrderId,
        from: "zamowienia@exalco.pl",
        to: [resolved.orderEmail],
        subject: `Zamówienie TEST-MAIL [${threadToken}]`,
        textBody: "Prosimy o realizację zamówienia.",
        messageId: outMsgId,
        status: "sent",
        sentByName: "Jan Testowy",
        markAsOrdered: true,
        threadToken,
        supplierId,
        sentAt: now,
      });

      const matOrder2 = await ctx.db.get(matOrderId);
      if (
        !matOrder2 ||
        matOrder2.orderStatus !== "zamowione" ||
        matOrder2.emailThreadToken !== threadToken ||
        matOrder2.emailsCount !== 1
      ) {
        throw new Error(`Nieprawidłowy stan zamówienia po wysyłce: ${JSON.stringify(matOrder2)}`);
      }

      // 4. Przychodząca odpowiedź dostawcy parowana po In-Reply-To
      const reply1 = await ingestInboundEmailCore(ctx, {
        messageId: `<reply-1-${now}@dostawca.pl>`,
        inReplyTo: outMsgId,
        references: [outMsgId],
        imapUid: 900001 + (now % 10000),
        from: "zamowienia-test@dostawca.pl",
        to: ["zamowienia@exalco.pl"],
        subject: `Re: Zamówienie TEST-MAIL [${threadToken}]`,
        textBody: "Potwierdzamy odbiór na 28.12.2026.",
        sentAt: now + 1000,
      });
      if (!reply1.matched || reply1.duplicate || reply1.materialOrderId !== matOrderId) {
        throw new Error(`Odpowiedź 1 nie została poprawnie sparowana: ${JSON.stringify(reply1)}`);
      }

      // 5. Przychodząca odpowiedź parowana po tokenie w temacie (bez In-Reply-To)
      const reply2 = await ingestInboundEmailCore(ctx, {
        messageId: `<reply-2-${now}@dostawca.pl>`,
        imapUid: 910002 + (now % 10000),
        from: "handlowiec@dostawca.pl",
        to: ["zamowienia@exalco.pl"],
        subject: `Aktualizacja dostawy [${threadToken}]`,
        textBody: "Przesyłamy fakturę proforma w załączniku.",
        sentAt: now + 2000,
      });
      if (!reply2.matched || reply2.duplicate || reply2.materialOrderId !== matOrderId) {
        throw new Error(`Odpowiedź 2 (po tokenie) nie została sparowana: ${JSON.stringify(reply2)}`);
      }

      // 6. Deduplikacja po messageId
      const dup = await ingestInboundEmailCore(ctx, {
        messageId: `<reply-1-${now}@dostawca.pl>`,
        from: "zamowienia-test@dostawca.pl",
        to: ["zamowienia@exalco.pl"],
        subject: "Dup",
        textBody: "Dup",
        sentAt: now + 3000,
      });
      if (!dup.duplicate) {
        throw new Error("Duplikat messageId nie został odrzucony.");
      }

      const matOrder3 = await ctx.db.get(matOrderId);
      if (!matOrder3 || matOrder3.emailsCount !== 3 || matOrder3.unreadRepliesCount !== 2) {
        throw new Error(
          `Nieprawidłowe liczniki wątku: emailsCount=${matOrder3?.emailsCount}, unreadRepliesCount=${matOrder3?.unreadRepliesCount}`
        );
      }

      // 6b. Analiza AI bez potwierdzenia -> status pozostaje 'zamowione', brak daty od dostawcy
      if (!reply2.emailId || !reply1.emailId) {
        throw new Error("Brak emailId dla odpowiedzi testowych.");
      }
      const nonConfRes = await applyAiExtractionCore(ctx, {
        emailId: reply2.emailId,
        confirmed: false,
        pickupDate: null,
        confidence: "high",
        summary: "Wysłano tylko fakturę proforma bez potwierdzenia terminu.",
        provider: "test",
      });
      const afterNonConf = await ctx.db.get(matOrderId);
      if (
        nonConfRes.statusUpdated ||
        nonConfRes.dateUpdated ||
        afterNonConf?.orderStatus !== "zamowione"
      ) {
        throw new Error("Niepotwierdzająca odpowiedź nie powinna zmieniać statusu na 'potwierdzone'.");
      }

      // 6c. Analiza AI z potwierdzeniem + datą odbioru -> status 'potwierdzone' i data z adnotacją 'supplier_email'
      const confRes = await applyAiExtractionCore(ctx, {
        emailId: reply1.emailId,
        confirmed: true,
        pickupDate: "2027-01-14",
        confidence: "high",
        summary: "Dostawca potwierdził przyjęcie zamówienia z odbiorem 14.01.2027.",
        provider: "test",
      });
      const afterConf = await ctx.db.get(matOrderId);
      const email1Doc = await ctx.db.get(reply1.emailId);
      if (
        !confRes.statusUpdated ||
        !confRes.dateUpdated ||
        afterConf?.orderStatus !== "potwierdzone" ||
        afterConf?.expectedPickupDate !== "2027-01-14" ||
        afterConf?.expectedPickupDateSource !== "supplier_email" ||
        !afterConf?.expectedPickupDateNote?.includes("zamowienia-test@dostawca.pl") ||
        !email1Doc?.aiExtraction?.confirmed ||
        email1Doc.aiExtraction.pickupDate !== "2027-01-14"
      ) {
        throw new Error(`Analiza AI nie zaktualizowała poprawnie zamówienia: ${JSON.stringify(afterConf)}`);
      }

      // 6d. Ręczna zmiana daty nadpisuje źródło z 'supplier_email' na 'manual'
      await updateExpectedPickupDateCore(
        ctx,
        { id: matOrderId, expectedPickupDate: "2027-01-20" },
        null
      );
      const afterManualDate = await ctx.db.get(matOrderId);
      if (
        afterManualDate?.expectedPickupDate !== "2027-01-20" ||
        afterManualDate?.expectedPickupDateSource !== "manual" ||
        afterManualDate?.expectedPickupDateNote !== undefined
      ) {
        throw new Error("Ręczna zmiana daty nie zaktualizowała expectedPickupDateSource na 'manual'.");
      }

      // 7. Kaskadowe usunięcie wiadomości przy usunięciu zamówienia
      await removeCore(ctx, { id: matOrderId });
      const leftEmails = await ctx.db
        .query("materialOrderEmails")
        .withIndex("by_materialOrder", (q) => q.eq("materialOrderId", matOrderId))
        .collect();
      if (leftEmails.length !== 0) {
        throw new Error("removeCore nie usunął powiązanych rekordów materialOrderEmails.");
      }

      return {
        ok: true,
        threadToken,
        emailsVerified: 3,
        unreadCountVerified: 2,
        dedupVerified: true,
        cascadeDeleteVerified: true,
      };
    } finally {
      const matOrders = await ctx.db
        .query("orderMaterialOrders")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const mo of matOrders) {
        await removeCore(ctx, { id: mo._id });
      }
      const acts = await ctx.db
        .query("orderActivity")
        .withIndex("by_order", (q) => q.eq("orderId", orderId))
        .collect();
      for (const a of acts) await ctx.db.delete(a._id);

      const notifs = await ctx.db
        .query("notifications")
        .withIndex("by_type", (q) => q.eq("type", "supplier_email_reply"))
        .collect();
      for (const n of notifs) {
        if (n.link === `/admin/zlecenia/${orderId}`) {
          await ctx.db.delete(n._id);
        }
      }

      await ctx.db.delete(orderId);
      await ctx.db.delete(supplierId);
    }
  },
});
