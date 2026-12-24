"use node";

import crypto from "node:crypto";
import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import type { KsefInvoiceUpsertInput } from "./financeCore";

type KsefEnv = "prod" | "test";

type KsefPublicCert = {
  certificate: string;
  usage?: string[];
  validFrom?: string;
  validTo?: string;
};

type KsefChallengeResponse = {
  challenge: string;
  timestamp?: string;
  timestampMs?: number;
};

type KsefAuthInitResponse = {
  authenticationToken?: {
    token: string;
    validUntil?: string;
  };
  referenceNumber: string;
};

type KsefAuthStatusResponse = {
  status?: {
    code?: number;
    description?: string;
    details?: string[];
  };
};

type KsefTokenRedeemResponse = {
  accessToken?: {
    token: string;
    validUntil?: string;
  };
};

type KsefMetadataParty = {
  nip?: string;
  name?: string;
  identifier?: {
    type?: string;
    value?: string;
  };
};

type KsefMetadataInvoice = {
  ksefNumber?: string;
  invoiceNumber?: string;
  issueDate?: string;
  invoicingDate?: string;
  acquisitionDate?: string;
  permanentStorageDate?: string;
  seller?: KsefMetadataParty;
  buyer?: KsefMetadataParty;
  netAmount?: number;
  grossAmount?: number;
  vatAmount?: number;
  currency?: string;
  invoiceType?: string;
  invoicingMode?: string;
};

type KsefMetadataQueryResponse = {
  invoices?: KsefMetadataInvoice[];
  hasMore?: boolean;
  isTruncated?: boolean;
  permanentStorageHwmDate?: string;
};

function getKsefBaseUrl(env: KsefEnv): string {
  return env === "test"
    ? "https://api-test.ksef.mf.gov.pl/v2"
    : "https://api.ksef.mf.gov.pl/v2";
}

function getOptionalKsefConfig(): {
  configured: boolean;
  hasNip: boolean;
  hasToken: boolean;
  env: KsefEnv;
  nip?: string;
  token?: string;
} {
  const rawNip = process.env.KSEF_NIP?.replace(/\D/g, "") ?? "";
  const rawToken = process.env.KSEF_TOKEN?.trim() ?? "";
  const rawEnv = process.env.KSEF_ENV?.trim().toLowerCase();
  const env: KsefEnv = rawEnv === "test" ? "test" : "prod";
  const hasNip = rawNip.length === 10;
  const hasToken = rawToken.length > 0;
  return {
    configured: hasNip && hasToken,
    hasNip,
    hasToken,
    env,
    nip: hasNip ? rawNip : undefined,
    token: hasToken ? rawToken : undefined,
  };
}

function getRequiredKsefConfig(): { nip: string; token: string; env: KsefEnv } {
  const cfg = getOptionalKsefConfig();
  if (!cfg.nip) {
    throw new ConvexError(
      "Brak poprawnej zmiennej środowiskowej KSEF_NIP (10 cyfr) w Convex."
    );
  }
  if (!cfg.token) {
    throw new ConvexError(
      "Brak zmiennej środowiskowej KSEF_TOKEN w Convex. Wygeneruj token w Aplikacji Podatnika KSeF."
    );
  }
  return { nip: cfg.nip, token: cfg.token, env: cfg.env };
}

function toCertPem(rawCert: string): string {
  const trimmed = rawCert.trim();
  if (trimmed.includes("BEGIN CERTIFICATE")) return trimmed;
  const lines = trimmed.match(/.{1,64}/g) ?? [trimmed];
  return `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ksefJsonFetch<T>(
  url: string,
  options: {
    method?: "GET" | "POST";
    bearerToken?: string;
    body?: unknown;
  } = {}
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method ?? "GET",
      headers: {
        Accept: "application/json",
        "X-Error-Format": "problem-details",
        ...(options.bearerToken
          ? { Authorization: `Bearer ${options.bearerToken}` }
          : {}),
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch (err) {
    throw new ConvexError(
      `Błąd połączenia z API KSeF: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new ConvexError(
      `Błąd KSeF API (${res.status}): ${text.slice(0, 300) || res.statusText}`
    );
  }

  return (await res.json()) as T;
}

async function fetchKsefEncryptionCertPem(baseUrl: string): Promise<string> {
  const certs = await ksefJsonFetch<KsefPublicCert[]>(
    `${baseUrl}/security/public-key-certificates`
  );
  if (!Array.isArray(certs) || certs.length === 0) {
    throw new ConvexError(
      "KSeF nie zwrócił żadnych certyfikatów publicznych do szyfrowania tokena."
    );
  }
  const now = Date.now();
  const isValidNow = (c: KsefPublicCert) => {
    if (c.validFrom && Date.parse(c.validFrom) > now) return false;
    if (c.validTo && Date.parse(c.validTo) < now) return false;
    return true;
  };
  const chosen =
    certs.find(
      (c) =>
        isValidNow(c) &&
        Array.isArray(c.usage) &&
        c.usage.includes("KsefTokenEncryption")
    ) ??
    certs.find(
      (c) =>
        Array.isArray(c.usage) && c.usage.includes("KsefTokenEncryption")
    ) ??
    certs.find(isValidNow) ??
    certs[0];

  return toCertPem(chosen.certificate);
}

function encryptKsefToken(
  token: string,
  timestampMs: number,
  certPem: string
): string {
  const payload = Buffer.from(`${token}|${timestampMs}`, "utf8");
  const publicKey = crypto.createPublicKey(certPem);
  const encrypted = crypto.publicEncrypt(
    {
      key: publicKey,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    payload
  );
  return encrypted.toString("base64");
}

async function authenticateWithKsefToken(
  baseUrl: string,
  nip: string,
  ksefToken: string
): Promise<string> {
  const [challengeRes, certPem] = await Promise.all([
    ksefJsonFetch<KsefChallengeResponse>(`${baseUrl}/auth/challenge`, {
      method: "POST",
      body: {},
    }),
    fetchKsefEncryptionCertPem(baseUrl),
  ]);

  const timestampMs =
    typeof challengeRes.timestampMs === "number"
      ? challengeRes.timestampMs
      : challengeRes.timestamp
        ? Date.parse(challengeRes.timestamp)
        : Date.now();

  if (!challengeRes.challenge || !Number.isFinite(timestampMs)) {
    throw new ConvexError(
      "KSeF zwrócił nieprawidłowe wyzwanie autoryzacyjne (/auth/challenge)."
    );
  }

  const encryptedToken = encryptKsefToken(ksefToken, timestampMs, certPem);
  const authInit = await ksefJsonFetch<KsefAuthInitResponse>(
    `${baseUrl}/auth/ksef-token`,
    {
      method: "POST",
      body: {
        challenge: challengeRes.challenge,
        contextIdentifier: {
          type: "Nip",
          value: nip,
        },
        encryptedToken,
      },
    }
  );

  const authToken = authInit.authenticationToken?.token;
  if (!authToken || !authInit.referenceNumber) {
    throw new ConvexError(
      "KSeF nie zwrócił tokena tymczasowego po wywołaniu /auth/ksef-token."
    );
  }

  // Oczekiwanie na zakończenie weryfikacji tokena (max ~12s)
  for (let attempt = 0; attempt < 12; attempt++) {
    const statusRes = await ksefJsonFetch<KsefAuthStatusResponse>(
      `${baseUrl}/auth/${encodeURIComponent(authInit.referenceNumber)}`,
      { bearerToken: authToken }
    );
    const code = statusRes.status?.code;
    if (code === 200) break;
    if (code !== undefined && code >= 400) {
      const details = statusRes.status?.details?.join("; ");
      throw new ConvexError(
        `Autoryzacja KSeF odrzucona (${code}): ${statusRes.status?.description || details || "Nieznany błąd"}`
      );
    }
    if (attempt === 11) {
      throw new ConvexError(
        "Przekroczono czas oczekiwania na autoryzację tokena w KSeF."
      );
    }
    await sleep(1000);
  }

  const redeemed = await ksefJsonFetch<KsefTokenRedeemResponse>(
    `${baseUrl}/auth/token/redeem`,
    {
      method: "POST",
      bearerToken: authToken,
    }
  );

  const accessToken = redeemed.accessToken?.token;
  if (!accessToken) {
    throw new ConvexError(
      "KSeF nie zwrócił accessToken podczas wymiany (/auth/token/redeem)."
    );
  }
  return accessToken;
}

function mapKsefInvoiceKind(invoiceType?: string): string {
  switch ((invoiceType || "").toUpperCase()) {
    case "ZAL":
    case "ZALICZKOWA":
      return "advance";
    case "ROZ":
    case "ROZLICZENIOWA":
      return "final";
    case "KOR":
    case "KOR_ZAL":
    case "KOR_ROZ":
      return "correction";
    default:
      return "vat";
  }
}

function buildDateChunks(daysBack: number): Array<{ from: string; to: string }> {
  const safeDays = Math.max(1, Math.min(365, Math.round(daysBack)));
  const maxChunkMs = 89 * 24 * 60 * 60 * 1000;
  const endMs = Date.now();
  const startMs = endMs - safeDays * 24 * 60 * 60 * 1000;

  const chunks: Array<{ from: string; to: string }> = [];
  let cursor = startMs;
  while (cursor < endMs) {
    const next = Math.min(endMs, cursor + maxChunkMs);
    chunks.push({
      from: new Date(cursor).toISOString(),
      to: new Date(next).toISOString(),
    });
    cursor = next + 1;
  }
  return chunks;
}

async function queryKsefInvoices(
  baseUrl: string,
  accessToken: string,
  subjectType: "Subject1" | "Subject2",
  daysBack: number
): Promise<KsefMetadataInvoice[]> {
  const chunks = buildDateChunks(daysBack);
  const collected: KsefMetadataInvoice[] = [];
  const seenKsefNumbers = new Set<string>();

  for (const chunk of chunks) {
    let rangeFrom = chunk.from;
    for (let truncateStep = 0; truncateStep < 5; truncateStep++) {
      let pageOffset = 0;
      let shouldAdvanceRange = false;
      let lastPermanentDate: string | undefined;

      for (let page = 0; page < 100; page++) {
        const url = `${baseUrl}/invoices/query/metadata?sortOrder=Asc&pageSize=100&pageOffset=${pageOffset}`;
        const res = await ksefJsonFetch<KsefMetadataQueryResponse>(url, {
          method: "POST",
          bearerToken: accessToken,
          body: {
            subjectType,
            dateRange: {
              dateType: "PermanentStorage",
              from: rangeFrom,
              to: chunk.to,
            },
          },
        });

        const rows = Array.isArray(res.invoices) ? res.invoices : [];
        for (const row of rows) {
          const id = row.ksefNumber?.trim();
          if (id && !seenKsefNumbers.has(id)) {
            seenKsefNumbers.add(id);
            collected.push(row);
          }
          if (row.permanentStorageDate) {
            lastPermanentDate = row.permanentStorageDate;
          }
        }

        if (res.hasMore && rows.length > 0) {
          // W KSeF API v2 pageOffset jest numerem strony (0, 1, 2...), nie offsetem rekordów
          pageOffset += 1;
          continue;
        }
        if (res.isTruncated && lastPermanentDate && lastPermanentDate !== rangeFrom) {
          rangeFrom = lastPermanentDate;
          shouldAdvanceRange = true;
        }
        break;
      }

      if (!shouldAdvanceRange) break;
    }
  }

  return collected;
}

function mapMetadataToUpsert(
  row: KsefMetadataInvoice,
  subjectType: "Subject1" | "Subject2",
  env: KsefEnv
): KsefInvoiceUpsertInput | null {
  const ksefId = row.ksefNumber?.trim();
  if (!ksefId) return null;

  const isSales = subjectType === "Subject1";
  const party = isSales ? row.buyer : row.seller;
  const partyTaxNo =
    party?.nip?.trim() || party?.identifier?.value?.trim() || undefined;
  const partyName =
    party?.name?.trim() ||
    (partyTaxNo ? `Kontrahent NIP ${partyTaxNo}` : "Nieznany kontrahent");

  const issueDate =
    row.issueDate?.slice(0, 10) ||
    row.invoicingDate?.slice(0, 10) ||
    row.permanentStorageDate?.slice(0, 10) ||
    new Date().toISOString().slice(0, 10);

  const qrHost =
    env === "test" ? "qr-test.ksef.mf.gov.pl" : "qr.ksef.mf.gov.pl";

  return {
    ksefId,
    number: row.invoiceNumber?.trim() || ksefId,
    kind: mapKsefInvoiceKind(row.invoiceType),
    direction: isSales ? "income" : "expense",
    invoiceCategory: isSales ? "sales" : "cost",
    buyerName: partyName,
    buyerTaxNo: partyTaxNo,
    issueDate,
    sellDate: row.issueDate?.slice(0, 10) || undefined,
    currency: (row.currency || "PLN").toUpperCase(),
    priceNetto:
      typeof row.netAmount === "number" && Number.isFinite(row.netAmount)
        ? row.netAmount
        : undefined,
    priceTax:
      typeof row.vatAmount === "number" && Number.isFinite(row.vatAmount)
        ? row.vatAmount
        : undefined,
    totalBrutto:
      typeof row.grossAmount === "number" && Number.isFinite(row.grossAmount)
        ? row.grossAmount
        : 0,
    ksefLink: `https://${qrHost}/invoice/${encodeURIComponent(ksefId)}`,
  };
}

export const getKsefConfigStatus = action({
  args: {},
  handler: async (
    ctx
  ): Promise<{
    configured: boolean;
    hasNip: boolean;
    hasToken: boolean;
    env: KsefEnv;
  }> => {
    await ctx.runQuery(internal.enableBankingDb.assertFinanseAccess, {
      action: "read",
    });
    const cfg = getOptionalKsefConfig();
    return {
      configured: cfg.configured,
      hasNip: cfg.hasNip,
      hasToken: cfg.hasToken,
      env: cfg.env,
    };
  },
});

export const syncKsefInvoices = action({
  args: {
    daysBack: v.optional(v.number()),
    includeExpenses: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    { daysBack, includeExpenses }
  ): Promise<{
    fetched: number;
    salesFetched: number;
    expensesFetched: number;
    inserted: number;
    updated: number;
    skipped: number;
  }> => {
    await ctx.runQuery(internal.enableBankingDb.assertFinanseAccess, {
      action: "update",
    });

    const { nip, token, env } = getRequiredKsefConfig();
    const baseUrl = getKsefBaseUrl(env);
    const accessToken = await authenticateWithKsefToken(baseUrl, nip, token);
    const lookback = daysBack ?? 90;

    const salesRows = await queryKsefInvoices(
      baseUrl,
      accessToken,
      "Subject1",
      lookback
    );
    const expenseRows = includeExpenses
      ? await queryKsefInvoices(baseUrl, accessToken, "Subject2", lookback)
      : [];

    const mapped: KsefInvoiceUpsertInput[] = [];
    for (const row of salesRows) {
      const m = mapMetadataToUpsert(row, "Subject1", env);
      if (m) mapped.push(m);
    }
    for (const row of expenseRows) {
      const m = mapMetadataToUpsert(row, "Subject2", env);
      if (m) mapped.push(m);
    }

    const result = (await ctx.runMutation(
      internal.finance.upsertKsefInvoices,
      { invoices: mapped }
    )) as { inserted: number; updated: number; skipped: number };

    // Po pobraniu faktur z KSeF od razu weryfikujemy płatności z wpływami bankowymi
    await ctx.runMutation(internal.finance.runVerificationInternal, {});

    return {
      fetched: mapped.length,
      salesFetched: salesRows.length,
      expensesFetched: expenseRows.length,
      ...result,
    };
  },
});
