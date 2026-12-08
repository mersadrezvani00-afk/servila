import "server-only";
import type { OrderMessageSender, OrderStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { customerError } from "./customer-auth";
import { hasOrderHandoff } from "./order-feedback";
import { prisma } from "./prisma";
import { publishScopedRealtimeEvent } from "./realtime";

const messageLimit = 100;
const activeStatuses: readonly OrderStatus[] = ["NEW", "PLACED", "ACCEPTED", "PREPARING", "READY"];
export const orderMessageSelect = { id: true, sender: true, body: true, createdAt: true } as const;
export const orderMessageOrder = [{ createdAt: "asc" }, { id: "asc" }] satisfies Prisma.OrderMessageOrderByWithRelationInput[];
export const orderMessageInput = z.object({ requestId: z.uuid(), body: z.string().trim().min(1).max(600) }).strict();
export type OrderMessageInput = z.infer<typeof orderMessageInput>;
export type ConversationMessage = { id: string; sender: OrderMessageSender; body: string; createdAt: string };

export function canSendOrderMessage(order: Parameters<typeof hasOrderHandoff>[0], count: number) {
  return count < messageLimit && activeStatuses.includes(order.status) && !hasOrderHandoff(order);
}

export async function addOrderMessage(restaurantId: string, orderId: string, sender: OrderMessageSender, raw: OrderMessageInput) {
  const input = orderMessageInput.safeParse(raw);
  if (!input.success) throw customerError("پیام باید بین ۱ و ۶۰۰ نویسه باشد.");
  const { requestId, body } = input.data;
  const scope = { restaurantId, orderId };
  const { message, created } = await prisma.$transaction(async tx => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "orders" WHERE id=${orderId} AND "restaurantId"=${restaurantId} FOR UPDATE`;
    if (!locked.length) throw customerError("سفارش در دسترس نیست.", 404);
    const earlier = await tx.orderMessage.findUnique({
      where: { orderId_sender_requestId: { orderId, sender, requestId } }, select: orderMessageSelect,
    });
    if (earlier) {
      if (earlier.body !== body) throw customerError("شناسهٔ ارسال قبلاً استفاده شده است.", 409);
      return { message: earlier, created: false };
    }
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true, deliveryStatus: true, fulfillmentType: true } });
    if (!canSendOrderMessage(order, await tx.orderMessage.count({ where: scope }))) throw customerError("گفت‌وگو بسته شده است.", 409);
    const message = await tx.orderMessage.create({ data: { ...scope, requestId, sender, body }, select: orderMessageSelect });
    return { message, created: true };
  });
  if (created) {
    await publishScopedRealtimeEvent({ restaurantId, entity: "order", entityId: orderId, type: "order.updated", payload: { orderId } })
      .catch(error => console.error("Order message notification failed", error));
  }
  return { ...message, createdAt: message.createdAt.toISOString() };
}

export function markGuestMessagesRead(restaurantId: string, orderId: string, ids: string[]) {
  return prisma.orderMessage.updateMany({
    where: { restaurantId, orderId, id: { in: ids }, sender: "GUEST", staffReadAt: null },
    data: { staffReadAt: new Date() },
  });
}
