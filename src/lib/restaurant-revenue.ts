import { prisma } from "@/lib/prisma";
import { scopedPaymentWhere } from "@/lib/tenant-scope";

type RevenueRange = { gte: Date; lt: Date };

export async function getRestaurantRevenueEvents(restaurantId: string, range: RevenueRange) {
  const [payments, refunds] = await Promise.all([
    prisma.payment.findMany({
      where: scopedPaymentWhere(restaurantId, {
        order: { restaurantId },
        AND: [{ OR: [{ status: "SUCCEEDED" }, { status: "REFUNDED", posRefund: { isNot: null } }] }],
        OR: [{ paidAt: range }, { paidAt: null, createdAt: range }],
      }),
      select: { amountInCents: true, currency: true, createdAt: true, paidAt: true, provider: true },
    }),
    prisma.posRefund.findMany({
      where: { restaurantId, createdAt: range },
      select: { amountInCents: true, currency: true, createdAt: true, provider: true },
    }),
  ]);
  return [...payments, ...refunds.map((refund) => ({
    ...refund, amountInCents: -refund.amountInCents, paidAt: refund.createdAt,
  }))];
}
