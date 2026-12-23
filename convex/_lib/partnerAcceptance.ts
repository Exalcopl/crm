/**
 * Zlecenie pochodzące od zewnętrznego partnera (przez API, posiadające partnerId)
 * wymaga ręcznej akceptacji CTA „Akceptacja” w szczegółach zlecenia,
 * zanim będzie można zmienić jego status ze statusu „nowe”.
 */
export function needsPartnerAcceptance(order: {
  partnerId?: string | null;
  status?: string | null;
  acceptanceDate?: string | null;
  partnerAcceptedAt?: number | null;
}): boolean {
  if (!order.partnerId) return false;
  if (order.status !== "nowe") return false;
  return !order.acceptanceDate && !order.partnerAcceptedAt;
}

export const PARTNER_ACCEPTANCE_REQUIRED_ERROR =
  "Zlecenie od partnera zewnętrznego wymaga najpierw akceptacji. Otwórz zlecenie i kliknij „Akceptacja” w pasku górnym.";
