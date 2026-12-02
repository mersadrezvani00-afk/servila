import "server-only";
import type { Prisma } from "@prisma/client";
import { customerError } from "@/lib/customer-auth";

// Called only after server pricing, reward reservation and attachment, in the same transaction.
// A real zero balance is not cash revenue and must never create a gateway request.
export async function settleZeroLoyaltyOrder(tx: Prisma.TransactionClient, input: {
  restaurantId: string; orderId: string; currency: string;
  source: "PUBLIC" | "POS"; method: "CASH" | "ONLINE" | "UNPAID" | "CARD"; actorUserId?: string;
}) {
  const order = await tx.order.findFirst({ where: { id: input.orderId, restaurantId: input.restaurantId }, select: {
    id: true, currency: true, totalInCents: true, subtotalInCents: true, discountInCents: true, taxInCents: true, serviceInCents: true, customerAccountId: true,
  } });
  if (!order || !order.customerAccountId || order.currency !== input.currency || order.totalInCents !== 0 || order.discountInCents <= 0 || order.subtotalInCents + order.taxInCents + order.serviceInCents !== order.discountInCents) throw customerError("تسویهٔ بدون دریافت وجه برای این سفارش معتبر نیست.");
  const reward = await tx.customerReward.findFirst({ where: { restaurantId: input.restaurantId, customerId: order.customerAccountId, orderId: order.id, status: "REDEEMED", currency: input.currency, expiresAt: { gt: new Date() } }, select: { id: true } });
  if (!reward) throw customerError("پاداش تأییدشدهٔ این سفارش در دسترس نیست.");
  const payments = await tx.payment.findMany({ where: { restaurantId: input.restaurantId, orderId: order.id }, select: { id: true, provider: true, providerPaymentId: true, status: true, amountInCents: true, currency: true } });
  const prefix = input.source === "POS" ? "pos:loyalty:" : "loyalty:public:";
  const providerPaymentId = `${prefix}${input.method}:${order.id}`;
  if (payments.length) {
    if (payments.length === 1 && payments[0].provider === "MANUAL" && payments[0].providerPaymentId === providerPaymentId && payments[0].status === "SUCCEEDED" && payments[0].amountInCents === 0 && payments[0].currency === input.currency) return payments[0];
    throw customerError("این سفارش قبلاً سابقهٔ پرداخت دیگری دارد.");
  }
  const payment = await tx.payment.create({ data: { restaurantId: input.restaurantId, orderId: order.id, currency: input.currency, provider: "MANUAL", providerPaymentId, amountInCents: 0, status: "SUCCEEDED", paidAt: new Date() } });
  await tx.auditLog.create({ data: { restaurantId: input.restaurantId, actorUserId: input.actorUserId, action: "loyalty.zero_balance_settled", entityType: "Payment", entityId: payment.id, metadata: { orderId: order.id, rewardId: reward.id, source: input.source, discountInCents: order.discountInCents, collectedInCents: 0 } } });
  return payment;
}
