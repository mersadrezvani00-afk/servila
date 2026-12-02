import type { OrderPaymentReviewReason, PosRefundMethod, Prisma } from "@prisma/client";
import { formatDisplayLabel, formatLocalizedDateTime, formatOrderMoney } from "./localization";
import { qrCashReceiptPrefix } from "./qr-cash-bill";

export const orderPaymentReviewLabels: Record<OrderPaymentReviewReason, string> = {
  LATE: "دریافت پس از پایان مهلت رزرو سفارش",
  DUPLICATE: "دریافت اضافه برای سفارش قبلاً پرداخت‌شده",
  AMOUNT_MISMATCH: "اختلاف مبلغ یا واحد پول دریافت و فاکتور سفارش",
  ORDER_CANCELED: "وجه دریافت‌شده برای سفارش لغو یا ردشده",
};

export const refundMethodLabels: Record<PosRefundMethod, string> = {
  CASH: "نقدی", CARD: "کارتخوان", BANK_TRANSFER: "انتقال بانکی", GATEWAY: "درگاه پرداخت",
};

type RefundablePayment = { status: string; amountInCents: number; orderReviewReason?: OrderPaymentReviewReason | null };

type RecordedRefund = {
  amountInCents: number;
  currency: string;
  provider: string;
  refundMethod: PosRefundMethod | null;
  createdAt: Date | string;
};

export type ReceiptPayment = RefundablePayment & {
  id: string;
  currency: string;
  provider: string;
  createdAt: Date | string;
  paidAt?: Date | string | null;
  posRefund?: RecordedRefund | null;
};

export const receiptPaymentSelect = {
  id: true,
  amountInCents: true,
  currency: true,
  provider: true,
  status: true,
  orderReviewReason: true,
  createdAt: true,
  paidAt: true,
  posRefund: { select: { amountInCents: true, currency: true, provider: true, refundMethod: true, createdAt: true } },
} satisfies Prisma.PaymentSelect;

type ReceiptAmount = { currency: string; amountInCents: number };
type ReceiptRefund = ReceiptAmount & { method: string; occurredAt: Date | string | null };
type ReceiptLine<T extends ReceiptPayment = ReceiptPayment> = { payment: T; refund: ReceiptRefund | null };
type ReceiptCurrencyTotals = { currency: string; received: number; refunded: number; net: number };
type ReceiptStatus = "REFUND_REVIEW" | "CURRENCY_REVIEW" | "PARTIALLY_REFUNDED" | "REFUNDED" | "PAID" | "PARTIALLY_PAID" | "PENDING" | "UNPAID";

function receiptStatus(
  order: { totalInCents: number; status: string; payments: readonly ReceiptPayment[] },
  invoiceTotals: ReceiptCurrencyTotals | null,
  lines: readonly ReceiptLine[],
  currencyNeedsReview: boolean,
): ReceiptStatus {
  if (order.payments.some(payment => refundReviewReason(order.status, payment))) return "REFUND_REVIEW";
  if (currencyNeedsReview || !invoiceTotals) return "CURRENCY_REVIEW";
  if (lines.some(({ refund }) => refund)) return invoiceTotals.net > 0 ? "PARTIALLY_REFUNDED" : "REFUNDED";
  if (invoiceTotals.net >= order.totalInCents && lines.some(({ payment }) => payment.status === "SUCCEEDED")) return "PAID";
  if (invoiceTotals.net > 0) return "PARTIALLY_PAID";
  return order.payments.some(payment => payment.status === "PENDING") ? "PENDING" : "UNPAID";
}

function paymentMethodLabel(provider: string) {
  return provider === "CARD" ? "کارتخوان" : formatDisplayLabel(provider);
}

export function isReceiptPayment(payment: { status: string }) {
  return payment.status === "SUCCEEDED" || payment.status === "REFUNDED";
}

function recordedRefund(payment: ReceiptPayment): ReceiptRefund | null {
  if (payment.posRefund) {
    const { amountInCents, currency, refundMethod, provider, createdAt } = payment.posRefund;
    const historicalMethod = provider === "CASH" || provider === "CARD" ? paymentMethodLabel(provider) : "روش ثبت نشده";
    return { amountInCents, currency, method: refundMethod ? refundMethodLabels[refundMethod] : historicalMethod, occurredAt: createdAt };
  }
  // Older records can carry a full refund status without a dedicated refund row.
  return payment.status === "REFUNDED"
    ? { amountInCents: payment.amountInCents, currency: payment.currency, method: "روش ثبت نشده", occurredAt: null }
    : null;
}

export function summarizeOrderReceipt<T extends ReceiptPayment>(order: {
  currency: string | null;
  totalInCents: number;
  status: string;
  payments: readonly T[];
}) {
  const lines: ReceiptLine<T>[] = order.payments.filter(isReceiptPayment).sort((left, right) =>
    new Date(left.paidAt ?? left.createdAt).getTime() - new Date(right.paidAt ?? right.createdAt).getTime() || left.id.localeCompare(right.id),
  ).map(payment => ({ payment, refund: recordedRefund(payment) }));

  const totals = new Map<string, ReceiptCurrencyTotals>();
  function forCurrency(currency: string) {
    const existing = totals.get(currency);
    if (existing) return existing;
    const initialized = { currency, received: 0, refunded: 0, net: 0 };
    totals.set(currency, initialized);
    return initialized;
  }

  const invoiceTotals = order.currency ? forCurrency(order.currency) : null;
  for (const { payment, refund } of lines) {
    forCurrency(payment.currency).received += payment.amountInCents;
    if (refund) forCurrency(refund.currency).refunded += refund.amountInCents;
  }
  for (const total of totals.values()) total.net = total.received - total.refunded;

  const currencyNeedsReview = orderCurrencyNeedsReview(order) || lines.some(({ refund }) => refund && refund.currency !== order.currency);
  const closed = order.status === "CANCELLED" || order.status === "REJECTED";
  const remaining = !invoiceTotals || currencyNeedsReview ? null : closed ? 0 : Math.max(0, order.totalInCents - invoiceTotals.net);

  return {
    currency: order.currency, invoice: order.totalInCents, lines, totals: [...totals.values()], remaining, currencyNeedsReview,
    status: receiptStatus(order, invoiceTotals, lines, currencyNeedsReview),
  };
}

export type OrderReceipt = ReturnType<typeof summarizeOrderReceipt>;

export function formatReceiptTotals(receipt: OrderReceipt, locale: string) {
  return [
    { label: "مبلغ فاکتور", value: formatOrderMoney(receipt.invoice, { currency: receipt.currency, locale }) },
    ...receipt.totals.flatMap(({ currency, received, refunded, net }) => {
      const money = (value: number) => formatOrderMoney(value, { currency, locale });
      return [
        { label: "دریافت ناخالص", value: money(received) },
        { label: "برگشت وجه", value: money(refunded) },
        { label: "دریافت خالص", value: money(net) },
      ];
    }),
    { label: "مانده فاکتور", value: receipt.remaining === null ? "واحد پول نیازمند بررسی" : formatOrderMoney(receipt.remaining, { currency: receipt.currency, locale }) },
  ];
}

export function formatReceiptLine({ payment, refund }: ReceiptLine, locale: string, timeZone: string) {
  const receiptLabel = payment.provider === "MANUAL" && payment.amountInCents === 0 ? "تسویه بدون دریافت وجه" : `دریافت · ${paymentMethodLabel(payment.provider)}`;
  const date = (value: Date | string) => formatLocalizedDateTime(value, { locale, timeZone });
  return [
    { label: receiptLabel, amount: formatOrderMoney(payment.amountInCents, { currency: payment.currency, locale }), date: date(payment.paidAt ?? payment.createdAt) },
    ...(refund ? [{ label: `برگشت · ${refund.method}`, amount: formatOrderMoney(refund.amountInCents, { currency: refund.currency, locale }), date: refund.occurredAt ? date(refund.occurredAt) : null }] : []),
  ];
}

export function orderCurrencyNeedsReview(order: { currency: string | null; payments: readonly { currency: string; status: string }[] }) {
  return !order.currency || order.payments.some(payment =>
    payment.currency !== order.currency && ["PENDING", "SUCCEEDED", "REFUNDED"].includes(payment.status),
  );
}

export function refundReviewReason(orderStatus: string | undefined, payment: RefundablePayment) {
  if (payment.status !== "SUCCEEDED" || payment.amountInCents <= 0) return null;
  return payment.orderReviewReason ?? (orderStatus === "CANCELLED" || orderStatus === "REJECTED" ? "ORDER_CANCELED" : null);
}

export function posReceiptRefundMethod(payment: { provider: string; providerPaymentId: string | null }) {
  const key = payment.providerPaymentId;
  if (!(key?.startsWith("pos:") || key?.startsWith(qrCashReceiptPrefix))) return null;
  return payment.provider === "CASH" || payment.provider === "CARD" ? payment.provider : null;
}

export function orderRefundReviewFilter(restaurantId: string): Prisma.OrderWhereInput {
  const received = { restaurantId, status: "SUCCEEDED", amountInCents: { gt: 0 } } satisfies Prisma.PaymentWhereInput;
  return { OR: [
    { payments: { some: { ...received, orderReviewReason: { not: null } } } },
    { status: { in: ["CANCELLED", "REJECTED"] }, payments: { some: received } },
  ] };
}

export function orderPaymentSummary(order: { totalInCents: number; status?: string; payments: (RefundablePayment & { currency: string })[] }, currency: string | null) {
  const payments = order.payments.filter(payment => payment.currency === currency), received = payments.filter(payment => payment.status === "SUCCEEDED").reduce((sum, payment) => sum + payment.amountInCents, 0);
  const refunded = payments.some(payment => payment.status === "REFUNDED");
  const refundPending = order.payments.some(payment => refundReviewReason(order.status, payment));
  const closed = order.status === "CANCELLED" || order.status === "REJECTED";
  const currencyNeedsReview = orderCurrencyNeedsReview({ currency, payments: order.payments });
  return { received, remaining: closed || currencyNeedsReview ? 0 : Math.max(0, order.totalInCents - received), refundPending,
    label: refundPending ? "نیازمند پیگیری برگشت وجه" : currencyNeedsReview ? "واحد پول نیازمند بررسی" : refunded ? "دارای برگشت وجه" : received >= order.totalInCents && payments.some(payment => payment.status === "SUCCEEDED") ? "تسویه‌شده" : received > 0 ? "بخشی پرداخت‌شده" : payments.some(payment => payment.status === "PENDING") ? "در انتظار پرداخت" : "پرداخت موفقی ثبت نشده" };
}
