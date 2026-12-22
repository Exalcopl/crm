#!/usr/bin/env node
/**
 * Test automatyczny — weryfikacja algorytmu dopasowania płatności, generowania JWT RS256
 * oraz operacji zapisu/odczytu w bazie Convex (tabele financeInvoices, bankTransactions,
 * enableBankingConnections, invoicePaymentVerifications).
 *
 * Uruchamianie: npx tsx scripts/test-finance-verification.ts
 */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  containsInvoiceNumber,
  isDebtorMatchingBuyer,
  matchInvoicesWithTransactions,
} from "../convex/financeMatching";
import {
  saveConnectionCore,
  upsertTransactionsCore,
  runPaymentVerificationCore,
  upsertFinanceInvoicesCore,
} from "../convex/financeCore";
import { createEnableBankingJwt } from "../convex/financeJwt";

// Prosty mock ctx.db obsługujący insert, patch, get, query + withIndex/order/collect
function createMockDb() {
  const tables = new Map<string, Array<Record<string, unknown>>>();
  let seq = 1;

  const ensureTable = (name: string) => {
    if (!tables.has(name)) tables.set(name, []);
    return tables.get(name)!;
  };

  const db = {
    async insert(table: string, doc: Record<string, unknown>) {
      const id = `${table}_${seq++}`;
      ensureTable(table).push({ _id: id, _creationTime: Date.now(), ...doc });
      return id;
    },
    async get(id: string) {
      for (const rows of tables.values()) {
        const found = rows.find((r) => r._id === id);
        if (found) return found;
      }
      return null;
    },
    async patch(id: string, patch: Record<string, unknown>) {
      const doc = await db.get(id);
      if (!doc) throw new Error(`Missing doc ${id}`);
      Object.assign(doc, patch);
    },
    query(table: string) {
      let rows = [...ensureTable(table)];
      const builder = {
        withIndex(
          _indexName: string,
          cb: (q: { eq: (field: string, val: unknown) => unknown }) => unknown
        ) {
          const filters: Array<[string, unknown]> = [];
          const q = {
            eq(field: string, val: unknown) {
              filters.push([field, val]);
              return q;
            },
          };
          cb(q);
          rows = rows.filter((r) =>
            filters.every(([field, val]) => r[field] === val)
          );
          return builder;
        },
        order(dir: "asc" | "desc") {
          if (dir === "desc") rows.reverse();
          return builder;
        },
        async collect() {
          return rows;
        },
        async first() {
          return rows[0] ?? null;
        },
        async take(n: number) {
          return rows.slice(0, n);
        },
      };
      return builder;
    },
  };

  return { db, tables };
}

async function runTests() {
  console.log("1. Test generowania i weryfikacji podpisu JWT RS256...");
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const privPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const jwt = createEnableBankingJwt("test-app-id", privPem);
  const parts = jwt.split(".");
  assert.equal(parts.length, 3, "JWT musi składać się z 3 części");
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  assert.equal(header.alg, "RS256");
  assert.equal(header.kid, "test-app-id");
  assert.equal(payload.iss, "enablebanking.com");
  assert.equal(payload.aud, "api.enablebanking.com");

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  assert.equal(
    verifier.verify(publicKey, Buffer.from(parts[2], "base64url")),
    true,
    "Podpis RS256 JWT musi przejść weryfikację kluczem publicznym"
  );
  console.log("   ✅ JWT RS256 OK");

  console.log("2. Test logiki dopasowania faktur i przelewów...");
  assert.equal(
    containsInvoiceNumber("Zapłata za fakturę FV/2026/12/001 dziękujemy", "FV/2026/12/001"),
    true
  );
  assert.equal(
    isDebtorMatchingBuyer("ACME POLSKA SP. Z O.O.", "Acme Polska Spółka z o.o."),
    true
  );

  const matchResults = matchInvoicesWithTransactions(
    [
      {
        id: "inv1",
        number: "FV/2026/12/001",
        buyerName: "AluTech Sp. z o.o.",
        totalBrutto: 1230.0,
        paidAmount: 0,
        currency: "PLN",
        fakturowniaStatus: "issued",
      },
      {
        id: "inv2",
        number: "FV/2026/12/002",
        buyerName: "BudMax S.A.",
        totalBrutto: 5000.0,
        paidAmount: 0,
        currency: "PLN",
        fakturowniaStatus: "issued",
      },
      {
        id: "inv3",
        number: "FV/2026/12/003",
        buyerName: "MetalPol",
        totalBrutto: 2000.0,
        paidAmount: 0,
        currency: "PLN",
        fakturowniaStatus: "issued",
      },
      {
        id: "inv4",
        number: "FV/2026/12/004",
        buyerName: "Niezapłacony Klient",
        totalBrutto: 999.0,
        paidAmount: 0,
        currency: "PLN",
        fakturowniaStatus: "issued",
      },
    ],
    [
      {
        id: "tx1",
        amount: 1230.0,
        currency: "PLN",
        creditDebitIndicator: "CRDT",
        status: "BOOK",
        debtorName: "ALUTECH",
        remittanceInformation: "Opłata za FV/2026/12/001",
        bookingDate: "2026-12-20",
      },
      {
        id: "tx2",
        amount: 5000.0,
        currency: "PLN",
        creditDebitIndicator: "CRDT",
        status: "BOOK",
        debtorName: "BUDMAX S.A.",
        remittanceInformation: "Przelew za usługę",
        bookingDate: "2026-12-21",
      },
      {
        id: "tx3",
        amount: 1000.0,
        currency: "PLN",
        creditDebitIndicator: "CRDT",
        status: "BOOK",
        debtorName: "METALPOL",
        remittanceInformation: "Zaliczka FV/2026/12/003",
        bookingDate: "2026-12-21",
      },
    ]
  );

  assert.equal(matchResults[0].verificationStatus, "verified");
  assert.equal(matchResults[0].matchMethod, "auto_number_and_amount");
  assert.equal(matchResults[1].verificationStatus, "suggested");
  assert.equal(matchResults[1].matchMethod, "auto_amount_and_debtor");
  assert.equal(matchResults[2].verificationStatus, "discrepancy");
  assert.equal(matchResults[3].verificationStatus, "unpaid");
  console.log("   ✅ Algorytm dopasowania OK");

  console.log("3. Test zapisu i odczytu w bazie Convex (tabele finance*)...");
  const { db, tables } = createMockDb();
  const mockCtx = { db } as unknown as Parameters<typeof saveConnectionCore>[0];

  const connId = await saveConnectionCore(mockCtx, {
    sessionId: "sess-123",
    aspspName: "MOCK-BANK",
    aspspCountry: "PL",
    validUntil: "2027-03-20T00:00:00Z",
    accounts: [{ uid: "acc-1", iban: "PL001234", currency: "PLN" }],
  });

  const txRes = await upsertTransactionsCore(mockCtx, {
    connectionId: connId as never,
    transactions: [
      {
        accountUid: "acc-1",
        externalId: "acc-1:ref-1",
        bookingDate: "2026-12-22",
        amount: 2460,
        currency: "PLN",
        creditDebitIndicator: "CRDT",
        status: "BOOK",
        debtorName: "EXALCO TEST SP. Z O.O.",
        remittanceInformation: "Faktura FV/2026/12/100",
      },
    ],
  });
  assert.equal(txRes.inserted, 1);

  const invRes = await upsertFinanceInvoicesCore(mockCtx, [
    {
      fakturowniaId: 9001,
      number: "FV/2026/12/100",
      kind: "vat",
      buyerName: "Exalco Test Sp. z o.o.",
      issueDate: "2026-12-15",
      paymentTo: "2026-12-29",
      currency: "PLN",
      totalBrutto: 2460,
      paidAmount: 0,
      fakturowniaStatus: "issued",
    },
  ]);
  assert.equal(invRes.inserted, 1);

  const verRes = await runPaymentVerificationCore(mockCtx);
  assert.equal(verRes.verified, 1);
  assert.equal(tables.get("invoicePaymentVerifications")?.length, 1);
  console.log("   ✅ Zapis i odczyt w bazie Convex OK");

  console.log("\n🎉 Wszystkie testy modułu Finanse przeszły pomyślnie!");
}

runTests().catch((err) => {
  console.error("❌ Błąd testu:", err);
  process.exit(1);
});
