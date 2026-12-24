import { internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  upsertFinanceInvoicesCore,
  upsertKsefInvoicesCore,
} from "./financeCore";

/**
 * Automatyczny test weryfikacyjny dla bezpośredniego zapisu i deduplikacji
 * faktur pobranych z KSeF (bez fakturowniaId) w tabeli financeInvoices.
 *
 * Uruchomienie:
 *   npx convex run testing_ksef_direct:runAll
 */
export const runAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    const suffix = Date.now();
    const directKsefId = `8231660000-20261224-${String(suffix).slice(-6)}111111-AA`;
    const fkKsefId = `8231660000-20261224-${String(suffix).slice(-6)}222222-BB`;
    const fkId = 9800000 + (suffix % 100000);
    const createdIds: Id<"financeInvoices">[] = [];

    try {
      // 1. Utwórz fakturę z Fakturowni (z tym samym ksefId co późniejszy import z KSeF)
      await upsertFinanceInvoicesCore(ctx, [
        {
          fakturowniaId: fkId,
          number: `FV/FK/${suffix}`,
          kind: "vat",
          direction: "income",
          invoiceCategory: "sales",
          buyerName: "Klient Fakturownia Sp. z o.o.",
          buyerTaxNo: "5250001009",
          issueDate: "2026-12-24",
          currency: "PLN",
          totalBrutto: 1230,
          paidAmount: 1230,
          ksefId: fkKsefId,
          ksefStatus: "ok",
          fakturowniaStatus: "paid",
          viewUrl: `https://example.fakturownia.pl/invoice/${suffix}`,
        },
      ]);

      const fkRow = await ctx.db
        .query("financeInvoices")
        .withIndex("by_ksef_id", (q) => q.eq("ksefId", fkKsefId))
        .first();
      if (!fkRow) {
        throw new Error("Nie znaleziono faktury Fakturowni po indeksie by_ksef_id.");
      }
      createdIds.push(fkRow._id);

      // 2. Zapisz obie faktury przez upsertKsefInvoicesCore:
      //    - directKsefId powinno zostać dodane jako nowa faktura source="ksef" bez fakturowniaId
      //    - fkKsefId powinno się zdeduplikować i uzupełnić brakujące priceNetto/priceTax/ksefLink
      const res = await upsertKsefInvoicesCore(ctx, [
        {
          ksefId: directKsefId,
          number: `FV/DIRECT/${suffix}`,
          kind: "vat",
          direction: "income",
          invoiceCategory: "sales",
          buyerName: "Klient Direct KSeF Sp. z o.o.",
          buyerTaxNo: "1234567890",
          issueDate: "2026-12-24",
          sellDate: "2026-12-23",
          currency: "PLN",
          priceNetto: 2000,
          priceTax: 460,
          totalBrutto: 2460,
          ksefLink: `https://qr.ksef.mf.gov.pl/invoice/${directKsefId}`,
        },
        {
          ksefId: fkKsefId,
          number: `FV/FK-ALT/${suffix}`,
          kind: "vat",
          direction: "income",
          invoiceCategory: "sales",
          buyerName: "Inna Nazwa Z KSeF",
          buyerTaxNo: "5250001009",
          issueDate: "2026-12-24",
          sellDate: "2026-12-24",
          currency: "PLN",
          priceNetto: 1000,
          priceTax: 230,
          totalBrutto: 1230,
          ksefLink: `https://qr.ksef.mf.gov.pl/invoice/${fkKsefId}`,
        },
      ]);

      if (res.inserted !== 1 || res.updated !== 1 || res.skipped !== 0) {
        throw new Error(
          `Nieoczekiwany wynik upsertKsefInvoicesCore: ${JSON.stringify(res)}`
        );
      }

      // 3. Weryfikacja nowej faktury z KSeF
      const directRow = await ctx.db
        .query("financeInvoices")
        .withIndex("by_ksef_id", (q) => q.eq("ksefId", directKsefId))
        .first();
      if (!directRow) {
        throw new Error("Nie zapisano bezpośredniej faktury KSeF.");
      }
      createdIds.push(directRow._id);

      if (
        directRow.source !== "ksef" ||
        directRow.fakturowniaId !== undefined ||
        directRow.direction !== "income" ||
        directRow.invoiceCategory !== "sales" ||
        directRow.priceNetto !== 2000 ||
        directRow.priceTax !== 460 ||
        directRow.totalBrutto !== 2460 ||
        directRow.ksefStatus !== "ok" ||
        !directRow.ksefSyncedAt
      ) {
        throw new Error(
          `Nieprawidłowe pola faktury KSeF: ${JSON.stringify(directRow)}`
        );
      }

      // 4. Weryfikacja deduplikacji faktury Fakturowni
      const fkAfter = await ctx.db.get(fkRow._id);
      if (
        !fkAfter ||
        fkAfter.fakturowniaId !== fkId ||
        fkAfter.source !== "fakturownia" ||
        fkAfter.fakturowniaStatus !== "paid" ||
        fkAfter.paidAmount !== 1230 ||
        fkAfter.priceNetto !== 1000 ||
        fkAfter.priceTax !== 230 ||
        fkAfter.ksefLink !== `https://qr.ksef.mf.gov.pl/invoice/${fkKsefId}`
      ) {
        throw new Error(
          `Deduplikacja nie zachowała pól Fakturowni lub nie uzupełniła KSeF: ${JSON.stringify(fkAfter)}`
        );
      }

      return {
        ok: true,
        inserted: res.inserted,
        updated: res.updated,
        directSource: directRow.source,
        dedupPreservedFakturowniaId: fkAfter.fakturowniaId,
      };
    } finally {
      for (const id of createdIds) {
        await ctx.db.delete(id);
      }
    }
  },
});
