export interface MatchableInvoice {
  id: string;
  number: string;
  buyerName: string;
  totalBrutto: number;
  paidAmount: number;
  currency: string;
  fakturowniaStatus: string;
}

export interface MatchableTransaction {
  id: string;
  amount: number;
  currency: string;
  creditDebitIndicator: string;
  status: string;
  debtorName?: string;
  remittanceInformation: string;
  bookingDate: string;
}

export interface InvoiceMatchResult {
  financeInvoiceId: string;
  bankTransactionId?: string;
  verificationStatus: "verified" | "suggested" | "unpaid" | "discrepancy";
  matchMethod:
    | "auto_number_and_amount"
    | "auto_amount_and_debtor"
    | "fakturownia_only"
    | "none";
  matchedAmount: number;
}

export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function normalizeInvoiceNumber(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function extractCompanyTokens(name: string): string[] {
  const stopWords = new Set([
    "sp",
    "z",
    "oo",
    "o",
    "sa",
    "sc",
    "spolka",
    "ograniczona",
    "odpowiedzialnoscia",
    "komandytowa",
    "jawna",
    "akcyjna",
    "ph",
    "phu",
    "fhu",
    "firma",
  ]);
  return normalizeText(name)
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !stopWords.has(t));
}

export function containsInvoiceNumber(
  remittanceInformation: string,
  invoiceNumber: string
): boolean {
  const normInv = normalizeInvoiceNumber(invoiceNumber);
  if (normInv.length < 4) return false;
  const normRemittance = normalizeInvoiceNumber(remittanceInformation);
  return normRemittance.includes(normInv);
}

export function isDebtorMatchingBuyer(
  debtorName: string | undefined,
  buyerName: string
): boolean {
  if (!debtorName) return false;
  const normDebtor = normalizeText(debtorName);
  const normBuyer = normalizeText(buyerName);
  if (!normDebtor || !normBuyer) return false;
  if (normDebtor.includes(normBuyer) || normBuyer.includes(normDebtor)) {
    return true;
  }
  const buyerTokens = extractCompanyTokens(buyerName);
  const debtorTokens = new Set(extractCompanyTokens(debtorName));
  if (buyerTokens.length === 0) return false;

  let overlap = 0;
  for (const token of buyerTokens) {
    if (debtorTokens.has(token)) overlap++;
  }
  return overlap >= Math.min(2, buyerTokens.length);
}

export function matchInvoicesWithTransactions(
  invoices: MatchableInvoice[],
  transactions: MatchableTransaction[]
): InvoiceMatchResult[] {
  const creditTxs = transactions.filter(
    (t) => t.creditDebitIndicator === "CRDT"
  );
  const usedTxIds = new Set<string>();
  const results: InvoiceMatchResult[] = [];

  for (const inv of invoices) {
    const remaining = Math.max(0, Number((inv.totalBrutto - inv.paidAmount).toFixed(2)));
    const expectedAmount = remaining > 0.01 ? remaining : inv.totalBrutto;
    const invCurrency = (inv.currency || "PLN").toUpperCase();

    // 1. Szukamy dokładnego dopasowania: numer faktury w tytule + zgodna kwota
    const exactMatch = creditTxs.find((tx) => {
      if (usedTxIds.has(tx.id)) return false;
      if (tx.currency.toUpperCase() !== invCurrency) return false;
      const amountOk =
        Math.abs(tx.amount - expectedAmount) <= 0.01 ||
        Math.abs(tx.amount - inv.totalBrutto) <= 0.01;
      return amountOk && containsInvoiceNumber(tx.remittanceInformation, inv.number);
    });

    if (exactMatch) {
      usedTxIds.add(exactMatch.id);
      results.push({
        financeInvoiceId: inv.id,
        bankTransactionId: exactMatch.id,
        verificationStatus: "verified",
        matchMethod: "auto_number_and_amount",
        matchedAmount: exactMatch.amount,
      });
      continue;
    }

    // 2. Numer faktury w tytule, ale inna kwota (np. niedopłata / zaliczka)
    const numberOnlyMatch = creditTxs.find((tx) => {
      if (usedTxIds.has(tx.id)) return false;
      if (tx.currency.toUpperCase() !== invCurrency) return false;
      return containsInvoiceNumber(tx.remittanceInformation, inv.number);
    });

    if (numberOnlyMatch) {
      usedTxIds.add(numberOnlyMatch.id);
      results.push({
        financeInvoiceId: inv.id,
        bankTransactionId: numberOnlyMatch.id,
        verificationStatus: "discrepancy",
        matchMethod: "auto_number_and_amount",
        matchedAmount: numberOnlyMatch.amount,
      });
      continue;
    }

    // 3. Zgodna kwota + dopasowanie nazwy kontrahenta
    const fuzzyMatch = creditTxs.find((tx) => {
      if (usedTxIds.has(tx.id)) return false;
      if (tx.currency.toUpperCase() !== invCurrency) return false;
      const amountOk =
        Math.abs(tx.amount - expectedAmount) <= 0.01 ||
        Math.abs(tx.amount - inv.totalBrutto) <= 0.01;
      return amountOk && isDebtorMatchingBuyer(tx.debtorName, inv.buyerName);
    });

    if (fuzzyMatch) {
      usedTxIds.add(fuzzyMatch.id);
      results.push({
        financeInvoiceId: inv.id,
        bankTransactionId: fuzzyMatch.id,
        verificationStatus: "suggested",
        matchMethod: "auto_amount_and_debtor",
        matchedAmount: fuzzyMatch.amount,
      });
      continue;
    }

    // 4. Brak przelewu w banku, ale faktura oznaczona jako opłacona w Fakturowni
    if (inv.fakturowniaStatus === "paid") {
      results.push({
        financeInvoiceId: inv.id,
        verificationStatus: "verified",
        matchMethod: "fakturownia_only",
        matchedAmount: inv.paidAmount || inv.totalBrutto,
      });
      continue;
    }

    results.push({
      financeInvoiceId: inv.id,
      verificationStatus: "unpaid",
      matchMethod: "none",
      matchedAmount: 0,
    });
  }

  return results;
}
