import { withPaymentTransaction } from "./payments/order-hold";
import { lockedPosBill } from "./pos-bills";

export class DepositError extends Error {}
export function settleDeposit(input: {
  restaurantId: string;
  actorUserId: string;
  reservationId: string;
  orderNumber: number | null;
  reference: string;
}) {
  const { restaurantId, actorUserId, reservationId, orderNumber } = input;
  const apply = orderNumber !== null;
  return withPaymentTransaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Reservation" WHERE id=${reservationId} AND "restaurantId"=${restaurantId} FOR UPDATE`;
    const row = await tx.reservation.findFirst({
      where: { id: reservationId, restaurantId },
      include: { payment: true },
    });
    const owner = await tx.restaurantUser.findFirst({
      where: { restaurantId, userId: actorUserId, role: "RESTAURANT_OWNER", isActive: true, user: { isActive: true } },
    });
    const receipt = row?.payment;
    if (
      !owner ||
      !row ||
      row.depositOutcome ||
      receipt?.restaurantId !== restaurantId ||
      receipt.status !== "SUCCEEDED" ||
      receipt.amountInCents <= 0 ||
      receipt.orderId ||
      receipt.subscriptionId ||
      receipt.walletPurchaseId
    )
      throw new DepositError("این بیعانه قبلاً تعیین تکلیف شده یا پرداخت معتبر ندارد.");
    const now = new Date();
    const reference = input.reference.trim();
    let orderId: string | null = null;
    if (apply) {
      if (
        row.paymentReview ||
        row.status !== "CHECKED_IN" ||
        row.deposit !== receipt.amountInCents ||
        row.currency !== receipt.currency ||
        !Number.isSafeInteger(orderNumber) ||
        orderNumber <= 0
      )
        throw new DepositError("برای کسر بیعانه، ابتدا ورود مهمان و صحت پرداخت را تأیید کنید.");
      const order = await tx.order.findFirst({ where: { restaurantId, orderNumber }, select: { id: true } });
      if (!order) throw new DepositError("شمارهٔ سفارش پیدا نشد.");
      const bill = await lockedPosBill(tx, restaurantId, order.id);
      const pending = bill.payments.find(
        (p) => p.providerPaymentId === "pos:" + bill.id && p.provider === "MANUAL" && p.status === "PENDING",
      );
      if (
        !pending ||
        bill.currency !== row.currency ||
        pending.currency !== bill.currency ||
        (row.tableId && bill.tableId !== row.tableId) ||
        bill.billParts.length ||
        bill.payments.some((p) => p.status === "REFUNDED" || p.currency !== bill.currency) ||
        ["DRAFT", "AWAITING_PAYMENT", "CANCELLED", "REJECTED"].includes(bill.status)
      )
        throw new DepositError("فاکتور باید باز، هم‌ارز، بدون تقسیم یا برگشت و مربوط به همین میز باشد.");
      const remaining =
        bill.totalInCents -
        bill.payments.filter((p) => p.status === "SUCCEEDED").reduce((n, p) => n + p.amountInCents, 0);
      if (remaining !== pending.amountInCents || remaining < row.deposit)
        throw new DepositError("ماندهٔ فاکتور برای کسر کل بیعانه کافی نیست یا مغایرت دارد.");
      await tx.payment.create({
        data: {
          restaurantId,
          orderId: bill.id,
          provider: "DEPOSIT",
          providerPaymentId: "deposit:" + row.id,
          paidAt: now,
          receivedByUserId: actorUserId,
          amountInCents: row.deposit,
          currency: row.currency,
          status: "SUCCEEDED",
        },
      });
      await tx.payment.update({
        where: { id: pending.id },
        data: { amountInCents: remaining - row.deposit, status: remaining === row.deposit ? "CANCELED" : "PENDING" },
      });
      orderId = bill.id;
    } else {
      if (!row.paymentReview && !["CANCELLED", "EXPIRED", "CHECKED_IN"].includes(row.status) && row.endsAt > now)
        throw new DepositError("پیش از ثبت برگشت، رزرو را لغو کنید.");
      if (reference.length < 4 || reference.length > 100)
        throw new DepositError("شناسهٔ پیگیری بانکی برگشت را وارد کنید.");
      await tx.payment.update({ where: { id: receipt.id }, data: { status: "REFUNDED" } });
    }
    const outcome = apply ? "APPLY" : "REFUND";
    await tx.reservation.update({
      where: { id: row.id },
      data: {
        paymentReview: false,
        depositOutcome: outcome,
        depositResolvedAt: now,
        depositResolvedBy: actorUserId,
        depositOrderId: orderId,
        depositReference: apply ? null : reference,
      },
    });
    await tx.auditLog.create({
      data: {
        restaurantId,
        actorUserId,
        entityType: "Reservation",
        entityId: row.id,
        action: "deposit." + outcome,
        metadata: { receiptId: receipt.id, orderId, amount: receipt.amountInCents, currency: receipt.currency },
      },
    });
  });
}
