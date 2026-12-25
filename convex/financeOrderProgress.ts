export interface OrderProgressOrderInput {
  _id: string;
  valueNetto: number;
  vatRate?: number;
}

export interface OrderProgressFakturowniaDocInput {
  orderId: string;
  kind: string;
  number: string;
  totalNetto: number;
  createdAt: number;
}

export interface OrderProgressInvoiceRowInput {
  orderId?: string | null;
  direction?: string;
  currency: string;
  priceNetto?: number;
  totalBrutto: number;
  paidAmount: number;
  verificationStatus: string;
  fakturowniaStatus: string;
}

export interface OrderNetSettlementProgress {
  orderNetto: number;
  orderValueSource: "fakturownia" | "crm" | "invoiced" | null;
  fakturowniaOrderNumber: string | null;
  invoicedNetto: number;
  paidNetto: number;
  paidInvoicesCount: number;
  totalSalesInvoicesCount: number;
  paidPct: number;
  invoicedPct: number;
  isOverpaid: boolean;
  currency: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function resolveInvoiceNetto(
  row: Pick<OrderProgressInvoiceRowInput, "priceNetto" | "totalBrutto">,
  fallbackVatRate = 23
): number {
  if (typeof row.priceNetto === "number" && Number.isFinite(row.priceNetto)) {
    return round2(row.priceNetto);
  }
  const safeRate =
    typeof fallbackVatRate === "number" && Number.isFinite(fallbackVatRate) && fallbackVatRate >= 0
      ? fallbackVatRate
      : 23;
  return round2(row.totalBrutto / (1 + safeRate / 100));
}

export function resolveInvoicePaidNetto(
  row: Pick<
    OrderProgressInvoiceRowInput,
    "priceNetto" | "totalBrutto" | "paidAmount" | "verificationStatus" | "fakturowniaStatus"
  >,
  fallbackVatRate = 23
): { invoiceNetto: number; paidNetto: number; isFullyPaid: boolean } {
  const invoiceNetto = resolveInvoiceNetto(row, fallbackVatRate);
  const isFullyPaid =
    row.verificationStatus === "verified" ||
    row.fakturowniaStatus === "paid" ||
    (row.totalBrutto > 0 && row.paidAmount >= row.totalBrutto - 0.01);

  if (isFullyPaid) {
    return { invoiceNetto, paidNetto: invoiceNetto, isFullyPaid: true };
  }

  if (row.paidAmount > 0 && row.totalBrutto > 0) {
    const ratio = Math.min(1, Math.max(0, row.paidAmount / row.totalBrutto));
    return {
      invoiceNetto,
      paidNetto: round2(invoiceNetto * ratio),
      isFullyPaid: false,
    };
  }

  return { invoiceNetto, paidNetto: 0, isFullyPaid: false };
}

/**
 * Wylicza postęp opłacenia zamówienia (wartość netto zamówienia z Fakturowni lub CRM
 * vs suma kwot netto zapłaconych faktur sprzedażowych przypisanych do zlecenia).
 */
export function computeOrderNetSettlementMap(
  orders: OrderProgressOrderInput[],
  crmDocs: OrderProgressFakturowniaDocInput[],
  invoiceRows: OrderProgressInvoiceRowInput[]
): Record<string, OrderNetSettlementProgress> {
  const orderById = new Map(orders.map((o) => [o._id, o]));

  // Najnowsze zamówienie Fakturowni (estimate / client_order) dla każdego zlecenia
  const primaryFakturowniaOrderByOrderId = new Map<string, OrderProgressFakturowniaDocInput>();
  for (const doc of crmDocs) {
    if (doc.kind !== "estimate" && doc.kind !== "client_order") continue;
    const prev = primaryFakturowniaOrderByOrderId.get(doc.orderId);
    if (!prev || doc.createdAt > prev.createdAt) {
      primaryFakturowniaOrderByOrderId.set(doc.orderId, doc);
    }
  }

  // Zbierz faktury sprzedażowe pogrupowane po orderId
  const salesRowsByOrderId = new Map<string, OrderProgressInvoiceRowInput[]>();
  const touchedOrderIds = new Set<string>();

  for (const row of invoiceRows) {
    if (!row.orderId) continue;
    touchedOrderIds.add(row.orderId);
    if (row.direction === "expense") continue;
    const list = salesRowsByOrderId.get(row.orderId);
    if (list) list.push(row);
    else salesRowsByOrderId.set(row.orderId, [row]);
  }

  const result: Record<string, OrderNetSettlementProgress> = {};

  for (const orderId of touchedOrderIds) {
    const order = orderById.get(orderId);
    const fkOrder = primaryFakturowniaOrderByOrderId.get(orderId);

    let orderNetto = 0;
    let orderValueSource: "fakturownia" | "crm" | "invoiced" | null = null;
    let fakturowniaOrderNumber: string | null = null;

    if (fkOrder && fkOrder.totalNetto > 0) {
      orderNetto = round2(fkOrder.totalNetto);
      orderValueSource = "fakturownia";
      fakturowniaOrderNumber = fkOrder.number;
    } else if (order && order.valueNetto > 0) {
      orderNetto = round2(order.valueNetto);
      orderValueSource = "crm";
    }

    const salesRows = salesRowsByOrderId.get(orderId) ?? [];
    const vatRate = order?.vatRate ?? 23;

    let invoicedNetto = 0;
    let paidNetto = 0;
    let paidInvoicesCount = 0;
    let currency = "PLN";

    for (const row of salesRows) {
      if (row.currency) currency = row.currency;
      const { invoiceNetto, paidNetto: rowPaidNetto, isFullyPaid } =
        resolveInvoicePaidNetto(row, vatRate);
      invoicedNetto += invoiceNetto;
      paidNetto += rowPaidNetto;
      if (isFullyPaid) paidInvoicesCount += 1;
    }

    invoicedNetto = round2(invoicedNetto);
    paidNetto = round2(paidNetto);

    if (orderNetto <= 0 && invoicedNetto > 0) {
      orderNetto = invoicedNetto;
      orderValueSource = "invoiced";
    }

    const paidPct = orderNetto > 0 ? Math.round((paidNetto / orderNetto) * 100) : 0;
    const invoicedPct =
      orderNetto > 0 ? Math.round((invoicedNetto / orderNetto) * 100) : 0;
    const isOverpaid = orderNetto > 0 && paidNetto > orderNetto + 0.01;

    result[orderId] = {
      orderNetto,
      orderValueSource,
      fakturowniaOrderNumber,
      invoicedNetto,
      paidNetto,
      paidInvoicesCount,
      totalSalesInvoicesCount: salesRows.length,
      paidPct,
      invoicedPct,
      isOverpaid,
      currency,
    };
  }

  return result;
}
