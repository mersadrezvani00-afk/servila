export type PaymentPurposeInput = {
  subscriptionId?: string | null;
  reservationId?: string | null;
  orderId?: string | null;
  walletPurchaseId?: string | null;
  walletPurchase?: { kind: string } | null;
};
export function paymentPurpose(row: PaymentPurposeInput) {
  if (row.subscriptionId) return "اشتراک";
  if (row.reservationId) return "بیعانهٔ رزرو";
  if (row.walletPurchase?.kind === "GIFT") return "کارت هدیه";
  if (row.walletPurchase || row.walletPurchaseId) return "شارژ کیف پول";
  return row.orderId ? "سفارش" : "ثبت مستقل";
}
export function paymentDescription(
  row: PaymentPurposeInput & {
    order?: { orderNumber: number } | null;
    subscription?: { plan: { name: string } } | null;
  },
) {
  return row.order ? "سفارش شمارهٔ " + row.order.orderNumber : (row.subscription?.plan.name ?? paymentPurpose(row));
}
export function amountByCurrency(rows: { currency: string; amountInCents: number }[]) {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.amountInCents);
  return [...totals.entries()];
}
