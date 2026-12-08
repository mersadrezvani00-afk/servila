import "server-only";
import type { Prisma } from "@prisma/client";
import { customerError } from "./customer-auth";
import { collectPosBill, withPosCollectionTransaction } from "./pos-bills";
import { qrCashReceiptPrefix } from "./qr-cash-bill";

type Scope = { restaurantId: string; orderId: string; actorUserId: string };

async function lockDeliveredOrder(tx: Prisma.TransactionClient, scope: Scope) {
  const { restaurantId, orderId } = scope;
  await tx.$queryRaw`SELECT id FROM "orders" WHERE id=${orderId} AND "restaurantId"=${restaurantId} FOR UPDATE`;
  const order = await tx.order.findFirst({
    where: { id: orderId, restaurantId, fulfillmentType: "DELIVERY", deliveryStatus: "DELIVERED", status: { notIn: ["CANCELLED", "REJECTED"] } },
    select: { courierUserId: true, currency: true, totalInCents: true, courierSettlement: true },
  });
  if (!order?.courierUserId || !order.currency) throw customerError("سفر تحویل‌شده، پیک و واحد پول معتبر لازم است.", 409);
  return { ...order, courierUserId: order.courierUserId, currency: order.currency };
}

async function lockCashShift(tx: Prisma.TransactionClient, restaurantId: string, shiftId: string, currency: string) {
  const shift = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "PosShift" WHERE id=${shiftId} AND "restaurantId"=${restaurantId} AND currency=${currency} AND status='OPEN' FOR UPDATE`;
  if (!shift.length) throw customerError("شیفت باز با واحد پول این سفر پیدا نشد.", 409);
  await tx.posShift.update({ where: { id: shiftId }, data: { updatedAt: new Date() } });
}

export function recordCourierSettlement(scope: Scope, wageInCents: number, cashInCents: number) {
  return withPosCollectionTransaction(async tx => {
    const order = await lockDeliveredOrder(tx, scope);
    if (order.courierSettlement?.settledAt) throw customerError("تغییر تسویهٔ ثبت‌شده از طریق سند اصلاحی انجام می‌شود.", 409);
    if (cashInCents > order.totalInCents || wageInCents < 0 || cashInCents < 0) throw customerError("دستمزد یا وجه دریافت‌شده معتبر نیست.");
    const data = { wageInCents, cashInCents, recordedById: scope.actorUserId, courierUserId: order.courierUserId, currency: order.currency };
    if (order.courierSettlement?.wageInCents === wageInCents && order.courierSettlement?.cashInCents === cashInCents) return order.courierSettlement;
    const settlement = await tx.courierSettlement.upsert({
      where: { orderId: scope.orderId }, create: { orderId: scope.orderId, restaurantId: scope.restaurantId, ...data }, update: data,
    });
    await tx.auditLog.create({ data: { restaurantId: scope.restaurantId, actorUserId: scope.actorUserId, action: "delivery.settlement_recorded",
      entityType: "CourierSettlement", entityId: settlement.id, metadata: { wageInCents, cashInCents, orderId: scope.orderId },
    } });
    return settlement;
  });
}

export function closeCourierSettlement(scope: Scope, shiftId: string, version: string) {
  return withPosCollectionTransaction(async tx => {
    const order = await lockDeliveredOrder(tx, scope);
    const settlement = order.courierSettlement;
    if (!settlement) throw customerError("دستمزد و وجه نقد سفر را ابتدا ثبت کنید.", 409);
    if (settlement.settledAt) return settlement;
    if (settlement.updatedAt.toISOString() !== version) throw customerError("مبلغ سفر تغییر کرده است. صفحه را تازه کنید.", 409);
    await lockCashShift(tx, scope.restaurantId, shiftId, settlement.currency);
    let cashReceiptId: string | null = null;
    if (settlement.cashInCents > 0) {
      const receipt = await collectPosBill(tx, { ...scope, method: "CASH", requestId: settlement.id, amountInCents: settlement.cashInCents });
      if (!receipt.changed) throw customerError("وجه قبلاً در صورتحساب ثبت شده است. ماندهٔ صندوق را بررسی کنید.", 409);
      cashReceiptId = (await tx.payment.findFirstOrThrow({
        where: { restaurantId: scope.restaurantId, orderId: scope.orderId, status: "SUCCEEDED", provider: "CASH",
          providerPaymentId: { in: [`${qrCashReceiptPrefix}${scope.orderId}`, `pos:receipt:${scope.orderId}:${settlement.id}`] },
        }, select: { id: true },
      })).id;
    }
    const movement = settlement.wageInCents ? await tx.posCashMovement.create({
      data: { restaurantId: scope.restaurantId, actorUserId: scope.actorUserId, shiftId, amountInCents: -settlement.wageInCents, reason: `دستمزد پیک · ${settlement.id}` },
    }) : null;
    await tx.auditLog.create({ data: { restaurantId: scope.restaurantId, actorUserId: scope.actorUserId, action: "delivery.settlement_closed",
      entityType: "CourierSettlement", entityId: settlement.id, metadata: { shiftId, cashReceiptId, wageMovementId: movement?.id ?? null },
    } });
    return tx.courierSettlement.update({ where: { id: settlement.id }, data: { settledAt: new Date(), shiftId, cashReceiptId, wageMovementId: movement?.id } });
  });
}

export function adjustCourierSettlement(scope: Scope, input: { id: string; shiftId: string; wageDelta: number; cashDelta: number; reason: string }) {
  return withPosCollectionTransaction(async tx => {
    const order = await lockDeliveredOrder(tx, scope);
    const settlement = order.courierSettlement;
    if (!settlement?.settledAt) throw customerError("برای سفر تسویه‌شده سند اصلاحی ثبت کنید.", 409);
    const previous = await tx.courierSettlementAdjustment.findUnique({ where: { id: input.id } });
    if (previous) {
      if (previous.settlementId !== settlement.id || previous.cashDelta !== input.cashDelta || previous.wageDelta !== input.wageDelta ||
        previous.shiftId !== input.shiftId || previous.reason !== input.reason) throw customerError("شناسهٔ اصلاح قبلاً استفاده شده است.", 409);
      return previous;
    }
    const aggregate = await tx.courierSettlementAdjustment.aggregate({ where: { settlementId: settlement.id }, _sum: { cashDelta: true, wageDelta: true } });
    const cash = settlement.cashInCents + (aggregate._sum.cashDelta ?? 0) + input.cashDelta;
    const wages = settlement.wageInCents + (aggregate._sum.wageDelta ?? 0) + input.wageDelta;
    const net = input.cashDelta - input.wageDelta;
    if (cash < 0 || wages < 0 || cash > 2_147_483_647 || wages > 2_147_483_647 || Math.abs(net) > 2_147_483_647 || (!input.cashDelta && !input.wageDelta)) {
      throw customerError("مبلغ اصلاح با ماندهٔ سفر سازگار نیست.", 409);
    }
    await lockCashShift(tx, scope.restaurantId, input.shiftId, settlement.currency);
    const movement = net ? await tx.posCashMovement.create({ data: {
      restaurantId: scope.restaurantId, actorUserId: scope.actorUserId, shiftId: input.shiftId,
      amountInCents: net, reason: `اصلاح تسویهٔ پیک · ${settlement.id} · ${input.reason}`.slice(0, 200),
    } }) : null;
    return tx.courierSettlementAdjustment.create({ data: { ...input, settlementId: settlement.id, actorUserId: scope.actorUserId, movementId: movement?.id } });
  });
}
