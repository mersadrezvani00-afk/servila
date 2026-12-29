import { prisma } from "@/lib/prisma";
import { scopedPaymentWhere } from "@/lib/tenant-scope";

type RevenueRange = { gte: Date; lt: Date };

export async function getRestaurantRevenueEvents(restaurantId: string, range: RevenueRange) {
  const [payments, refunds, credits] = await Promise.all([
    prisma.payment.findMany({
      where: scopedPaymentWhere(restaurantId, {
        order: { restaurantId },
        AND: [{ OR: [{ status: "SUCCEEDED" }, { status:"REFUNDED", provider:"WALLET" }, { status: "REFUNDED", posRefund: { isNot: null } }] }],
        OR: [{ paidAt: range }, { paidAt: null, createdAt: range }],
      }),
      select: { amountInCents: true, currency: true, createdAt: true, paidAt: true, provider: true },
    }),
    prisma.posRefund.findMany({
      where: { restaurantId, createdAt: range },
      select: { amountInCents: true, currency: true, createdAt: true, provider: true },
    }),
    prisma.walletLedger.findMany({where:{createdAt:range,reference:{startsWith:"refund:"},wallet:{restaurantId}},select:{delta:true,createdAt:true,wallet:{select:{currency:true}}}}),
  ]);
  return [...payments,...credits.map(row=>({provider:"WALLET" as const,currency:row.wallet.currency,amountInCents:-row.delta,paidAt:row.createdAt,createdAt:row.createdAt})), ...refunds.map((refund) => ({
    ...refund, amountInCents: -refund.amountInCents, paidAt: refund.createdAt,
  }))];
}
