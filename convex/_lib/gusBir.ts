/**
 * Klient usługi GUS BIR1 / BIR1.1 / BIR1.2 (Baza Internetowa REGON)
 * Protokół: SOAP 1.2 + WS-Addressing, odpowiedzi MTOM/XOP (multipart/related).
 * Zero zewnętrznych zależności — działa natywnie w domyślnym runtime Convex.
 */

export const GUS_BIR_PROD_URL =
  "https://wyszukiwarkaregon.stat.gov.pl/wsBIR/UslugaBIRzewnPubl.svc";

const SOAP_ACTION_ZALOGUJ =
  "http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/Zaloguj";
const SOAP_ACTION_DANE_SZUKAJ =
  "http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/DaneSzukajPodmioty";
const SOAP_ACTION_WYLOGUJ =
  "http://CIS/BIR/PUBL/2014/07/IUslugaBIRzewnPubl/Wyloguj";

export type GusBirEntity = {
  name: string;
  nip: string;
  regon: string;
  street: string;
  postalCode: string;
  city: string;
  postalCity: string;
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function extractSoapTag(xml: string, tagName: string): string | null {
  const regex = new RegExp(
    `<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}>`,
    "i"
  );
  const match = xml.match(regex);
  return match ? match[1] : null;
}

function extractSimpleTag(xml: string, tagName: string): string {
  const regex = new RegExp(
    `<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`,
    "i"
  );
  const match = xml.match(regex);
  if (!match) return "";
  return decodeXmlEntities(match[1]).trim();
}

/**
 * Parsuje odpowiedź z metody DaneSzukajPodmioty (MTOM/SOAP -> wewnętrzny XML).
 * Zwraca ustrukturyzowane dane podmiotu lub null jeśli brak wyników.
 */
export function parseGusBirSearchResponse(
  rawSoapResponse: string,
  fallbackNip = ""
): GusBirEntity | null {
  const encodedInnerXml = extractSoapTag(
    rawSoapResponse,
    "DaneSzukajPodmiotyResult"
  );
  if (!encodedInnerXml || !encodedInnerXml.trim()) {
    return null;
  }

  const innerXml = decodeXmlEntities(encodedInnerXml).trim();
  if (!innerXml) {
    return null;
  }

  const daneBlocks: string[] = [];
  const daneRegex = /<dane>([\s\S]*?)<\/dane>/gi;
  let match: RegExpExecArray | null;
  while ((match = daneRegex.exec(innerXml)) !== null) {
    daneBlocks.push(match[1]);
  }

  if (daneBlocks.length === 0) {
    return null;
  }

  const validRecords = daneBlocks
    .map((block) => ({
      errorCode: extractSimpleTag(block, "ErrorCode"),
      nazwa: extractSimpleTag(block, "Nazwa"),
      nip: extractSimpleTag(block, "Nip"),
      regon: extractSimpleTag(block, "Regon"),
      ulica: extractSimpleTag(block, "Ulica"),
      nrNieruchomosci: extractSimpleTag(block, "NrNieruchomosci"),
      nrLokalu: extractSimpleTag(block, "NrLokalu"),
      kodPocztowy: extractSimpleTag(block, "KodPocztowy"),
      miejscowosc: extractSimpleTag(block, "Miejscowosc"),
      dataZakonczenia: extractSimpleTag(block, "DataZakonczeniaDzialalnosci"),
    }))
    .filter((rec) => !rec.errorCode && rec.nazwa.length > 0);

  if (validRecords.length === 0) {
    return null;
  }

  // Preferuj aktywną działalność (pusta DataZakonczeniaDzialalnosci)
  const chosen =
    validRecords.find((rec) => !rec.dataZakonczenia) ?? validRecords[0];

  const buildingNumber = chosen.nrNieruchomosci
    ? chosen.nrLokalu
      ? `${chosen.nrNieruchomosci}/${chosen.nrLokalu}`
      : chosen.nrNieruchomosci
    : "";

  const street = chosen.ulica
    ? [chosen.ulica, buildingNumber].filter(Boolean).join(" ").trim()
    : buildingNumber
      ? [chosen.miejscowosc, buildingNumber].filter(Boolean).join(" ").trim()
      : "";

  const postalCode = chosen.kodPocztowy;
  const city = chosen.miejscowosc;
  const postalCity = [postalCode, city].filter(Boolean).join(" ").trim();

  return {
    name: chosen.nazwa,
    nip: (chosen.nip || fallbackNip).replace(/\D/g, ""),
    regon: chosen.regon,
    street,
    postalCode,
    city,
    postalCity,
  };
}

function buildZalogujEnvelope(endpoint: string, apiKey: string): string {
  return `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="http://CIS/BIR/PUBL/2014/07">
  <soap:Header xmlns:wsa="http://www.w3.org/2005/08/addressing">
    <wsa:To>${escapeXml(endpoint)}</wsa:To>
    <wsa:Action>${SOAP_ACTION_ZALOGUJ}</wsa:Action>
  </soap:Header>
  <soap:Body>
    <ns:Zaloguj>
      <ns:pKluczUzytkownika>${escapeXml(apiKey)}</ns:pKluczUzytkownika>
    </ns:Zaloguj>
  </soap:Body>
</soap:Envelope>`;
}

function buildDaneSzukajEnvelope(endpoint: string, cleanNip: string): string {
  return `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="http://CIS/BIR/PUBL/2014/07" xmlns:dat="http://CIS/BIR/PUBL/2014/07/DataContract">
  <soap:Header xmlns:wsa="http://www.w3.org/2005/08/addressing">
    <wsa:To>${escapeXml(endpoint)}</wsa:To>
    <wsa:Action>${SOAP_ACTION_DANE_SZUKAJ}</wsa:Action>
  </soap:Header>
  <soap:Body>
    <ns:DaneSzukajPodmioty>
      <ns:pParametryWyszukiwania>
        <dat:Nip>${escapeXml(cleanNip)}</dat:Nip>
      </ns:pParametryWyszukiwania>
    </ns:DaneSzukajPodmioty>
  </soap:Body>
</soap:Envelope>`;
}

function buildWylogujEnvelope(endpoint: string, sid: string): string {
  return `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:ns="http://CIS/BIR/PUBL/2014/07">
  <soap:Header xmlns:wsa="http://www.w3.org/2005/08/addressing">
    <wsa:To>${escapeXml(endpoint)}</wsa:To>
    <wsa:Action>${SOAP_ACTION_WYLOGUJ}</wsa:Action>
  </soap:Header>
  <soap:Body>
    <ns:Wyloguj>
      <ns:pIdentyfikatorSesji>${escapeXml(sid)}</ns:pIdentyfikatorSesji>
    </ns:Wyloguj>
  </soap:Body>
</soap:Envelope>`;
}

async function soapRequest(
  endpoint: string,
  body: string,
  sid?: string,
  timeoutMs = 10_000
): Promise<string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/soap+xml; charset=utf-8",
  };
  if (sid) {
    headers.sid = sid;
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    throw new Error(`Błąd HTTP GUS BIR1: status ${res.status}`);
  }

  return res.text();
}

/**
 * Wyszukuje podmiot w bazie GUS BIR1 (BIR1.1/BIR1.2) po 10-cyfrowym numerze NIP.
 * Zarządza pełnym cyklem sesji: Zaloguj -> DaneSzukajPodmioty -> Wyloguj.
 */
export async function fetchFromGusBir(
  cleanNip: string,
  apiKey: string,
  endpoint = process.env.GUS_BIR_URL || GUS_BIR_PROD_URL
): Promise<GusBirEntity | null> {
  const loginXml = await soapRequest(
    endpoint,
    buildZalogujEnvelope(endpoint, apiKey)
  );
  const sid = extractSoapTag(loginXml, "ZalogujResult")?.trim();

  if (!sid) {
    throw new Error("Nie udało się zalogować do usługi GUS BIR1 (brak SID)");
  }

  try {
    const searchXml = await soapRequest(
      endpoint,
      buildDaneSzukajEnvelope(endpoint, cleanNip),
      sid
    );
    return parseGusBirSearchResponse(searchXml, cleanNip);
  } finally {
    // Zawsze zamykamy sesję GUS BIR1, ignorując ewentualne błędy wylogowania
    try {
      await soapRequest(
        endpoint,
        buildWylogujEnvelope(endpoint, sid),
        sid,
        5_000
      );
    } catch {
      // ignore logout error
    }
  }
}
