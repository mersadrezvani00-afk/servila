import "server-only";
import type { Prisma } from "@prisma/client";
import { AppError } from "./errors";
import { itemAvailableAt, orderingAvailability, restaurantOperations } from "./restaurant-operation-options";
import { takeawayOnClosedDate } from "./takeaway-options";
import { kitchenReleasedWhere, reserveTakeawaySlot, slotUnavailable } from "./takeaway-slots";
export const operationError = (message: string) => new AppError({ code: "ORD_240", module: "order", message, severity: "LOW", status: 409, retryable: false });
// Lock first, then count. Called inside order creation, after idempotency replay.
export async function assertOrderOperations(tx: Prisma.TransactionClient, restaurantId: string, itemIds: string[], now = new Date(), publicOrder = true, takeawaySlotId?: string) {
  await tx.$queryRaw`SELECT id FROM "Restaurant" WHERE id=${restaurantId} FOR UPDATE`;
  const restaurant = await tx.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { operationsSettings: true, timezone: true } });
  const settings = restaurantOperations(restaurant.operationsSettings), state = orderingAvailability(settings, restaurant.timezone, now);
  if (publicOrder && !state.available) throw operationError(state.reason);
  const pickup = takeawaySlotId ? await reserveTakeawaySlot(tx, restaurantId, takeawaySlotId, now) : null;
  if (pickup && takeawayOnClosedDate(pickup, settings.closedDates)) {
    throw slotUnavailable("رستوران در تاریخ بازهٔ دریافت تعطیل است. بازهٔ دیگری انتخاب کنید.");
  }
  const menuTime = pickup?.startsAt ?? now;
  if (itemIds.some(id => !itemAvailableAt(settings, id, restaurant.timezone, menuTime))) {
    throw operationError(pickup ? "یکی از آیتم‌های سبد در ساعت دریافت انتخابی قابل سفارش نیست." : "یکی از آیتم‌ها در این ساعت قابل سفارش نیست؛ سبد را تازه کنید.");
  }
  if (publicOrder && !pickup && settings.maxActiveOrders !== null && await tx.order.count({ where: {
    restaurantId,
    AND: [kitchenReleasedWhere(now), { OR: [
      { status: { in: ["NEW", "PLACED", "ACCEPTED", "PREPARING", "READY"] } },
      { status: "AWAITING_PAYMENT", onlinePaymentExpiresAt: { gt: now } },
    ] }],
  } }) >= settings.maxActiveOrders) throw operationError("ظرفیت سفارش‌گیری فعلاً پر است؛ کمی بعد دوباره تلاش کنید.");
  return { settings, pickup };
}
