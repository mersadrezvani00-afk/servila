import "server-only";
import { Prisma, type PosRefundMethod } from "@prisma/client";
import { AppError } from "./errors";
import { priceBillParts, type BillSplit } from "./pos-bill-options";
import { priceModifierOrder } from "./menu-modifier-orders";
import type { ModifierCartEntry } from "./menu-modifiers";
import { releaseOrderInventory, reserveOrderInventory } from "./inventory";
import { prisma } from "./prisma";
import { qrCashBill, qrCashReceiptPrefix } from "./qr-cash-bill";
import { cancelOrderWithPayments } from "./order-cancellation";
import { orderCurrencyNeedsReview, posReceiptRefundMethod, refundReviewReason } from "./order-payment-summary";

const rejected = (message: string) => new AppError({ code: "ORD_230", module: "order", message, severity: "LOW", status: 409, retryable: false });
async function lockedBill(tx: Prisma.TransactionClient, restaurantId: string, id: string, terminalJob?: string) {
  await tx.$queryRaw`SELECT id FROM orders WHERE id=${id} AND "restaurantId"=${restaurantId} FOR UPDATE`;
  const order = await tx.order.findFirst({ where: { restaurantId, id }, include: { items: true, payments: { where: { restaurantId } }, billParts: true, restaurant: { select: { currency: true } } } });
  if (!order) throw rejected("صورتحساب صندوق این رستوران پیدا نشد.");
  const pending = await tx.deviceJob.findUnique({ where: { pendingOrderId: id }, select: { id: true } });
  if (pending && pending.id !== terminalJob) throw rejected("درخواست کارت‌خوان باز است. ابتدا نتیجه را در تجهیزات صندوق تطبیق دهید.");
  return order;
}

type LockedBill = Awaited<ReturnType<typeof lockedBill>>;

function assertPosBill(order: LockedBill) {
  if (!order.payments.some(payment => payment.providerPaymentId?.startsWith("pos:")) || order.payments.some(payment => ["ZARINPAL", "STRIPE"].includes(payment.provider))) throw rejected("صورتحساب صندوق این رستوران پیدا نشد.");
}

function billCurrency(order: LockedBill) {
  if (!order.currency || orderCurrencyNeedsReview(order)) throw rejected("واحد پول صورتحساب نیازمند بررسی است.");
  return order.currency;
}

export async function terminalBalance(tx: Prisma.TransactionClient, restaurantId: string, id: string, terminalJob?: string) {
  const order = await lockedBill(tx, restaurantId, id, terminalJob);
  open(order);
  const currency = billCurrency(order);
  const qr = qrCashBill({ ...order, billPartCount: order.billParts.length });
  if (!qr) assertPosBill(order);
  const amount = order.totalInCents - received(order.payments);
  if (order.billParts.length || amount <= 0 || !["IRR", "TOMAN"].includes(currency) ||
      order.payments.some(p => p.status === "REFUNDED") ||
      !(qr?.kind === "pending" || order.payments.some(p => p.provider === "MANUAL" && p.status === "PENDING" && p.providerPaymentId === "pos:" + id && p.amountInCents === amount))) {
    throw rejected("فقط ماندهٔ باز و تقسیم‌نشدهٔ ریالی یا تومانی قابل ارسال است.");
  }
  if (qr && !await tx.posShift.findFirst({ where: { restaurantId, status: "OPEN", currency } })) throw rejected("برای دریافت سفارش QR ابتدا شیفت را باز کنید.");
  return { amount, amountRial: amount * (currency === "TOMAN" ? 10 : 1), orderNumber: order.orderNumber };
}

export async function lockedPosBill(tx: Prisma.TransactionClient, restaurantId: string, id: string) {
  const order = await lockedBill(tx, restaurantId, id);
  assertPosBill(order);
  return order;
}
const received = (payments: { status: string; amountInCents: number }[]) => payments.filter(payment => payment.status === "SUCCEEDED").reduce((sum, payment) => sum + payment.amountInCents, 0);
function open(order: { status: string }) { if (["CANCELLED", "REJECTED", "DRAFT", "AWAITING_PAYMENT"].includes(order.status)) throw rejected("صورتحساب برای دریافت یا تغییر باز نیست."); }
async function audit(tx: Prisma.TransactionClient, restaurantId: string, actorUserId: string, orderId: string, action: string, metadata: Prisma.InputJsonValue) {
  await tx.auditLog.create({ data: { restaurantId, actorUserId, action, entityType: "Order", entityId: orderId, metadata } });
}
type CollectionInput = {
  restaurantId: string;
  orderId: string;
  actorUserId: string;
  requestId: string;
  method: "CASH" | "CARD";
  amountInCents?: number;
  partId?: string;
};

type CollectionResult = { changed: boolean; orderNumber: number; remaining: number } & (
  | { source: "QR"; paymentMethod: "CASH" | "CARD"; receiptId: string }
  | { source?: never; paymentMethod?: never; receiptId?: never }
);

async function collectQrCashBill(
  tx: Prisma.TransactionClient,
  order: LockedBill,
  bill: NonNullable<ReturnType<typeof qrCashBill<LockedBill["payments"][number]>>>,
  input: CollectionInput,
) {
  const payment = bill.payment;
  if (bill.kind === "receipt") {
    if (payment.status !== "SUCCEEDED" || (payment.provider !== "CASH" && payment.provider !== "CARD")) throw rejected("صورتحساب دارای سابقهٔ دریافت دوباره قابل تسویه نیست.");
    return { changed: false, orderNumber: order.orderNumber, remaining: 0, source: "QR" as const, paymentMethod: payment.provider, receiptId: payment.id };
  }

  if (input.partId || (input.amountInCents !== undefined && input.amountInCents !== payment.amountInCents)) {
    throw rejected("مبلغ دریافت باید برابر ماندهٔ کامل صورتحساب QR باشد.");
  }
  if (payment.currency !== billCurrency(order)) throw rejected("واحد پول رسید با سفارش یکسان نیست.");
  const shift = await tx.posShift.findFirst({
    where: { restaurantId: input.restaurantId, status: "OPEN" },
    select: { id: true, currency: true },
  });
  if (!shift) throw rejected("برای دریافت سفارش QR ابتدا شیفت صندوق را باز کنید.");
  if (shift.currency !== payment.currency) throw rejected("واحد پول صورتحساب با شیفت باز یکسان نیست.");

  const paidAt = new Date();
  // Share the shift write with closePosShift so it cannot save totals that miss this receipt.
  const touchedShift = await tx.posShift.updateMany({
    where: { id: shift.id, restaurantId: input.restaurantId, status: "OPEN" },
    data: { updatedAt: paidAt },
  });
  if (touchedShift.count !== 1) throw rejected("شیفت صندوق بسته شده است؛ شیفت باز را بررسی کنید.");

  // Retain the original cash choice for checkout retries and the online payment guard.
  const consumed = await tx.payment.updateMany({
    where: { id: payment.id, orderId: order.id, restaurantId: input.restaurantId, provider: "CASH", status: "PENDING" },
    data: { status: "CANCELED" },
  });
  if (consumed.count !== 1) throw rejected("وضعیت پرداخت تغییر کرده؛ صورتحساب را تازه کنید.");

  const receipt = await tx.payment.create({ data: {
    restaurantId: input.restaurantId,
    orderId: order.id,
    provider: input.method,
    providerPaymentId: `${qrCashReceiptPrefix}${order.id}`,
    amountInCents: payment.amountInCents,
    currency: payment.currency,
    status: "SUCCEEDED",
    paidAt,
    posShiftId: shift.id,
    receivedByUserId: input.actorUserId,
  } });
  await audit(tx, input.restaurantId, input.actorUserId, order.id, "pos.qr_receipt_recorded", {
    paymentId: receipt.id, intentId: payment.id, shiftId: shift.id, method: input.method,
    amountInCents: payment.amountInCents, currency: payment.currency,
  });
  return { changed: true, orderNumber: order.orderNumber, remaining: 0, source: "QR" as const, paymentMethod: input.method, receiptId: receipt.id };
}

export async function withPosCollectionTransaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await prisma.$transaction(operation, { isolationLevel: "Serializable" });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034" || attempt >= 2) throw error;
    }
  }
}

export async function collectPosBill(tx: Prisma.TransactionClient, input: CollectionInput): Promise<CollectionResult> {
  const order = await lockedBill(tx, input.restaurantId, input.orderId);
  open(order);
  const qr = qrCashBill({ ...order, billPartCount: order.billParts.length });
  if (qr) return collectQrCashBill(tx, order, qr, input);
  assertPosBill(order);
  const currency = billCurrency(order);
  const key = `pos:receipt:${order.id}:${input.requestId}`;
  const prior = order.payments.find(payment => payment.providerPaymentId === key);
  if (prior) {
    if (prior.provider !== input.method || (input.amountInCents !== undefined && prior.amountInCents !== input.amountInCents) || (prior.posBillPartId ?? "") !== (input.partId ?? "")) throw rejected("شناسهٔ ثبت دریافت با درخواست قبلی مطابقت ندارد.");
    return { changed: false, orderNumber: order.orderNumber, remaining: order.totalInCents - received(order.payments) };
  }
  if (order.payments.some(payment => payment.status === "REFUNDED")) throw rejected("صورتحساب دارای برگشت وجه دوباره قابل تسویه نیست.");
  const remaining = order.totalInCents - received(order.payments);
  if (remaining <= 0) return { changed: false, orderNumber: order.orderNumber, remaining: 0 };
  if (order.billParts.length && !input.partId) throw rejected("ابتدا سهم صورتحساب را انتخاب کنید.");
  const part = order.billParts.find(part => part.id === input.partId);
  if (input.partId && !part) throw rejected("سهم صورتحساب معتبر نیست.");
  const partRemaining = part ? part.amountInCents - received(order.payments.filter(payment => payment.posBillPartId === part.id)) : remaining;
  const amount = input.amountInCents ?? partRemaining;
  if (!Number.isInteger(amount) || amount <= 0 || amount > remaining || amount > partRemaining) throw rejected("مبلغ دریافت نباید از ماندهٔ صورتحساب یا سهم بیشتر باشد.");
  if (order.payments.filter(payment => payment.status === "SUCCEEDED").length >= 200) throw rejected("سقف ۲۰۰ رسید این صورتحساب تکمیل شده؛ برای تطبیق با مدیر تماس بگیرید.");
  const payment = await tx.payment.create({ data: { restaurantId: input.restaurantId, orderId: order.id, provider: input.method, amountInCents: amount, currency, providerPaymentId: key, posBillPartId: part?.id, status: "SUCCEEDED", paidAt: new Date() } });
  await tx.payment.updateMany({ where: { restaurantId: input.restaurantId, orderId: order.id, provider: "MANUAL", status: "PENDING", providerPaymentId: `pos:${order.id}` }, data: { amountInCents: remaining - amount, ...(amount === remaining ? { status: "CANCELED" } : {}) } });
  await audit(tx, input.restaurantId, input.actorUserId, order.id, "pos.receipt_recorded", { paymentId: payment.id, method: input.method, amountInCents: amount, remaining: remaining - amount, partId: part?.id ?? null });
  return { changed: true, orderNumber: order.orderNumber, remaining: remaining - amount };
}
export async function splitPosBill(tx: Prisma.TransactionClient, input: { restaurantId: string; actorUserId: string; orderId: string; parts: BillSplit }) {
  const order = await lockedPosBill(tx, input.restaurantId, input.orderId); open(order);
  billCurrency(order);
  if (order.payments.some(payment => payment.status === "SUCCEEDED" || payment.status === "REFUNDED")) throw rejected("تقسیم فقط پیش از اولین دریافت وجه مجاز است.");
  const parts = priceBillParts(order.totalInCents, order.items, input.parts);
  await tx.posBillPart.deleteMany({ where: { restaurantId: input.restaurantId, orderId: order.id } });
  await tx.posBillPart.createMany({ data: parts.map(part => ({ restaurantId: input.restaurantId, orderId: order.id, label: part.label, amountInCents: part.amountInCents, itemAllocation: part.itemAllocation })) });
  await audit(tx, input.restaurantId, input.actorUserId, order.id, "pos.bill_split", { parts: parts.map(part => ({ label: part.label, amountInCents: part.amountInCents })) });
}
export async function movePosBill(tx: Prisma.TransactionClient, input: { restaurantId: string; actorUserId: string; orderId: string; tableId: string; reason: string }) {
  const order = await lockedPosBill(tx, input.restaurantId, input.orderId); open(order);
  if (order.fulfillmentType && order.fulfillmentType !== "DINE_IN") throw rejected("فقط سفارش سرو در محل قابل انتقال میز است.");
  const table = await tx.table.findFirst({ where: { id: input.tableId, restaurantId: input.restaurantId, status: "ACTIVE" } });
  if (!table) throw rejected("میز مقصد معتبر نیست.");
  // POS bills have no customer-owned table sessions. Never transplant an online guest session.
  if (order.tableSessionId) throw rejected("سفارش دارای نشست مشتری از این مسیر قابل انتقال نیست.");
  await tx.order.updateMany({ where: { id: order.id, restaurantId: input.restaurantId }, data: { tableId: table.id, fulfillmentType: "DINE_IN" } });
  await audit(tx, input.restaurantId, input.actorUserId, order.id, "pos.table_moved", { from: order.tableId, to: table.id, reason: input.reason });
}
export async function editPosBill(tx: Prisma.TransactionClient, input: { restaurantId: string; actorUserId: string; orderId: string; version: string; cart: ModifierCartEntry[]; reason: string }) {
  const order = await lockedPosBill(tx, input.restaurantId, input.orderId);
  if (billCurrency(order) !== order.restaurant.currency) throw rejected("قیمت‌های فعلی منو با واحد پول صورتحساب یکسان نیستند.");
  if (!["NEW", "PLACED", "ACCEPTED"].includes(order.status) || order.updatedAt.toISOString() !== input.version) throw rejected("سفارش تغییر کرده یا آماده‌سازی آغاز شده است؛ صفحه را تازه کنید.");
  if (order.payments.some(payment => ["SUCCEEDED", "REFUNDED"].includes(payment.status)) || order.billParts.length || order.discountInCents > 0) throw rejected("سفارش پرداخت‌شده، تقسیم‌شده یا دارای پاداش از این مسیر قابل اصلاح نیست.");
  const pricing = await priceModifierOrder(tx, input.restaurantId, input.cart);
  const total = pricing.subtotalInCents + order.taxInCents + order.serviceInCents;
  if (!Number.isSafeInteger(total) || total <= 0 || total > 2_147_483_647) throw rejected("مبلغ جدید معتبر نیست.");
  await releaseOrderInventory(tx, input.restaurantId, order.id, true);
  await tx.inventoryAllocation.deleteMany({ where: { restaurantId: input.restaurantId, orderId: order.id } });
  await tx.orderItem.deleteMany({ where: { orderId: order.id, order: { restaurantId: input.restaurantId } } });
  await tx.order.updateMany({ where: { id: order.id, restaurantId: input.restaurantId }, data: { subtotalInCents: pricing.subtotalInCents, totalInCents: total, inventoryHandledAt: null } });
  await tx.orderItem.createMany({ data: pricing.orderItems.map(item => ({ ...item, orderId: order.id })) });
  await reserveOrderInventory(tx, input.restaurantId, order.id);
  await tx.payment.updateMany({ where: { restaurantId: input.restaurantId, orderId: order.id, provider: "MANUAL", status: "PENDING", providerPaymentId: `pos:${order.id}` }, data: { amountInCents: total } });
  await audit(tx, input.restaurantId, input.actorUserId, order.id, "pos.bill_edited", { beforeTotal: order.totalInCents, afterTotal: total, beforeItems: order.items.map(item => ({ name: item.itemNameSnapshot, quantity: item.quantity, options: item.itemNotes })), reason: input.reason });
}
export async function voidPosBill(tx: Prisma.TransactionClient, input: { restaurantId: string; actorUserId: string; orderId: string; reason: string }) {
  const order = await lockedBill(tx, input.restaurantId, input.orderId);
  if (order.status !== "CANCELLED" && !qrCashBill({ ...order, billPartCount: order.billParts.length })) assertPosBill(order);
  return cancelOrderWithPayments(tx, { ...input, posReason: input.reason, status: "CANCELLED" });
}
export async function refundPosReceipt(tx: Prisma.TransactionClient, input: { restaurantId: string; actorUserId: string; orderId: string; paymentId: string; reason: string; confirmed: boolean; refundMethod?: PosRefundMethod }) {
  const order = await lockedBill(tx, input.restaurantId, input.orderId);
  const payment = order.payments.find(payment => payment.id === input.paymentId);
  if (!payment || payment.amountInCents <= 0) throw rejected("رسید دریافت معتبر برای این سفارش پیدا نشد.");
  const existing = await tx.posRefund.findFirst({ where: { restaurantId: input.restaurantId, paymentId: payment.id }, select: { provider: true, refundMethod: true } });
  if (existing) return { changed: false, refundMethod: existing.refundMethod ?? (existing.provider === "CASH" || existing.provider === "CARD" ? existing.provider : null) };
  const defaultMethod = posReceiptRefundMethod(payment);
  if (!defaultMethod && !refundReviewReason(order.status, payment)) throw rejected("رسید برای پیگیری برگشت وجه ثبت نشده است.");
  if (!input.confirmed || payment.status !== "SUCCEEDED") throw rejected("بازپرداخت واقعی وجه را تأیید کنید.");
  const refundMethod = input.refundMethod ?? defaultMethod;
  if (!refundMethod) throw rejected("روش واقعی برگشت وجه را انتخاب کنید.");

  const updated = await tx.payment.updateMany({ where: { restaurantId: input.restaurantId, id: payment.id, status: "SUCCEEDED" }, data: { status: "REFUNDED" } });
  if (!updated.count) throw rejected("وضعیت دریافت تغییر کرده است. صورتحساب را تازه کنید.");
  await tx.posRefund.create({ data: {
    restaurantId: input.restaurantId, paymentId: payment.id, actorUserId: input.actorUserId, amountInCents: payment.amountInCents,
    currency: payment.currency, provider: payment.provider, refundMethod, reason: input.reason,
  } });
  await audit(tx, input.restaurantId, input.actorUserId, order.id, "pos.receipt_refunded", {
    paymentId: payment.id, amountInCents: payment.amountInCents, currency: payment.currency, method: refundMethod, receivedVia: payment.provider, reason: input.reason,
  });
  return { changed: true, refundMethod };
}
