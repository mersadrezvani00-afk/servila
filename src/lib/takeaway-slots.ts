import "server-only";

import type { Prisma } from "@prisma/client";
import { AppError } from "./errors";
import { prisma } from "./prisma";

export const takeawayWindowSelect = { startsAt: true, endsAt: true, timeZone: true } satisfies Prisma.TakeawaySlotSelect;
export function takeawayWindow(slot: { startsAt: Date; endsAt: Date; timeZone: string }) {
  return { startsAt: slot.startsAt.toISOString(), endsAt: slot.endsAt.toISOString(), timeZone: slot.timeZone };
}

export function slotReservations(now: Date): Prisma.OrderWhereInput {
  return { OR: [
    { status: { notIn: ["DRAFT", "CANCELLED", "REJECTED", "AWAITING_PAYMENT"] } },
    { status: "AWAITING_PAYMENT", onlinePaymentExpiredAt: null, onlinePaymentExpiresAt: { gt: now } },
  ] };
}

export function kitchenReleasedWhere(now: Date): Prisma.OrderWhereInput {
  return { OR: [{ kitchenReleaseAt: null }, { kitchenReleaseAt: { lte: now } }] };
}

export function slotUnavailable(message = "بازهٔ دریافت پر، بسته یا گذشته است. بازهٔ دیگری انتخاب کنید.") {
  return new AppError({ code: "ORD_250", module: "order", status: 409, severity: "LOW", message, retryable: false });
}

export async function reserveTakeawaySlot(tx: Prisma.TransactionClient, restaurantId: string, id: string, now: Date) {
  // Updating the same row makes simultaneous bookings conflict even when their serializable snapshots differed.
  const updated = await tx.takeawaySlot.updateMany({
    where: { id, restaurantId, active: true, kitchenReleaseAt: { gt: now } },
    data: { updatedAt: now },
  });
  if (!updated.count) throw slotUnavailable();
  const slot = await tx.takeawaySlot.findUniqueOrThrow({
    where: { id_restaurantId: { id, restaurantId } },
    include: { _count: { select: { orders: { where: slotReservations(now) } } } },
  });
  if (slot._count.orders >= slot.capacity) throw slotUnavailable();
  return slot;
}

export async function publicTakeawaySlots(restaurantId: string, now = new Date()) {
  const slots = await prisma.takeawaySlot.findMany({
    where: { restaurantId, active: true, kitchenReleaseAt: { gt: now } },
    orderBy: { startsAt: "asc" },
    select: {
      ...takeawayWindowSelect, id: true, capacity: true,
      _count: { select: { orders: { where: slotReservations(now) } } },
    },
  });
  return slots.map(slot => ({ ...takeawayWindow(slot), id: slot.id, remaining: Math.max(0, slot.capacity - slot._count.orders) }));
}
