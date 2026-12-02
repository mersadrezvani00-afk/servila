import type { PaymentProvider, Prisma } from "@prisma/client";

type ShiftTotals = {
  cashSales: number;
  cardSales: number;
  onlineSales: number;
  otherSales: number;
  cashMovements: number;
  expectedCash: number;
  expectedCard: number;
  paymentCount: number;
};

export function parseShiftMoney(value: FormDataEntryValue | null, currency: string, allowNegative = false): number | null {
  if (typeof value !== "string") return null;
  const normalized = value
    .trim()
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 1632))
    .replace(/[,٬\s]/g, "")
    .replace("٫", ".");
  const pattern = currency.toUpperCase() === "USD"
    ? /^-?\d+(?:\.\d{1,2})?$/
    : /^-?\d+$/;
  if (!pattern.test(normalized) || (!allowNegative && normalized.startsWith("-"))) return null;
  const multiplier = currency.toUpperCase() === "USD" ? 100 : 1;
  const amount = Math.round(Number(normalized) * multiplier);
  return Number.isSafeInteger(amount) && Math.abs(amount) <= 2_147_483_647 ? amount : null;
}

export async function getPosShiftTotals(
  db: Prisma.TransactionClient | typeof import("@/lib/prisma").prisma,
  shift: { id: string; restaurantId: string; currency: string; openedAt: Date; openingCashInCents: number },
  end: Date,
): Promise<ShiftTotals> {
  const [payments, movements, refunds] = await Promise.all([
    db.payment.groupBy({
      by: ["provider"],
      where: {
        restaurantId: shift.restaurantId,
        currency: shift.currency,
        orderId: { not: null },
        AND: [{ OR: [{ status: "SUCCEEDED" }, { status: "REFUNDED", posRefund: { isNot: null } }] }],
        OR: [
          { posShiftId: shift.id, paidAt: { lte: end } },
          { posShiftId: null, OR: [
            { paidAt: { gte: shift.openedAt, lte: end } },
            { paidAt: null, createdAt: { gte: shift.openedAt, lte: end } },
          ] },
        ],
      },
      _sum: { amountInCents: true },
      _count: { _all: true },
    }),
    db.posCashMovement.aggregate({
      where: { restaurantId: shift.restaurantId, shiftId: shift.id, createdAt: { lte: end } },
      _sum: { amountInCents: true },
    }),
    db.posRefund.groupBy({ by: ["provider", "refundMethod"], where: { restaurantId: shift.restaurantId, currency: shift.currency, createdAt: { gte: shift.openedAt, lte: end } }, _sum: { amountInCents: true } }),
  ]);

  const amount = (provider: PaymentProvider) =>
    payments.find((payment) => payment.provider === provider)?._sum.amountInCents ?? 0;
  const returnedBy = (method: "CASH" | "CARD") => refunds.reduce((sum, row) =>
    sum + ((row.refundMethod ?? row.provider) === method ? row._sum.amountInCents ?? 0 : 0), 0);
  const cashSales = amount("CASH") - returnedBy("CASH");
  const cardSales = amount("CARD") - returnedBy("CARD");
  const onlineSales = amount("ZARINPAL") + amount("STRIPE");
  const otherSales = amount("MANUAL");
  const cashMovements = movements._sum.amountInCents ?? 0;
  return {
    cashSales,
    cardSales,
    onlineSales,
    otherSales,
    cashMovements,
    expectedCash: shift.openingCashInCents + cashSales + cashMovements,
    expectedCard: cardSales,
    paymentCount: payments.reduce((sum, payment) => sum + payment._count._all, 0),
  };
}

export type PosShiftTotals = Awaited<ReturnType<typeof getPosShiftTotals>>;
