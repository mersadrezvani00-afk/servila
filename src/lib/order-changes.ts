import "server-only";
import type { Prisma } from "@prisma/client";
import { customerError } from "./customer-auth";
import { geoPointSchema } from "./delivery-geo";
import { reserveOrderInventory, releaseOrderInventory } from "./inventory";
import { MAX_ORDER_AMOUNT, modifierCartSchema } from "./menu-modifiers";
import { priceModifierOrder } from "./menu-modifier-orders";
import { canRequestQuantityChange, quantityChangeInput, requestedLines, type QuantityChangeInput } from "./order-change-options";
import { withPaymentTransaction } from "./payments/order-hold";
import { prisma } from "./prisma";
import { qrCashBill } from "./qr-cash-bill";
import { publishScopedRealtimeEvent } from "./realtime";
import { itemAvailableAt, quoteDelivery, restaurantOperations } from "./restaurant-operation-options";

async function lockOrder(tx: Prisma.TransactionClient, orderId: string, restaurantId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "orders" WHERE id=${orderId} AND "restaurantId"=${restaurantId} FOR UPDATE`;
  if (!rows.length) throw customerError("سفارش در دسترس نیست.", 404);
}

async function notifyOrderChange(restaurantId: string, orderId: string) {
  await publishScopedRealtimeEvent({ restaurantId, entity: "order", entityId: orderId, type: "order.updated", payload: { orderId } })
    .catch(error => console.error("Order quantity notification failed", error));
}

export async function requestOrderQuantityChange(restaurantId: string, orderId: string, raw: QuantityChangeInput) {
  const parsed = quantityChangeInput.safeParse(raw);
  if (!parsed.success) throw customerError("تعدادهای پیشنهادی معتبر نیستند.");
  const { requestId, quantities } = parsed.data;
  const result = await prisma.$transaction(async tx => {
    await lockOrder(tx, orderId, restaurantId);
    const prior = await tx.orderChangeRequest.findFirst({ where: { id: requestId, orderId, restaurantId } });
    if (prior) {
      const previous = requestedLines.parse(prior.quantities);
      if (previous.length !== quantities.length || !quantities.every(line => previous.some(row => row.itemId === line.itemId && row.quantity === line.quantity))) {
        throw customerError("شناسهٔ درخواست قبلاً استفاده شده است.", 409);
      }
      return { created: false };
    }
    const order = await tx.order.findFirstOrThrow({ where: { id: orderId, restaurantId }, include: { items: true, _count: { select: { billParts: true } } } });
    if (!canRequestQuantityChange(order) || order._count.billParts) throw customerError("ثبت درخواست اصلاح برای این سفارش در دسترس نیست.", 409);
    if (await tx.orderChangeRequest.findFirst({ where: { orderId, status: { in: ["REQUESTED", "REFUND_REVIEW"] } } })) throw customerError("یک درخواست اصلاح در انتظار بررسی است.", 409);
    if (await tx.orderChangeRequest.count({ where: { orderId } }) >= 10) throw customerError("برای اصلاح بیشتر با سالن هماهنگ کنید.", 409);
    const byId = new Map(order.items.map(item => [item.id, item]));
    const changes = quantities.map(({ itemId, quantity }) => {
      const item = byId.get(itemId);
      if (!item || item.quantity === quantity) throw customerError("فقط تعداد ردیف‌های همین سفارش را تغییر دهید.");
      return { itemId, name: item.itemNameSnapshot, before: item.quantity, quantity };
    });
    const nextById = new Map(quantities.map(row => [row.itemId, row.quantity]));
    const subtotal = order.items.reduce((sum, row) => sum + (nextById.get(row.id) ?? row.quantity) * row.unitPriceInCents, 0);
    if (!(subtotal > 0 && subtotal <= MAX_ORDER_AMOUNT)) throw customerError("سفارش باید حداقل یک ردیف با مبلغ معتبر داشته باشد.");
    await tx.orderChangeRequest.create({ data: {
      id: requestId, orderId, restaurantId, quantities: changes, orderVersion: order.updatedAt, proposedSubtotal: subtotal,
    } });
    return { created: true };
  });
  if (result.created) await notifyOrderChange(restaurantId, orderId);
  return { submitted: true };
}

export async function decideOrderQuantityChange(
  restaurantId: string, orderId: string, id: string, staffId: string, accept: boolean, note: string,
  authorize: (tx: Prisma.TransactionClient) => Promise<void>,
) {
  const result = await withPaymentTransaction(async tx => {
    await authorize(tx);
    await lockOrder(tx, orderId, restaurantId);
    const request = await tx.orderChangeRequest.findFirst({ where: { id, orderId, restaurantId } });
    if (!request) throw customerError("درخواست اصلاح پیدا نشد.", 404);
    if (request.status !== "REQUESTED") return { status: request.status, changed: false };
    const finish = async (status: "APPLIED" | "DECLINED" | "REFUND_REVIEW") => {
      await tx.orderChangeRequest.update({ where: { id }, data: { status, staffNote: note || null, decidedById: staffId, decidedAt: new Date() } });
      return { status, changed: true };
    };
    if (!accept) return finish("DECLINED");

    const order = await tx.order.findFirstOrThrow({ where: { id: orderId, restaurantId }, include: {
      items: true, payments: { where: { restaurantId } }, _count: { select: { billParts: true } },
      takeawaySlot: { select: { startsAt: true } },
      restaurant: { select: { currency: true, timezone: true, operationsSettings: true } },
    } });
    if (!canRequestQuantityChange(order) || +order.updatedAt !== +request.orderVersion) {
      throw customerError("وضعیت سفارش تغییر کرده است. درخواست را رد کنید یا با مشتری هماهنگ شوید.", 409);
    }
    if (order.payments.some(payment => payment.status === "SUCCEEDED" || payment.status === "REFUNDED")) return finish("REFUND_REVIEW");
    const cash = qrCashBill({ ...order, billPartCount: order._count.billParts });
    if (!cash || cash.kind !== "pending" || order.currency !== order.restaurant.currency || order.taxInCents !== 0 || order.serviceInCents !== order.deliveryFeeInCents) {
      throw customerError("اصلاح خودکار برای نوع پرداخت یا صورتحساب این سفارش در دسترس نیست.", 409);
    }
    const changes = new Map(requestedLines.parse(request.quantities).map(row => [row.itemId, row.quantity]));
    const active = order.items.flatMap(line => {
      const quantity = changes.get(line.id) ?? line.quantity;
      return quantity ? [{ line, quantity }] : [];
    });
    const now = new Date();
    const at = order.takeawaySlot?.startsAt ?? now;
    const operations = restaurantOperations(order.restaurant.operationsSettings);
    if (active.some(({ line, quantity }) => !line.menuItemId || (quantity > line.quantity && !itemAvailableAt(operations, line.menuItemId, order.restaurant.timezone, at)))) {
      throw customerError("یک یا چند آیتم در زمان سفارش موجود نیست.", 409);
    }
    const cart = modifierCartSchema.safeParse(active.map(({ line, quantity }) => {
      const snapshot = line.modifiersSnapshot as { options?: { groupId: string; optionId: string }[] } | null;
      return { id: line.menuItemId, quantity, expectedUnitPriceInCents: line.unitPriceInCents,
        selections: (snapshot?.options ?? []).map(({ groupId, optionId }) => ({ groupId, optionId })),
      };
    }));
    if (!cart.success) throw customerError("آیتم‌های سفارش را بررسی کنید.", 409);
    const { subtotalInCents } = await priceModifierOrder(tx, restaurantId, cart.data);
    const totalInCents = subtotalInCents + order.deliveryFeeInCents;
    if (order.fulfillmentType === "DELIVERY") {
      const zone = order.deliveryZoneSnapshot as { id?: string; postalCode?: string; point?: unknown } | null;
      try {
        if (quoteDelivery(operations, { fulfillmentType: "DELIVERY", zoneId: zone?.id, postalCode: zone?.postalCode, point: geoPointSchema.safeParse(zone?.point).data, subtotal: subtotalInCents, discount: 0 }).fee !== order.deliveryFeeInCents) {
          throw new Error("changed fee");
        }
      } catch {
        throw customerError("با تعداد جدید، نرخ یا حداقل مبلغ ارسال نیاز به هماهنگی دارد.", 409);
      }
    }
    if (subtotalInCents !== request.proposedSubtotal || totalInCents > MAX_ORDER_AMOUNT) throw customerError("مبلغ پیشنهادی تغییر کرده است.", 409);
    await releaseOrderInventory(tx, restaurantId, orderId, true, now);
    await tx.inventoryAllocation.deleteMany({ where: { restaurantId, orderId } });
    for (const line of order.items) {
      const quantity = changes.get(line.id);
      if (quantity === undefined) continue;
      if (quantity === 0) await tx.orderItem.delete({ where: { id: line.id } });
      else await tx.orderItem.update({ where: { id: line.id }, data: { quantity, totalPriceInCents: quantity * line.unitPriceInCents } });
    }
    await tx.order.update({ where: { id: orderId }, data: { subtotalInCents, totalInCents, inventoryHandledAt: null } });
    await tx.payment.update({ where: { id: cash.payment.id }, data: { amountInCents: totalInCents } });
    await reserveOrderInventory(tx, restaurantId, orderId, now, at);
    return finish("APPLIED");
  });
  if (result.changed) await notifyOrderChange(restaurantId, orderId);
  return result;
}
