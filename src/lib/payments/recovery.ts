import { randomUUID } from "node:crypto";
import type { PaymentStatus } from "@prisma/client";

import { PaymentProviderError } from "@/lib/payments/provider";
import { resolvePaymentRuntimeForRestaurant } from "@/lib/payments/provider-registry";
import {
  startOrderPayment,
  startSubscriptionPayment,
  type PaymentStartResult,
} from "@/lib/payments/service";
import { prisma } from "@/lib/prisma";
import { scopedPaymentWhere } from "@/lib/tenant-scope";
import { onlineOrderWindowEnded, releaseOnlineOrderHold, withPaymentTransaction } from "@/lib/payments/order-hold";

import {PAYMENT_PENDING_TTL_MINUTES} from "./pending-ttl";
export {PAYMENT_PENDING_TTL_MINUTES};
export const PAYMENT_RECOVERY_SCAN_INTERVAL_MINUTES = 5;

const pendingTtlMs = PAYMENT_PENDING_TTL_MINUTES * 60_000;
const scanIntervalMs = PAYMENT_RECOVERY_SCAN_INTERVAL_MINUTES * 60_000;
const retryableFailurePattern =
  /(PAY_502|ZARINPAL_CONNECTION_ERROR|ZARINPAL_HTTP_ERROR|NETWORK|TIMEOUT|TIMED OUT|ECONN|FETCH FAILED|PAYMENT_RECOVERY_EXPIRED)/i;

const recoveryState = globalThis as typeof globalThis & {
  __menuPilotPaymentRecoveryScans?: Map<string, number>;
};

function scanRegistry() {
  recoveryState.__menuPilotPaymentRecoveryScans ??= new Map();
  return recoveryState.__menuPilotPaymentRecoveryScans;
}

function traceId() {
  return randomUUID();
}

export function isPaymentRetryable(payment: {
  reservationId?: string|null;
  walletPurchaseId?: string|null;
  failureReason: string | null;
  provider: string;
  status: PaymentStatus;
}) {
  if (payment.reservationId || payment.walletPurchaseId || payment.provider !== "ZARINPAL") return false;
  if (
    payment.failureReason?.startsWith("PAYMENT_RECOVERY_RETRY_IN_PROGRESS:") ||
    payment.failureReason?.startsWith("PAYMENT_RECOVERY_RETRIED:")
  ) {
    return false;
  }
  if (payment.status === "EXPIRED") {
    return retryableFailurePattern.test(payment.failureReason ?? "");
  }
  return (
    payment.status === "FAILED" &&
    retryableFailurePattern.test(payment.failureReason ?? "")
  );
}

export async function expireAbandonedOnlineOrders(input: {
  now?: Date;
  restaurantId?: string;
} = {}) {
  const now = input.now ?? new Date();
  const abandoned = await prisma.order.findMany({
    where: { restaurantId: input.restaurantId, status: "AWAITING_PAYMENT", onlinePaymentExpiresAt: { lte: now } },
    select: { id: true, restaurantId: true },
    orderBy: [{ onlinePaymentExpiresAt: "asc" }, { id: "asc" }],
    take: 500,
  });
  let expiredPayments = 0;
  let expiredOrders = 0;
  for (const order of abandoned) {
    const result = await withPaymentTransaction(tx => releaseOnlineOrderHold(tx, order, now));
    if (result.changed) expiredOrders += 1;
    expiredPayments += result.expiredPayments;
  }
  return { expiredOrders, expiredPayments };
}

export async function expireStalePayments(input: {
  now?: Date;
  restaurantId?: string;
}) {
  const now = input.now ?? new Date();
  const cutoff = new Date(now.getTime() - pendingTtlMs);
  const { expiredOrders, expiredPayments } = await expireAbandonedOnlineOrders({ ...input, now });
  let expiredCount = expiredPayments;

  const candidates = await prisma.payment.findMany({
    where: {
      createdAt: { lt: cutoff },
      provider: "ZARINPAL",
      restaurantId: input.restaurantId,
      status: "PENDING",
      OR: [{ orderId: null }, { order: { onlinePaymentExpiresAt: null } }],
    },
    select: {
      id: true,
      restaurantId: true,
      traceId: true,
    },
    take: 500,
  });

  for (const payment of candidates) {
    const paymentTraceId = payment.traceId ?? traceId();
    const expired = await prisma.payment.updateMany({
      where: scopedPaymentWhere(payment.restaurantId, {
        id: payment.id,
        provider: "ZARINPAL",
        status: "PENDING",
      }),
      data: {
        failureReason:
          "PAYMENT_RECOVERY_EXPIRED: pending payment exceeded 15 minutes.",
        status: "EXPIRED",
        traceId: paymentTraceId,
      },
    });
    if (expired.count !== 1) continue;
    expiredCount += 1;
    await prisma.auditLog.create({
      data: {
        action: "payment.recovery_expired",
        entityId: payment.id,
        entityType: "Payment",
        metadata: {
          cutoff: cutoff.toISOString(),
          traceId: paymentTraceId,
        },
        restaurantId: payment.restaurantId,
      },
    });
  }

  return {
    cutoff: cutoff.toISOString(),
    expiredCount,
    expiredOrders,
    scannedCount: candidates.length + expiredPayments,
  };
}

export async function runPaymentRecoveryScan(input: {
  force?: boolean;
  now?: Date;
  restaurantId?: string;
}) {
  const now = input.now ?? new Date();
  const key = input.restaurantId ?? "platform";
  const previousScan = scanRegistry().get(key) ?? 0;
  if (!input.force && now.getTime() - previousScan < scanIntervalMs) {
    return {
      cutoff: new Date(now.getTime() - pendingTtlMs).toISOString(),
      expiredCount: 0,
      expiredOrders: 0,
      scannedCount: 0,
      skipped: true,
    };
  }

  scanRegistry().set(key, now.getTime());
  return {
    ...(await expireStalePayments({
      now,
      restaurantId: input.restaurantId,
    })),
    skipped: false,
  };
}

export async function ensurePaymentTraceIds(
  restaurantId: string,
  paymentIds: string[],
) {
  const uniqueIds = [...new Set(paymentIds)];
  for (const paymentId of uniqueIds) {
    await prisma.payment.updateMany({
      where: scopedPaymentWhere(restaurantId, {
        id: paymentId,
        traceId: null,
      }),
      data: { traceId: traceId() },
    });
  }
}

export async function retryRestaurantPayment(input: {
  paymentId: string;
  restaurantId: string;
  restaurantSlug: string;
  userId: string;
}): Promise<PaymentStartResult & { traceId: string }> {
  const payment = await prisma.payment.findFirst({
    where: {
      id: input.paymentId,
      restaurantId: input.restaurantId,
    },
    select: {
      failureReason: true,
      walletPurchaseId:true,
      reservationId:true,
      id: true,
      order: {
        select: {
          id: true,
          tableSessionId: true,
          onlinePaymentExpiresAt: true,
          onlinePaymentExpiredAt: true,
        },
      },
      provider: true,
      providerPaymentId: true,
      status: true,
      subscription: {
        select: {
          planId: true,
        },
      },
      traceId: true,
    },
  });

  if (!payment) {
    throw new PaymentProviderError(
      "Payment was not found.",
      "PAYMENT_NOT_FOUND",
    );
  }
  if (payment.order && onlineOrderWindowEnded(payment.order)) {
    throw new PaymentProviderError("مهلت پرداخت این سفارش پایان یافته است.", "ORDER_PAYMENT_EXPIRED");
  }
  if (!isPaymentRetryable(payment)) {
    throw new PaymentProviderError(
      "Payment is not eligible for retry.",
      "PAYMENT_RETRY_NOT_ALLOWED",
    );
  }
  if (Boolean(payment.order) === Boolean(payment.subscription)) {
    throw new PaymentProviderError(
      "Payment type is invalid.",
      "PAYMENT_TYPE_INVALID",
    );
  }

  const recoveryTraceId = payment.traceId ?? traceId();
  const originalFailureReason = payment.failureReason;
  const claimed = await prisma.payment.updateMany({
    where: {
      id: payment.id,
      failureReason: originalFailureReason,
      restaurantId: input.restaurantId,
      status: payment.status,
      traceId: payment.traceId,
    },
    data: {
      failureReason: `PAYMENT_RECOVERY_RETRY_IN_PROGRESS:${recoveryTraceId}`,
      traceId: recoveryTraceId,
    },
  });
  if (claimed.count !== 1) {
    throw new PaymentProviderError(
      "Payment retry is already in progress.",
      "PAYMENT_RETRY_IN_PROGRESS",
    );
  }

  try {
    if (
      payment.status === "EXPIRED" &&
      payment.providerPaymentId &&
      !payment.providerPaymentId.startsWith("init:")
    ) {
      const runtime = await resolvePaymentRuntimeForRestaurant(
        input.restaurantId,
      );
      const reopened = await prisma.payment.updateMany({
        where: scopedPaymentWhere(input.restaurantId, {
          failureReason: `PAYMENT_RECOVERY_RETRY_IN_PROGRESS:${recoveryTraceId}`,
          id: payment.id,
          status: "EXPIRED",
        }),
        data: {
          failureReason: null,
          status: "PENDING",
        },
      });
      if (reopened.count !== 1) {
        throw new PaymentProviderError(
          "Payment status changed while retrying.",
          "PAYMENT_RETRY_STALE",
        );
      }
      await prisma.auditLog.create({
        data: {
          action: "payment.recovery_reopened",
          actorUserId: input.userId,
          entityId: payment.id,
          entityType: "Payment",
          metadata: {
            authority: payment.providerPaymentId,
            traceId: recoveryTraceId,
          },
          restaurantId: input.restaurantId,
        },
      });
      return {
        authority: payment.providerPaymentId,
        paymentId: payment.id,
        paymentUrl: `${runtime.gatewayBaseUrl}/${encodeURIComponent(payment.providerPaymentId)}`,
        traceId: recoveryTraceId,
      };
    }

    const result = payment.order
      ? await startOrderPayment({
          orderId: payment.order.id,
          restaurantSlug: input.restaurantSlug,
          ...(payment.order.tableSessionId
            ? { tableSessionId: payment.order.tableSessionId }
            : {}),
        })
      : await startSubscriptionPayment({
          planId: payment.subscription!.planId,
          restaurantId: input.restaurantId,
        });

    await prisma.$transaction([
      prisma.payment.updateMany({
        where: scopedPaymentWhere(input.restaurantId, {
          id: result.paymentId,
        }),
        data: { traceId: recoveryTraceId },
      }),
      prisma.payment.updateMany({
        where: scopedPaymentWhere(input.restaurantId, {
          id: payment.id,
        }),
        data: {
          failureReason: `PAYMENT_RECOVERY_RETRIED:${result.paymentId}`,
        },
      }),
      prisma.auditLog.create({
        data: {
          action: "payment.recovery_retried",
          actorUserId: input.userId,
          entityId: payment.id,
          entityType: "Payment",
          metadata: {
            replacementPaymentId: result.paymentId,
            traceId: recoveryTraceId,
          },
          restaurantId: input.restaurantId,
        },
      }),
    ]);

    return { ...result, traceId: recoveryTraceId };
  } catch (error) {
    await prisma.payment.updateMany({
      where: scopedPaymentWhere(input.restaurantId, {
        failureReason: `PAYMENT_RECOVERY_RETRY_IN_PROGRESS:${recoveryTraceId}`,
        id: payment.id,
        status: payment.status,
      }),
      data: {
        failureReason: originalFailureReason,
      },
    });
    throw error;
  }
}
