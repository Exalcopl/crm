import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { deleteDocumentCore } from "./_lib/wmsCore";
import {
  createDraftPzFromEmailCore,
  getPzImapSyncStateCore,
  PZ_IMAP_SYNC_KEY,
  recordSkippedOrFailedPzEmailCore,
  savePzImapSyncStateCore,
} from "./pzEmailsDb";
import {
  applyMappingToCsv,
  matchPresetSchema,
  parseCsvRaw,
} from "./_lib/csvPzParser";

/**
 * Automatyczny test weryfikacyjny integracji skrzynki wz@exalco.pl -> szkic PZ.
 * Uruchomienie:
 *   npx convex run --push testing_pz_emails:runPzEmailsTest
 */
export const runPzEmailsTest = internalMutation({
  args: {},
  handler: async (ctx) => {
    const checks: string[] = [];
    const assert = (cond: unknown, msg: string) => {
      if (!cond) throw new Error(`ASERCJA NIEUDANA: ${msg}`);
      checks.push(msg);
    };

    const now = Date.now();
    const tag = `TEST-PZ-EMAIL-${now}`;
    const year = new Date(now).getFullYear();
    const counterKey = `PZ/${year}`;

    const counterBefore = await ctx.db
      .query("wms_counters")
      .withIndex("by_key", (q) => q.eq("key", counterKey))
      .unique();
    const prevCounterVal = counterBefore ? counterBefore.value : null;

    const prevSyncSetting = await ctx.db
      .query("systemSettings")
      .withIndex("by_key", (q) => q.eq("key", PZ_IMAP_SYNC_KEY))
      .first();
    const prevSyncVal = prevSyncSetting?.value;

    const userId = await ctx.db.insert("users", { name: tag });
    const createdEmailIds: Id<"pzInboxEmails">[] = [];
    const createdPzIds: Id<"wms_documents">[] = [];

    try {
      // 1. Zapis i odczyt kursora IMAP
      await savePzImapSyncStateCore(ctx, {
        lastUid: 1234,
        uidValidity: 9988,
        lastSyncedAt: now,
      });
      const loadedState = await getPzImapSyncStateCore(ctx);
      assert(
        loadedState?.lastUid === 1234 && loadedState?.uidValidity === 9988,
        "Kursor IMAP (pz_mail_imap_state) zapisuje się i odczytuje poprawnie",
      );

      // 2. Zapis wiadomości pominiętej (nie-PZ)
      const skippedRes = await recordSkippedOrFailedPzEmailCore(ctx, {
        messageId: `<skip-${now}@test.local>`,
        imapUid: 900001,
        from: "biuro@example.com",
        to: ["wz@exalco.pl"],
        subject: "Pytanie o wycenę",
        textBody: "Proszę o ofertę cenową na profile aluminiowe.",
        sentAt: now,
        status: "skipped",
        aiAnalysis: {
          isPz: false,
          confidence: "high",
          documentType: "OTHER",
          reason: "Zapytanie ofertowe bez dokumentu WZ ani dostawy.",
          provider: "test",
          analyzedAt: now,
        },
      });
      createdEmailIds.push(skippedRes.emailId);
      assert(!skippedRes.duplicate, "Nowa wiadomość nie-PZ zapisana jako skipped");

      const skippedDup = await recordSkippedOrFailedPzEmailCore(ctx, {
        messageId: `<skip-${now}@test.local>`,
        imapUid: 900001,
        from: "biuro@example.com",
        to: ["wz@exalco.pl"],
        subject: "Pytanie o wycenę",
        textBody: "Duplikat",
        sentAt: now,
        status: "skipped",
      });
      assert(skippedDup.duplicate, "Deduplikacja po messageId blokuje powtórny zapis skipped");

      // 3. Współdzielony parser CSV (preset Pilkington)
      const sampleCsv = [
        "Nr zam. wg odb.;Nr zam. wg dost.;Pozycja;Szer;Wys;M2;Kg;Szt;Opis;KOD SZYBY;Kod;S",
        "ZL/2026/001;5340269;1;850;1800;1,53;38,2;2;PLTHXN4/RCCZ16GASAR/PLC4;SSCC-TEST-1;SKU-1;2026-12-15",
      ].join("\n");
      const rawCsv = parseCsvRaw(sampleCsv);
      const preset = matchPresetSchema(rawCsv.headers);
      assert(preset !== null, "Współdzielony csvPzParser rozpoznaje preset Pilkington na backendzie");
      const parsedCsv = applyMappingToCsv(rawCsv.headers, rawCsv.rows, preset!);
      assert(
        parsedCsv.lines.length === 1 &&
          parsedCsv.lines[0]?.widthMm === 850 &&
          parsedCsv.lines[0]?.heightMm === 1800 &&
          parsedCsv.lines[0]?.quantityPieces === 2,
        "Współdzielony csvPzParser poprawnie parsuje wiersze CSV na backendzie",
      );

      // 4. Utworzenie szkicu PZ z maila (z pozycjami i bez podanego dostawcy)
      const draftRes = await createDraftPzFromEmailCore(ctx, {
        triggeredByUserId: userId,
        messageId: `<pz-csv-${now}@test.local>`,
        imapUid: 900002,
        from: "wysylki@huta-test.pl",
        to: ["wz@exalco.pl"],
        subject: "WZ/2026/9912 — dostawa szyb",
        textBody: "W załączniku specyfikacja dostawy.",
        sentAt: now,
        externalDocNumber: "WZ/2026/9912",
        aiAnalysis: {
          isPz: true,
          confidence: "high",
          documentType: "WZ",
          reason: "Specyfikacja dostawy szyb w załączniku CSV.",
          externalDocNumber: "WZ/2026/9912",
          provider: "test",
          analyzedAt: now,
        },
        lines: parsedCsv.lines.map((l) => ({
          quantityPieces: l.quantityPieces,
          widthMm: l.widthMm,
          heightMm: l.heightMm,
          thicknessMm: l.thicknessMm,
          weightKg: l.weightKg,
          ssccCode: l.ssccCode,
          externalCode: l.externalCode,
          note: l.note,
          matchConfidence: "UNMATCHED" as const,
        })),
      });
      createdEmailIds.push(draftRes.emailId);
      if (draftRes.pzDocumentId) createdPzIds.push(draftRes.pzDocumentId);

      assert(
        !draftRes.duplicate && Boolean(draftRes.pzDocumentId),
        "createDraftPzFromEmailCore tworzy szkic PZ i wpis w pzInboxEmails",
      );

      const pzDoc = await ctx.db.get(draftRes.pzDocumentId!);
      assert(
        pzDoc !== null &&
          pzDoc.type === "PZ" &&
          pzDoc.status === "DRAFT" &&
          pzDoc.externalDocNumber === "WZ/2026/9912" &&
          pzDoc.supplier === undefined,
        "Utworzony dokument PZ ma status DRAFT, poprawny numer WZ i brak sztucznego dostawcy",
      );

      const pzLines = await ctx.db
        .query("wms_document_lines")
        .withIndex("by_document", (q) => q.eq("documentId", draftRes.pzDocumentId!))
        .collect();
      assert(
        pzLines.length === 1 && pzLines[0]?.quantityPieces === 2 && pzLines[0]?.widthMm === 850,
        "Szkic PZ zawiera poprawnie zapisane linie pozycji",
      );

      // 5. Deduplikacja maila PZ (nie tworzy drugiego szkicu)
      const draftDup = await createDraftPzFromEmailCore(ctx, {
        triggeredByUserId: userId,
        messageId: `<pz-csv-${now}@test.local>`,
        imapUid: 900002,
        from: "wysylki@huta-test.pl",
        to: ["wz@exalco.pl"],
        subject: "WZ/2026/9912 — dostawa szyb",
        textBody: "Duplikat",
        sentAt: now,
        aiAnalysis: {
          isPz: true,
          confidence: "high",
          documentType: "WZ",
          reason: "Duplikat",
          provider: "test",
          analyzedAt: now,
        },
        lines: [],
      });
      assert(
        draftDup.duplicate && draftDup.pzDocumentId === draftRes.pzDocumentId,
        "Deduplikacja po messageId zwraca istniejący szkic PZ bez tworzenia duplikatu",
      );

      // 6. Pusty szkic PZ (np. nieczytelny skan PDF WZ bez odczytanych linii)
      const emptyDraftRes = await createDraftPzFromEmailCore(ctx, {
        triggeredByUserId: userId,
        messageId: `<pz-scan-${now}@test.local>`,
        imapUid: 900003,
        from: "dostawca@example.pl",
        to: ["wz@exalco.pl"],
        subject: "Skan WZ 44/2026",
        textBody: "Przesyłam skan WZ.",
        sentAt: now,
        supplier: "Aluprof",
        externalDocNumber: "WZ 44/2026",
        aiAnalysis: {
          isPz: true,
          confidence: "medium",
          documentType: "WZ",
          reason: "Załączony skan dokumentu WZ (wymaga ręcznego uzupełnienia pozycji).",
          supplier: "Aluprof",
          externalDocNumber: "WZ 44/2026",
          provider: "test",
          analyzedAt: now,
        },
        lines: [],
      });
      createdEmailIds.push(emptyDraftRes.emailId);
      if (emptyDraftRes.pzDocumentId) createdPzIds.push(emptyDraftRes.pzDocumentId);

      const emptyPzDoc = await ctx.db.get(emptyDraftRes.pzDocumentId!);
      assert(
        emptyPzDoc !== null &&
          emptyPzDoc.status === "DRAFT" &&
          Boolean(emptyPzDoc.notes?.includes("Wymaga ręcznego uzupełnienia pozycji")),
        "Skan WZ z 0 liniami tworzy szkic PZ z adnotacją o ręcznym uzupełnieniu",
      );

      return { ok: true, checks };
    } finally {
      for (const pzId of createdPzIds) {
        try {
          await deleteDocumentCore(ctx, pzId);
        } catch {
          // ignore
        }
      }
      for (const emailId of createdEmailIds) {
        await ctx.db.delete(emailId).catch(() => {});
      }
      await ctx.db.delete(userId).catch(() => {});

      const syncAfter = await ctx.db
        .query("systemSettings")
        .withIndex("by_key", (q) => q.eq("key", PZ_IMAP_SYNC_KEY))
        .first();
      if (syncAfter) {
        if (prevSyncVal === undefined) await ctx.db.delete(syncAfter._id);
        else await ctx.db.patch(syncAfter._id, { value: prevSyncVal });
      }

      const counterAfter = await ctx.db
        .query("wms_counters")
        .withIndex("by_key", (q) => q.eq("key", counterKey))
        .unique();
      if (counterAfter) {
        if (prevCounterVal === null) await ctx.db.delete(counterAfter._id);
        else await ctx.db.patch(counterAfter._id, { value: prevCounterVal });
      }
    }
  },
});
