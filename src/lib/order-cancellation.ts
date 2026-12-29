import "server-only";

import type { Prisma } from "@prisma/client";
import { restoreOrderReward } from "./customer-club";
import { refundWalletOrder } from "./customer-wallet";
import { AppError } from "./errors";
import { releaseOrderInventory } from "./inventory";
import { canTransitionOrderStatus, canVoidPosBill } from "./kitchen-order-status";
import { staffPermissions } from "./staff-permission-options";

export async function assignRefundFollowup(tx: Prisma.TransactionClient, restaurantId: string, orderId: string) {
  const [shift, members] = await Promise.all([
    tx.posShift.findFirst({ where: { restaurantId, status: "OPEN" }, select: { openedByUserId: true } }),
    tx.restaurantUser.findMany({
      where: { restaurantId, isActive: true, user: { isActive: true }, role: { in: ["RESTAURANT_OWNER", "STAFF"] } },
      select: { userId: true, role: true, permissions: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  ]);
  const eligible = members.filter(member => {
    const rights = staffPermissions(member.role, member.permissions);
    return rights.refunds && rights.payments;
  });
  const assignee = eligible.find(member => member.userId === shift?.openedByUserId) ?? eligible.find(member => member.role === "RESTAURANT_OWNER") ?? eligible[0];
  if (assignee) await tx.order.updateMany({ where: { id: orderId, restaurantId, refundFollowupUserId: null }, data: { refundFollowupUserId: assignee.userId } });
}

export async function cancelOrderWithPayments(tx: Prisma.TransactionClient, input: {
  restaurantId: string; actorUserId: string; orderId: string; status: "CANCELLED" | "REJECTED"; posReason?: string;
}) {
  const { restaurantId, actorUserId, orderId, status, posReason } = input;
  await tx.$queryRaw`SELECT id FROM orders WHERE id=${orderId} AND "restaurantId"=${restaurantId} FOR UPDATE`;
  const order = await tx.order.findFirst({ where: { restaurantId, id: orderId }, select: {
    id: true, restaurantId: true, tableId: true, status: true, updatedAt: true,
    payments: { where: { restaurantId, status: "SUCCEEDED", amountInCents: { gt: 0 }, provider: { not: "WALLET" } }, select: { id: true } },
  } });
  if (!order) throw new AppError({ code: "NOT_FOUND", module: "order", severity: "LOW", status: 404, message: "سفارش در این رستوران پیدا نشد." });
  if (await tx.deviceJob.findUnique({where:{pendingOrderId:orderId},select:{id:true}})) throw new AppError({code:"INVALID_TRANSITION",module:"order",severity:"LOW",status:409,message:"نتیجهٔ کارت‌خوان را پیش از لغو تطبیق دهید."});
  const allowed = posReason !== undefined && status === "CANCELLED"
    ? order.status === status || canVoidPosBill(order.status)
    : canTransitionOrderStatus(order.status, status);
  if (!allowed) throw new AppError({ code: "INVALID_TRANSITION", module: "order", severity: "LOW", status: 409, message: "این تغییر وضعیت برای سفارش مجاز نیست." });
  const { payments, ...current } = order;
  const refundPending = payments.length > 0;
  if (current.status === status) return { ...current, changed: false, refundPending };

  await releaseOrderInventory(tx, restaurantId, orderId, ["DRAFT", "NEW", "PLACED", "ACCEPTED"].includes(current.status));
  await restoreOrderReward(tx, restaurantId, orderId);
  await refundWalletOrder(tx, restaurantId, orderId);
  await tx.payment.updateMany({ where: { restaurantId, orderId, status: "PENDING" }, data: { status: "CANCELED" } });
  if (refundPending) {
    await tx.payment.updateMany({ where: { restaurantId, orderId, id: { in: payments.map(payment => payment.id) }, orderReviewReason: null }, data: { orderReviewReason: "ORDER_CANCELED" } });
    await assignRefundFollowup(tx, restaurantId, orderId);
  }

  const closed = await tx.order.update({ where: { id_restaurantId: { id: orderId, restaurantId } }, data: { status }, select: {
    id: true, restaurantId: true, tableId: true, status: true, updatedAt: true,
  } });
  await tx.courierPosition.deleteMany({ where: { orderId, restaurantId } });
  await tx.auditLog.create({ data: {
    restaurantId, actorUserId, entityType: "Order", entityId: orderId, action: posReason ? "pos.bill_voided" : "order.status_changed",
    metadata: { from: current.status, to: status, refundReceipts: payments.length, ...(posReason ? { reason: posReason, previousStatus: current.status } : {}) },
  } });
  return { ...closed, changed: true, refundPending };
}
