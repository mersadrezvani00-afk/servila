import "server-only";

import { Prisma } from "@prisma/client";
import { restoreOrderReward } from "@/lib/customer-club";
import { releaseOrderInventory } from "@/lib/inventory";
import { prisma } from "@/lib/prisma";

export const ONLINE_ORDER_HOLD_MINUTES = 15;

export function onlineOrderDeadline(now: Date) {
  return new Date(now.getTime() + ONLINE_ORDER_HOLD_MINUTES * 60_000);
}

export function onlineOrderWindowEnded(order: { onlinePaymentExpiresAt: Date | null; onlinePaymentExpiredAt: Date | null }, now = new Date()) {
  return order.onlinePaymentExpiredAt !== null || (order.onlinePaymentExpiresAt !== null && order.onlinePaymentExpiresAt <= now);
}

export async function withPaymentTransaction<T>(run: (tx: Prisma.TransactionClient) => Promise<T>) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await prisma.$transaction(run, { isolationLevel: "Serializable" });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || attempt >= 2) throw error;

      const retryable = error.code === "P2034" || (error.code === "P2010" && error.meta?.code === "40001");
      if (!retryable) throw error;
    }
  }
}

export async function releaseOnlineOrderHold(tx: Prisma.TransactionClient, order: { id: string; restaurantId: string }, now: Date) {
  const { restaurantId, id } = order;
  const released = await tx.order.updateMany({
    where: { restaurantId, id, status: "AWAITING_PAYMENT" },
    data: { status: "CANCELLED", onlinePaymentExpiredAt: now },
  });
  if (!released.count) return { changed: false, expiredPayments: 0 };

  await releaseOrderInventory(tx, restaurantId, id, true, now);
  await restoreOrderReward(tx, restaurantId, id);
  const expired = await tx.payment.updateMany({
    where: { restaurantId, orderId: id, provider: "ZARINPAL", status: "PENDING" },
    data: { status: "EXPIRED", failureReason: "ORDER_PAYMENT_HOLD_EXPIRED" },
  });
  await tx.auditLog.create({ data: {
    restaurantId, entityId: id, entityType: "Order", action: "order.online_payment_hold_released",
    metadata: { releasedAt: now.toISOString(), expiredPayments: expired.count },
  } });
  return { changed: true, expiredPayments: expired.count };
}
