"use node";

import crypto from "node:crypto";
import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { createEnableBankingJwt } from "./financeJwt";

const ENABLE_BANKING_API_BASE = "https://api.enablebanking.com";

function getEnableBankingConfig(): {
  appId: string;
  privateKeyPem: string;
  redirectUrl?: string;
} {
  const appId = process.env.ENABLE_BANKING_APP_ID?.trim();
  if (!appId) {
    throw new ConvexError(
      "Brak zmiennej środowiskowej ENABLE_BANKING_APP_ID w Convex."
    );
  }

  const rawKey = process.env.ENABLE_BANKING_PRIVATE_KEY?.trim();
  if (!rawKey) {
    throw new ConvexError(
      "Brak zmiennej środowiskowej ENABLE_BANKING_PRIVATE_KEY w Convex."
    );
  }

  // Obsługa klucza zapisanego w jednej linii z literalnymi "\n"
  const privateKeyPem = rawKey.includes("\\n")
    ? rawKey.replace(/\\n/g, "\n")
    : rawKey;

  const redirectUrl = process.env.ENABLE_BANKING_REDIRECT_URL?.trim() || undefined;
  return { appId, privateKeyPem, redirectUrl };
}

async function enableBankingFetch<T>(
  path: string,
  options: { method?: "GET" | "POST" | "DELETE"; body?: unknown } = {}
): Promise<T> {
  const { appId, privateKeyPem } = getEnableBankingConfig();
  const jwt = createEnableBankingJwt(appId, privateKeyPem);

  let res: Response;
  try {
    res = await fetch(`${ENABLE_BANKING_API_BASE}${path}`, {
      method: options.method ?? "GET",
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch (err) {
    throw new ConvexError(
      `Nie udało się połączyć z Enable Banking API: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const text = await res.text();
  if (!res.ok) {
    throw new ConvexError(
      `Błąd Enable Banking API (${res.status}): ${text.slice(0, 400)}`
    );
  }

  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ConvexError(
      `Nieprawidłowa odpowiedź JSON z Enable Banking API: ${text.slice(0, 200)}`
    );
  }
}

export const getConfigStatus = action({
  args: {},
  handler: async (ctx) => {
    await ctx.runQuery(internal.enableBankingDb.assertFinanseAccess, {
      action: "read",
    });

    const hasAppId = Boolean(process.env.ENABLE_BANKING_APP_ID?.trim());
    const hasPrivateKey = Boolean(process.env.ENABLE_BANKING_PRIVATE_KEY?.trim());
    const redirectUrl = process.env.ENABLE_BANKING_REDIRECT_URL?.trim() || null;

    return {
      configured: hasAppId && hasPrivateKey,
      hasAppId,
      hasPrivateKey,
      redirectUrl,
    };
  },
});

export const listAspsps = action({
  args: {
    country: v.optional(v.string()),
  },
  handler: async (ctx, { country }) => {
    await ctx.runQuery(internal.enableBankingDb.assertFinanseAccess, {
      action: "read",
    });

    const query = country ? `?country=${encodeURIComponent(country)}` : "";
    const data = await enableBankingFetch<{
      aspsps?: Array<{
        name: string;
        country: string;
        logo?: string;
        psu_types?: string[];
        sandbox?: boolean;
      }>;
    }>(`/aspsps${query}`);

    return (data.aspsps ?? []).map((a) => ({
      name: a.name,
      country: a.country,
      logo: a.logo ?? null,
      psuTypes: a.psu_types ?? [],
      sandbox: Boolean(a.sandbox),
    }));
  },
});

export const startAuth = action({
  args: {
    aspspName: v.string(),
    aspspCountry: v.string(),
    psuType: v.optional(v.union(v.literal("personal"), v.literal("business"))),
    redirectUrlOverride: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await ctx.runQuery(internal.enableBankingDb.assertFinanseAccess, {
      action: "update",
    });

    const cfg = getEnableBankingConfig();
    const redirectUrl =
      args.redirectUrlOverride?.trim() || cfg.redirectUrl;
    if (!redirectUrl) {
      throw new ConvexError(
        "Brak URL powrotu (ENABLE_BANKING_REDIRECT_URL) dla autoryzacji Enable Banking."
      );
    }

    const state = crypto.randomUUID();
    const validUntil = new Date(
      Date.now() + 90 * 24 * 60 * 60 * 1000
    ).toISOString();

    await ctx.runMutation(internal.enableBankingDb.saveAuthState, {
      state,
      aspspName: args.aspspName,
      aspspCountry: args.aspspCountry,
      redirectUrl,
      createdBy: userId,
    });

    const res = await enableBankingFetch<{ url?: string; redirect_url?: string }>(
      "/auth",
      {
        method: "POST",
        body: {
          access: {
            valid_until: validUntil,
          },
          aspsp: {
            name: args.aspspName,
            country: args.aspspCountry,
          },
          state,
          redirect_url: redirectUrl,
          psu_type: args.psuType ?? "business",
        },
      }
    );

    const authUrl = res.url || res.redirect_url;
    if (!authUrl) {
      throw new ConvexError(
        "Enable Banking nie zwrócił adresu przekierowania do banku."
      );
    }

    return { url: authUrl, state };
  },
});

export const completeAuthSession = action({
  args: {
    code: v.string(),
    state: v.optional(v.string()),
  },
  handler: async (
    ctx,
    { code, state }
  ): Promise<{
    connectionId: Id<"enableBankingConnections">;
    sessionId: string;
    accountsCount: number;
  }> => {
    const userId = (await ctx.runQuery(internal.enableBankingDb.assertFinanseAccess, {
      action: "update",
    })) as Id<"users">;

    let aspspName = "Bank";
    let aspspCountry = "PL";

    if (state) {
      const consumed = (await ctx.runMutation(
        internal.enableBankingDb.consumeAuthState,
        { state }
      )) as { aspspName: string; aspspCountry: string } | null;
      if (!consumed) {
        throw new ConvexError(
          "Nieprawidłowy lub wygasły parametr state autoryzacji."
        );
      }
      aspspName = consumed.aspspName;
      aspspCountry = consumed.aspspCountry;
    }

    const sessionRes = await enableBankingFetch<{
      session_id: string;
      access?: { valid_until?: string };
      aspsp?: { name?: string; country?: string };
      accounts?: Array<{
        uid: string;
        account_id?: { iban?: string };
        currency?: string;
        name?: string;
      }>;
    }>("/sessions", {
      method: "POST",
      body: { code },
    });

    if (!sessionRes.session_id) {
      throw new ConvexError("Enable Banking nie zwrócił identyfikatora sesji.");
    }

    const accounts = (sessionRes.accounts ?? []).map((acc) => ({
      uid: acc.uid,
      iban: acc.account_id?.iban,
      currency: acc.currency,
      name: acc.name,
    }));

    const connectionId = (await ctx.runMutation(
      internal.enableBankingDb.saveConnection,
      {
        sessionId: sessionRes.session_id,
        aspspName: sessionRes.aspsp?.name ?? aspspName,
        aspspCountry: sessionRes.aspsp?.country ?? aspspCountry,
        validUntil:
          sessionRes.access?.valid_until ??
          new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
        accounts,
        createdBy: userId,
      }
    )) as Id<"enableBankingConnections">;

    return {
      connectionId,
      sessionId: sessionRes.session_id,
      accountsCount: accounts.length,
    };
  },
});

type RawEnableBankingTransaction = {
  entry_reference?: string;
  transaction_id?: string;
  booking_date?: string;
  value_date?: string;
  transaction_date?: string;
  credit_debit_indicator?: string;
  status?: string;
  debtor?: { name?: string };
  debtor_account?: { iban?: string };
  remittance_information?: string[];
  transaction_amount?: { amount?: string; currency?: string };
};

function buildExternalTxId(
  accountUid: string,
  tx: RawEnableBankingTransaction
): string {
  if (tx.entry_reference) {
    return `${accountUid}:${tx.entry_reference}`;
  }
  if (tx.transaction_id) {
    return `${accountUid}:${tx.transaction_id}`;
  }
  const fingerprint = JSON.stringify([
    accountUid,
    tx.booking_date ?? tx.transaction_date ?? "",
    tx.transaction_amount?.amount ?? "",
    tx.transaction_amount?.currency ?? "",
    tx.debtor?.name ?? "",
    tx.remittance_information ?? [],
  ]);
  const hash = crypto.createHash("sha256").update(fingerprint).digest("hex").slice(0, 24);
  return `${accountUid}:hash:${hash}`;
}

export const syncBankTransactions = action({
  args: {
    connectionId: v.optional(v.id("enableBankingConnections")),
    daysBack: v.optional(v.number()),
  },
  handler: async (ctx, { connectionId, daysBack }) => {
    await ctx.runQuery(internal.enableBankingDb.assertFinanseAccess, {
      action: "update",
    });

    const connections = await ctx.runQuery(
      internal.enableBankingDb.getActiveConnectionsInternal,
      { connectionId }
    );

    if (connections.length === 0) {
      throw new ConvexError(
        "Brak aktywnego połączenia bankowego. Połącz najpierw bank w zakładce Finanse."
      );
    }

    const lookbackDays = Math.min(Math.max(daysBack ?? 90, 1), 365);
    const dateFrom = new Date(
      Date.now() - lookbackDays * 24 * 60 * 60 * 1000
    )
      .toISOString()
      .slice(0, 10);

    let totalInserted = 0;
    let totalUpdated = 0;
    let fetchedCount = 0;

    for (const conn of connections) {
      const normalizedBatch: Array<{
        accountUid: string;
        externalId: string;
        bookingDate: string;
        valueDate?: string;
        amount: number;
        currency: string;
        creditDebitIndicator: string;
        status: string;
        debtorName?: string;
        debtorIban?: string;
        remittanceInformation: string;
      }> = [];

      for (const account of conn.accounts) {
        let continuationKey: string | undefined;
        let pageGuard = 0;

        do {
          pageGuard++;
          const params = new URLSearchParams({
            date_from: dateFrom,
          });
          if (continuationKey) {
            params.set("continuation_key", continuationKey);
          }

          const res = await enableBankingFetch<{
            transactions?: RawEnableBankingTransaction[];
            continuation_key?: string;
          }>(`/accounts/${encodeURIComponent(account.uid)}/transactions?${params.toString()}`);

          for (const tx of res.transactions ?? []) {
            const rawAmount = Number(tx.transaction_amount?.amount ?? "0");
            if (!Number.isFinite(rawAmount)) continue;

            const bookingDate =
              tx.booking_date ??
              tx.transaction_date ??
              tx.value_date ??
              new Date().toISOString().slice(0, 10);

            normalizedBatch.push({
              accountUid: account.uid,
              externalId: buildExternalTxId(account.uid, tx),
              bookingDate,
              valueDate: tx.value_date,
              amount: Math.abs(rawAmount),
              currency: tx.transaction_amount?.currency ?? account.currency ?? "PLN",
              creditDebitIndicator: tx.credit_debit_indicator ?? "CRDT",
              status: tx.status ?? "BOOK",
              debtorName: tx.debtor?.name,
              debtorIban: tx.debtor_account?.iban,
              remittanceInformation: (tx.remittance_information ?? [])
                .filter(Boolean)
                .join(" "),
            });
            fetchedCount++;
          }

          continuationKey = res.continuation_key;
        } while (continuationKey && pageGuard < 10);
      }

      if (normalizedBatch.length > 0) {
        const res = await ctx.runMutation(
          internal.enableBankingDb.upsertTransactions,
          {
            connectionId: conn._id,
            transactions: normalizedBatch,
          }
        );
        totalInserted += res.inserted;
        totalUpdated += res.updated;
      } else {
        await ctx.runMutation(internal.enableBankingDb.upsertTransactions, {
          connectionId: conn._id,
          transactions: [],
        });
      }
    }

    return {
      fetchedCount,
      inserted: totalInserted,
      updated: totalUpdated,
    };
  },
});
