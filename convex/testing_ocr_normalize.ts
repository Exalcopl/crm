import { internalAction } from "./_generated/server";
import { normalizeOcrItems } from "./_lib/ocrNormalize";

export const runVerification = internalAction({
  args: {},
  handler: async (): Promise<{
    ok: boolean;
    verified: {
      tableCase: boolean;
      bulletListLumpSumCase: boolean;
      valueOnlyDerivedPriceCase: boolean;
      emptyFilteredAndRenumberedCase: boolean;
    };
  }> => {
    // 1. Standardowa tabela z cenami jednostkowymi i ilościami
    const resTable = normalizeOcrItems(
      {
        pozycje: [
          {
            lp: 1,
            opis: "Okno O1 1200x1500 RAL 7016",
            ilosc: 3,
            jednostka: "szt.",
            cena_netto: "2 500,00 PLN",
            wartosc_netto: null,
          },
          {
            lp: 2,
            opis: "Montaż konstrukcji",
            ilosc: 1,
            jednostka: "usł.",
            cena_netto: 1800,
            wartosc_netto: 1800,
          },
        ],
        cena_calosciowa_netto: null,
      },
      23,
    );
    if (resTable.items.length !== 2) {
      throw new Error(`Oczekiwano 2 pozycji w tabeli, otrzymano: ${resTable.items.length}`);
    }
    if (resTable.items[0].valueNetto !== 7500) {
      throw new Error(`Oczekiwano wyliczonej wartości 7500, otrzymano: ${resTable.items[0].valueNetto}`);
    }
    if (resTable.valueNetto !== 9300) {
      throw new Error(`Oczekiwano sumy netto 9300, otrzymano: ${resTable.valueNetto}`);
    }

    // 2. Wypunktowane pozycje BEZ cen indywidualnych + jedna cena całościowa
    const resBullets = normalizeOcrItems(
      {
        pozycje: [
          {
            lp: 1,
            opis: "Pergola bioklimatyczna 4000x3500 mm, kolor antracyt",
            ilosc: 1,
            jednostka: "szt.",
            cena_netto: null,
            wartosc_netto: null,
          },
          {
            lp: 2,
            opis: "Oświetlenie LED w lamelach + czujnik wiatru",
            ilosc: 1,
            jednostka: "kpl",
            cena_netto: null,
            wartosc_netto: null,
          },
          {
            lp: 3,
            opis: "[Opcja] Promiennik ciepła 2000W",
            ilosc: 2,
            jednostka: "szt.",
            cena_netto: null,
            wartosc_netto: null,
          },
        ],
        cena_calosciowa_netto: "45 000,00 zł",
      },
      23,
    );
    if (resBullets.items.length !== 4) {
      throw new Error(`Oczekiwano 4 pozycji (3 wypunktowania + cena całościowa), otrzymano: ${resBullets.items.length}`);
    }
    const last = resBullets.items[3];
    if (last.description !== "Cena całościowa oferty" || last.valueNetto !== 45000 || last.lp !== 4) {
      throw new Error(`Nieprawidłowa pozycja ceny całościowej: ${JSON.stringify(last)}`);
    }
    if (resBullets.valueNetto !== 45000 || resBullets.valueBrutto !== 55350) {
      throw new Error(`Nieprawidłowe podsumowanie dla ceny całościowej: ${resBullets.valueNetto} / ${resBullets.valueBrutto}`);
    }

    // 3. Pozycja z samą wartością netto (bez ceny jednostkowej) -> wyliczenie ceny jednostkowej
    const resValueOnly = normalizeOcrItems(
      {
        pozycje: [
          {
            lp: 1,
            opis: "Rolety screen ZIP",
            ilosc: 4,
            jednostka: "szt.",
            cena_netto: null,
            wartosc_netto: 10000,
          },
        ],
        cena_calosciowa_netto: null,
      },
      8,
    );
    if (resValueOnly.items[0].priceNetto !== 2500) {
      throw new Error(`Oczekiwano wyliczonej ceny jednostkowej 2500, otrzymano: ${resValueOnly.items[0].priceNetto}`);
    }
    if (resValueOnly.valueBrutto !== 10800) {
      throw new Error(`Oczekiwano brutto 10800 dla VAT 8%, otrzymano: ${resValueOnly.valueBrutto}`);
    }

    // 4. Puste pozycje odfiltrowane + przenumerowanie lp
    const resFiltered = normalizeOcrItems(
      {
        pozycje: [
          { lp: 5, opis: "   ", ilosc: null, cena_netto: null, wartosc_netto: null },
          { lp: 9, opis: "Transport na budowę", ilosc: 1, jednostka: "usł.", cena_netto: 650, wartosc_netto: 650 },
        ],
      },
      23,
    );
    if (resFiltered.items.length !== 1 || resFiltered.items[0].lp !== 1) {
      throw new Error(`Puste wiersze nie zostały poprawnie odfiltrowane/przenumerowane: ${JSON.stringify(resFiltered.items)}`);
    }

    return {
      ok: true,
      verified: {
        tableCase: true,
        bulletListLumpSumCase: true,
        valueOnlyDerivedPriceCase: true,
        emptyFilteredAndRenumberedCase: true,
      },
    };
  },
});
