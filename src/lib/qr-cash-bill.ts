import type { Prisma } from "@prisma/client";

const qrCashIntentPrefix = "qr:cash:";
export const qrCashReceiptPrefix = "qr:receipt:";
const unavailableBillStatuses = ["DRAFT", "REJECTED", "CANCELLED"] as const;

export function qrCashIntentKey(restaurantId: string, idempotencyKey: string) {
  return `${qrCashIntentPrefix}${restaurantId}:${idempotencyKey}`;
}

export const pendingQrCashPayment = {
  provider: "CASH",
  status: "PENDING",
  paidAt: null,
  OR: [{ providerPaymentId: null }, { providerPaymentId: { startsWith: qrCashIntentPrefix } }],
} satisfies Prisma.PaymentWhereInput;

export function pendingQrCashOrders(restaurantId: string): Prisma.OrderWhereInput {
  return {
    idempotencyKey: { not: null },
    totalInCents: { gt: 0 },
    status: { notIn: [...unavailableBillStatuses] },
    billParts: { none: {} },
    payments: {
      some: { restaurantId, ...pendingQrCashPayment },
      none: { restaurantId, OR: [
        { provider: { in: ["ZARINPAL", "STRIPE"] } },
        { providerPaymentId: { startsWith: "pos:" } },
        { status: { in: ["SUCCEEDED", "REFUNDED"] } },
      ] },
    },
  };
}

export function qrCashOrders(restaurantId: string): Prisma.OrderWhereInput {
  return { OR: [
    pendingQrCashOrders(restaurantId),
    { payments: { some: { restaurantId, providerPaymentId: { startsWith: qrCashReceiptPrefix } } } },
  ] };
}

type BillPayment = {
  provider: string;
  providerPaymentId: string | null;
  status: string;
  amountInCents: number;
  paidAt: Date | null;
};

export function qrCashBill<Payment extends BillPayment>(order: {
  id: string;
  restaurantId: string;
  idempotencyKey: string | null;
  status: string;
  totalInCents: number;
  payments: Payment[];
  billPartCount: number;
}) {
  const receiptKey = `${qrCashReceiptPrefix}${order.id}`;
  const receipt = order.payments.find(payment => payment.providerPaymentId === receiptKey);
  if (receipt) return { kind: "receipt" as const, payment: receipt };
  if (!order.idempotencyKey || order.totalInCents <= 0 || order.billPartCount ||
    unavailableBillStatuses.some(status => status === order.status) ||
    order.payments.some(payment => payment.provider === "ZARINPAL" || payment.provider === "STRIPE" ||
      payment.providerPaymentId?.startsWith("pos:") || payment.status === "SUCCEEDED" || payment.status === "REFUNDED")) return null;

  const intentKey = qrCashIntentKey(order.restaurantId, order.idempotencyKey);
  const intents = order.payments.filter(payment => payment.provider === "CASH" && payment.status === "PENDING" &&
    payment.paidAt === null && (payment.providerPaymentId === null || payment.providerPaymentId === intentKey));
  const intent = intents[0];
  return intents.length === 1 && intent.amountInCents === order.totalInCents ? { kind: "pending" as const, payment: intent } : null;
}
