import "server-only";

import type { Prisma } from "@prisma/client";

import { inventoryDay } from "@/lib/inventory-options";
import { LATE_ORDER_MINUTES, OPEN_KITCHEN_ORDER_STATUSES } from "@/lib/kitchen-order-status";
import { summarizeOrderReceipt, type ReceiptPayment } from "@/lib/order-payment-summary";
import { getRestaurantPlanFeatureState } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { pendingQrCashOrders, qrCashBill } from "@/lib/qr-cash-bill";

export function lateOrderWhere(now = new Date()): Prisma.OrderWhereInput {
  const cutoff = new Date(now.getTime() - LATE_ORDER_MINUTES * 60_000);
  return {
    status: { in: [...OPEN_KITCHEN_ORDER_STATUSES] },
    OR: [{ kitchenReleaseAt: null, createdAt: { lte: cutoff } }, { kitchenReleaseAt: { lte: cutoff } }],
  };
}

const closedBillStatuses = ["CANCELLED", "REJECTED", "DRAFT", "AWAITING_PAYMENT"] as const;

type BillPayment = ReceiptPayment & { providerPaymentId: string | null; paidAt: Date | null };

export function isCollectibleBill(
  order: { status: string; payments: BillPayment[] },
  receipt: ReturnType<typeof summarizeOrderReceipt>,
  qr: ReturnType<typeof qrCashBill>,
) {
  if (closedBillStatuses.some(status => status === order.status) || receipt.remaining === null || receipt.remaining <= 0 ||
      receipt.lines.some(({ refund }) => refund !== null)) return false;

  return qr?.kind === "pending" || (
    order.payments.some(payment => payment.providerPaymentId?.startsWith("pos:")) &&
    !order.payments.some(payment => payment.provider === "ZARINPAL" || payment.provider === "STRIPE")
  );
}

export async function getOpenBillIds(restaurantId: string) {
  const orders = await prisma.order.findMany({
    where: {
      restaurantId,
      status: { notIn: [...closedBillStatuses] },
      totalInCents: { gt: 0 },
      currency: { not: null },
      OR: [
        { payments: {
          some: { restaurantId, providerPaymentId: { startsWith: "pos:" } },
          none: { restaurantId, OR: [
            { provider: { in: ["ZARINPAL", "STRIPE"] } },
            { status: "REFUNDED" },
          ] },
        } },
        pendingQrCashOrders(restaurantId),
      ],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      restaurantId: true,
      idempotencyKey: true,
      status: true,
      currency: true,
      totalInCents: true,
      _count: { select: { billParts: true } },
      payments: {
        where: { restaurantId },
        select: {
          id: true, status: true, amountInCents: true, currency: true, provider: true,
          providerPaymentId: true, createdAt: true, paidAt: true,
          posRefund: { select: { amountInCents: true, currency: true, provider: true, refundMethod: true, createdAt: true } },
        },
      },
    },
  });

  return orders.filter(order => isCollectibleBill(
    order, summarizeOrderReceipt(order), qrCashBill({ ...order, billPartCount: order._count.billParts }),
  )).map(({ id }) => id);
}

export function unverifiedOrderPaymentWhere(restaurantId: string): Prisma.PaymentWhereInput {
  return {
    restaurantId,
    provider: "ZARINPAL",
    subscriptionId: null,
    order: { is: { restaurantId } },
    status: "PENDING",
    providerPaymentId: { not: "" },
    NOT: { providerPaymentId: { startsWith: "init:" } },
  };
}

export function lowStockWhere(restaurantId: string, dayKey: string): Prisma.InventoryResourceWhereInput {
  return {
    restaurantId,
    isActive: true,
    OR: [
      { quantityMilli: { lte: prisma.inventoryResource.fields.lowStockMilli } },
      { daily: true, OR: [{ dayKey: null }, { dayKey: { not: dayKey } }] },
    ],
  };
}

export function deliveryOrdersWhere(restaurantId: string): Prisma.OrderWhereInput {
  return {
    restaurantId, fulfillmentType: "DELIVERY",
    status: { notIn: ["CANCELLED", "REJECTED", "AWAITING_PAYMENT"] },
  };
}

export function activeDeliveryStaffWhere(restaurantId: string): Prisma.RestaurantUserWhereInput {
  return { restaurantId, isActive: true, user: { isActive: true } };
}

export function openDeliveriesWhere(restaurantId: string, activeCourierIds?: string[]): Prisma.OrderWhereInput {
  const open = {
    ...deliveryOrdersWhere(restaurantId),
    OR: [{ deliveryStatus: null }, { deliveryStatus: { not: "DELIVERED" } }],
  } satisfies Prisma.OrderWhereInput;
  return activeCourierIds?.length ? {
    AND: [open, { OR: [{ courierUserId: null }, { courierUserId: { notIn: activeCourierIds } }] }],
  } : open;
}

async function countUnassignedDeliveries(restaurantId: string) {
  const staff = await prisma.restaurantUser.findMany({ where: activeDeliveryStaffWhere(restaurantId), select: { userId: true } });
  return prisma.order.count({ where: openDeliveriesWhere(restaurantId, staff.map(member => member.userId)) });
}

export async function getRestaurantFollowup(restaurantId: string, timezone: string, now = new Date()) {
  const [orders, payments] = await Promise.all([
    getRestaurantPlanFeatureState(prisma, restaurantId, "orders"),
    getRestaurantPlanFeatureState(prisma, restaurantId, "payments"),
  ]);
  const [late, openBills, unverified, lowStock, unassignedDelivery] = await Promise.all([
    orders.enabled ? prisma.order.count({ where: { restaurantId, ...lateOrderWhere(now) } }) : null,
    orders.enabled ? getOpenBillIds(restaurantId).then(ids => ids.length) : null,
    payments.enabled ? prisma.payment.count({ where: unverifiedOrderPaymentWhere(restaurantId) }) : null,
    orders.enabled ? prisma.inventoryResource.count({ where: lowStockWhere(restaurantId, inventoryDay(now, timezone)) }) : null,
    orders.enabled ? countUnassignedDeliveries(restaurantId) : null,
  ]);

  return { late, openBills, unverified, lowStock, unassignedDelivery };
}
