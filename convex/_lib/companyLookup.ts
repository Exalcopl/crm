import { fetchFromGusBir } from "./gusBir";

export type CompanyLookupSource = "mf" | "gus" | "ceidg";

export type CompanyLookupResult = {
  name: string;
  nip: string;
  street: string;
  postalCode: string;
  city: string;
  postalCity: string;
  source: CompanyLookupSource;
};

export type CompanyLookupOutcome =
  | { found: true; data: CompanyLookupResult }
  | { found: false; checkedSources: CompanyLookupSource[]; errors: string[] };

export function parsePolishAddressParts(fullAddress: string): {
  street: string;
  postalCode: string;
  city: string;
  postalCity: string;
} {
  if (!fullAddress) {
    return { street: "", postalCode: "", city: "", postalCity: "" };
  }

  const match = fullAddress.match(/(\d{2}-\d{3})\s+([^,]+)/);
  if (match) {
    const postalCode = match[1];
    const city = match[2].trim();
    const postalCity = `${postalCode} ${city}`;
    const street = fullAddress
      .replace(match[0], "")
      .replace(/^[,\s]+|[,\s]+$/g, "")
      .trim();
    return { street, postalCode, city, postalCity };
  }

  return {
    street: fullAddress.trim(),
    postalCode: "",
    city: "",
    postalCity: "",
  };
}

async function fetchFromMfWhitelist(
  cleanNip: string
): Promise<CompanyLookupResult | null> {
  const today = new Date().toISOString().slice(0, 10);
  const wlUrl = `https://wl-api.mf.gov.pl/api/search/nip/${cleanNip}?date=${today}`;

  const response = await fetch(wlUrl, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });

  if (response.status === 404) {
    return null;
  }
  if (response.status === 429) {
    throw new Error("Przekroczono limit zapytań do Białej Listy VAT");
  }
  if (!response.ok) {
    throw new Error(`Błąd API Białej Listy MF: status ${response.status}`);
  }

  const data = (await response.json()) as {
    result?: {
      subject?: {
        name?: string;
        nip?: string;
        workingAddress?: string;
        residenceAddress?: string;
      };
    };
  };

  const subject = data?.result?.subject;
  if (!subject || !subject.name) {
    return null;
  }

  const fullAddress = subject.workingAddress || subject.residenceAddress || "";
  const { street, postalCode, city, postalCity } =
    parsePolishAddressParts(fullAddress);

  return {
    name: subject.name,
    nip: (subject.nip || cleanNip).replace(/\D/g, ""),
    street,
    postalCode,
    city,
    postalCity,
    source: "mf",
  };
}

async function fetchFromCeidg(
  cleanNip: string,
  token: string
): Promise<CompanyLookupResult | null> {
  const ceidgUrl = `https://dane.biznes.gov.pl/api/ceidg/v3/firmy?nip=${cleanNip}`;
  const res = await fetch(ceidgUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (res.status === 204 || res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`Błąd API CEIDG: status ${res.status}`);
  }

  const data = await res.json();
  const firma = data?.firmy?.[0];
  if (!firma) {
    return null;
  }

  const addr = firma.adresDzialalnosci || firma.adresKorespondencyjny;
  const street = addr
    ? [
        addr.ulica,
        addr.budynek
          ? addr.lokal
            ? `${addr.budynek}/${addr.lokal}`
            : addr.budynek
          : "",
      ]
        .filter(Boolean)
        .join(" ")
        .trim()
    : "";
  const postalCode = (addr?.kod || "").trim();
  const city = (addr?.miasto || "").trim();
  const postalCity = [postalCode, city].filter(Boolean).join(" ").trim();

  return {
    name: firma.nazwa || "",
    nip: (firma?.wlasciciel?.nip || cleanNip).replace(/\D/g, ""),
    street,
    postalCode,
    city,
    postalCity,
    source: "ceidg",
  };
}

/**
 * Kaskadowe wyszukiwanie danych firmy po NIP:
 * 1. GUS BIR1 / BIR1.1 / BIR1.2 (jeśli ustawiono GUS_BIR_API_KEY)
 * 2. Biała Lista VAT (MF)
 * 3. CEIDG API v3 (jeśli ustawiono CEIDG_API_TOKEN)
 */
export async function lookupCompanyByNip(
  cleanNip: string
): Promise<CompanyLookupOutcome> {
  const checkedSources: CompanyLookupSource[] = [];
  const errors: string[] = [];

  // 1. GUS BIR1 (REGON)
  const gusApiKey = process.env.GUS_BIR_API_KEY;
  if (gusApiKey) {
    checkedSources.push("gus");
    try {
      const gusResult = await fetchFromGusBir(cleanNip, gusApiKey);
      if (gusResult) {
        return {
          found: true,
          data: {
            name: gusResult.name,
            nip: gusResult.nip,
            street: gusResult.street,
            postalCode: gusResult.postalCode,
            city: gusResult.city,
            postalCity: gusResult.postalCity,
            source: "gus",
          },
        };
      }
    } catch (err: any) {
      const msg = err?.message || "Błąd GUS BIR1";
      console.warn("[lookupCompanyByNip] GUS BIR1 error, falling back:", msg);
      errors.push(msg);
    }
  }

  // 2. Biała Lista VAT (MF)
  checkedSources.push("mf");
  try {
    const mfResult = await fetchFromMfWhitelist(cleanNip);
    if (mfResult) {
      return { found: true, data: mfResult };
    }
  } catch (err: any) {
    const msg = err?.message || "Błąd Białej Listy MF";
    console.warn("[lookupCompanyByNip] MF error, falling back:", msg);
    errors.push(msg);
  }

  // 3. CEIDG API v3
  const ceidgToken = process.env.CEIDG_API_TOKEN;
  if (ceidgToken) {
    checkedSources.push("ceidg");
    try {
      const ceidgResult = await fetchFromCeidg(cleanNip, ceidgToken);
      if (ceidgResult) {
        return { found: true, data: ceidgResult };
      }
    } catch (err: any) {
      const msg = err?.message || "Błąd API CEIDG";
      console.warn("[lookupCompanyByNip] CEIDG error:", msg);
      errors.push(msg);
    }
  }

  return { found: false, checkedSources, errors };
}

export function formatCheckedSourcesLabel(
  sources: CompanyLookupSource[]
): string {
  const names: Record<CompanyLookupSource, string> = {
    mf: "Białej Liście VAT",
    gus: "GUS (BIR1)",
    ceidg: "CEIDG",
  };
  const labels = sources.map((s) => names[s]);
  if (labels.length === 0) return "";
  if (labels.length === 1) return labels[0];
  return `${labels.slice(0, -1).join(", ")} ani w ${labels[labels.length - 1]}`;
}
