import assert from "node:assert/strict";
import {
  fetchFromGusBir,
  parseGusBirSearchResponse,
} from "../convex/_lib/gusBir.ts";

console.log("=== 1. Testy jednostkowe parsera GUS BIR1 ===");

// Przypadek 1: Odpowiedź MTOM/SOAP z ulicą, numerem budynku i lokalu + encje XML
const sampleMtomFull = `--uuid:12345678-1234-1234-1234-1234567890ab+id=1
Content-ID: <http://tempuri.org/0>
Content-Transfer-Encoding: 8bit
Content-Type: application/xop+xml;charset=utf-8;type="application/soap+xml"

<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">
  <s:Body>
    <DaneSzukajPodmiotyResponse xmlns="http://CIS/BIR/PUBL/2014/07">
      <DaneSzukajPodmiotyResult>&lt;root&gt;
  &lt;dane&gt;
    &lt;Regon&gt;000331501&lt;/Regon&gt;
    &lt;Nip&gt;5261040828&lt;/Nip&gt;
    &lt;Nazwa&gt;GŁÓWNY URZĄD STATYSTYCZNY &amp;amp; TEST&lt;/Nazwa&gt;
    &lt;Miejscowosc&gt;Warszawa&lt;/Miejscowosc&gt;
    &lt;KodPocztowy&gt;00-925&lt;/KodPocztowy&gt;
    &lt;Ulica&gt;al. Niepodległości&lt;/Ulica&gt;
    &lt;NrNieruchomosci&gt;208&lt;/NrNieruchomosci&gt;
    &lt;NrLokalu&gt;12&lt;/NrLokalu&gt;
    &lt;DataZakonczeniaDzialalnosci /&gt;
  &lt;/dane&gt;
&lt;/root&gt;</DaneSzukajPodmiotyResult>
    </DaneSzukajPodmiotyResponse>
  </s:Body>
</s:Envelope>
--uuid:12345678-1234-1234-1234-1234567890ab+id=1--`;

const parsedFull = parseGusBirSearchResponse(sampleMtomFull);
assert.ok(parsedFull, "Powinien sparsować poprawny rekord MTOM");
assert.equal(parsedFull.name, "GŁÓWNY URZĄD STATYSTYCZNY & TEST");
assert.equal(parsedFull.nip, "5261040828");
assert.equal(parsedFull.regon, "000331501");
assert.equal(parsedFull.street, "al. Niepodległości 208/12");
assert.equal(parsedFull.postalCode, "00-925");
assert.equal(parsedFull.city, "Warszawa");
assert.equal(parsedFull.postalCity, "00-925 Warszawa");
console.log("  [OK] Pełny adres MTOM z lokalem i encjami XML");

// Przypadek 2: Miejscowość bez nazwy ulicy (wieś)
const sampleVillage = `<DaneSzukajPodmiotyResult>&lt;root&gt;&lt;dane&gt;
  &lt;Regon&gt;123456789&lt;/Regon&gt;
  &lt;Nip&gt;1112223344&lt;/Nip&gt;
  &lt;Nazwa&gt;FIRMA WIEJSKA&lt;/Nazwa&gt;
  &lt;Miejscowosc&gt;Kowalewo&lt;/Miejscowosc&gt;
  &lt;KodPocztowy&gt;87-410&lt;/KodPocztowy&gt;
  &lt;Ulica&gt;&lt;/Ulica&gt;
  &lt;NrNieruchomosci&gt;15A&lt;/NrNieruchomosci&gt;
  &lt;NrLokalu&gt;&lt;/NrLokalu&gt;
&lt;/dane&gt;&lt;/root&gt;</DaneSzukajPodmiotyResult>`;

const parsedVillage = parseGusBirSearchResponse(sampleVillage);
assert.ok(parsedVillage);
assert.equal(parsedVillage.street, "Kowalewo 15A");
assert.equal(parsedVillage.postalCity, "87-410 Kowalewo");
console.log("  [OK] Adres w miejscowości bez nazwy ulicy");

// Przypadek 3: Wiele rekordów <dane> — wybór aktywnej działalności zamiast zakończonej
const sampleMulti = `<DaneSzukajPodmiotyResult>&lt;root&gt;
  &lt;dane&gt;
    &lt;Nazwa&gt;STARA ZAMKNIĘTA FIRMA&lt;/Nazwa&gt;
    &lt;Nip&gt;9998887766&lt;/Nip&gt;
    &lt;Miejscowosc&gt;Kraków&lt;/Miejscowosc&gt;
    &lt;KodPocztowy&gt;30-001&lt;/KodPocztowy&gt;
    &lt;Ulica&gt;ul. Stara&lt;/Ulica&gt;
    &lt;NrNieruchomosci&gt;1&lt;/NrNieruchomosci&gt;
    &lt;DataZakonczeniaDzialalnosci&gt;2020-01-01&lt;/DataZakonczeniaDzialalnosci&gt;
  &lt;/dane&gt;
  &lt;dane&gt;
    &lt;Nazwa&gt;AKTYWNA FIRMA&lt;/Nazwa&gt;
    &lt;Nip&gt;9998887766&lt;/Nip&gt;
    &lt;Miejscowosc&gt;Gdańsk&lt;/Miejscowosc&gt;
    &lt;KodPocztowy&gt;80-001&lt;/KodPocztowy&gt;
    &lt;Ulica&gt;ul. Nowa&lt;/Ulica&gt;
    &lt;NrNieruchomosci&gt;5&lt;/NrNieruchomosci&gt;
    &lt;DataZakonczeniaDzialalnosci&gt;&lt;/DataZakonczeniaDzialalnosci&gt;
  &lt;/dane&gt;
&lt;/root&gt;</DaneSzukajPodmiotyResult>`;

const parsedMulti = parseGusBirSearchResponse(sampleMulti);
assert.ok(parsedMulti);
assert.equal(parsedMulti.name, "AKTYWNA FIRMA");
assert.equal(parsedMulti.city, "Gdańsk");
console.log("  [OK] Wybór aktywnego rekordu z wielu bloków <dane>");

// Przypadek 4: Brak wyników (ErrorCode = 4)
const sampleNotFound = `<DaneSzukajPodmiotyResult>&lt;root&gt;&lt;dane&gt;
  &lt;ErrorCode&gt;4&lt;/ErrorCode&gt;
  &lt;ErrorMessagePl&gt;Nie znaleziono podmiotów.&lt;/ErrorMessagePl&gt;
&lt;/dane&gt;&lt;/root&gt;</DaneSzukajPodmiotyResult>`;
assert.equal(parseGusBirSearchResponse(sampleNotFound), null);
console.log("  [OK] Brak wyników (ErrorCode 4 -> null)");

// Przypadek 5: Test na żywo z produkcyjnym GUS BIR1 (jeśli podano GUS_BIR_API_KEY)
const liveKey = process.env.GUS_BIR_API_KEY;
if (liveKey) {
  console.log("\n=== 2. Test integracyjny na żywo (GUS BIR1 produkcja) ===");
  // NIP GUS: 5261040828
  const gusEntity = await fetchFromGusBir("5261040828", liveKey);
  console.log("  Wynik dla NIP 5261040828:", JSON.stringify(gusEntity, null, 2));
  assert.ok(gusEntity, "Powinien znaleźć GUS po NIP 5261040828");
  assert.equal(gusEntity.nip, "5261040828");
  assert.ok(gusEntity.name.length > 0);
  assert.ok(gusEntity.postalCity.includes("Warszawa"));
  console.log("  [OK] Poprawny odczyt z produkcyjnego GUS BIR1");

  // Nieistniejący NIP (0000000000)
  const notFound = await fetchFromGusBir("0000000000", liveKey);
  assert.equal(notFound, null, "Dla nieistniejącego NIP powinno zwrócić null");
  console.log("  [OK] Poprawna obsługa nieistniejącego NIP w GUS BIR1");
} else {
  console.log("\n(Pominięto test na żywo — ustaw GUS_BIR_API_KEY aby go uruchomić)");
}

console.log("\nWSZYSTKIE TESTY ZALICZONE!");
