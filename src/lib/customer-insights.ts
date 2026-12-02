import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import type { CustomerLoyaltySettings } from "./customer-account-options";
import { customerSearch, customerSegment } from "./customer-profile-options";

type DB = Prisma.TransactionClient | typeof prisma;
export type CustomerPurchaseMetrics = {
  id: string; name: string | null; phone: string; birthday: string | null;
  marketingConsent: boolean; isActive: boolean; tags: string[]; createdAt: Date;
  addressCount: number; paidOrders: number; totalPaid: bigint; averagePurchase: bigint;
  lastPurchaseAt: Date | null; unusedRewards: number;
};
export type CustomerClubSummary = {
  total: number; consented: number; newMembers: number; dormant: number; vip: number; unused: number;
  buyers: number; repeatBuyers: number; memberRevenue: bigint; redeemedRewards: number; discountCost: bigint;
  filtered: number;
};

// Read-only: no point synchronization or historical data mutation during reports.
// Revenue matches the club's net successful-payment rule, including normalized
// guest purchases. Both sides of every join retain explicit tenant context.
function purchaseQuery(restaurantId: string, currency: string, now: Date) {
  if (!restaurantId || !currency || !Number.isFinite(now.valueOf())) throw new Error("Restaurant report context is required");
  return Prisma.sql`WITH order_spend AS (
    SELECT o.id, o."customerAccountId", o."createdAt", o."orderNumber", o.status,
      o."subtotalInCents", o."discountInCents", o."totalInCents",
      REGEXP_REPLACE(TRANSLATE(o."customerPhone", '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'), '[^0-9]', '', 'g') AS phone,
      GREATEST(0, LEAST(o."totalInCents"::bigint, COALESCE(p.amount, 0)))::bigint AS paid,
      COALESCE(p.count, 0) > 0 AND COALESCE(p.amount, 0) >= o."totalInCents" AS settled,
      p."paidAt"
    FROM orders o LEFT JOIN LATERAL (
      SELECT SUM(p."amountInCents")::bigint AS amount, COUNT(*)::int AS count,
        MAX(COALESCE(p."paidAt", p."createdAt")) AS "paidAt"
      FROM "Payment" p WHERE p."restaurantId" = ${restaurantId} AND p."orderId" = o.id
        AND p.currency = ${currency} AND p.status::text = 'SUCCEEDED'
        AND COALESCE(p."paidAt", p."createdAt") <= ${now}
    ) p ON true
    WHERE o."restaurantId" = ${restaurantId} AND o."createdAt" <= ${now}
      AND o.status::text NOT IN ('DRAFT', 'CANCELLED', 'REJECTED')
  ), member_orders AS (
    SELECT o.*, c.id AS "memberId" FROM "CustomerAccount" c JOIN order_spend o
      ON o."customerAccountId" = c.id OR (o."customerAccountId" IS NULL
        AND o.phone IN (c.phone, '98' || SUBSTRING(c.phone FROM 2), '0098' || SUBSTRING(c.phone FROM 2)))
    WHERE c."restaurantId" = ${restaurantId}
  ), customer_metrics AS (
    SELECT c.id, c.name, c.phone, c.birthday, c."marketingConsent", c."isActive", c.tags, c."createdAt",
      (SELECT COUNT(*)::int FROM "CustomerAddress" a WHERE a."restaurantId" = ${restaurantId} AND a."customerId" = c.id) AS "addressCount",
      COUNT(o.id) FILTER (WHERE o.paid > 0)::int AS "paidOrders",
      COALESCE(SUM(o.paid), 0)::bigint AS "totalPaid",
      COALESCE(SUM(o.paid) / NULLIF(COUNT(o.id) FILTER (WHERE o.paid > 0), 0), 0)::bigint AS "averagePurchase",
      MAX(COALESCE(o."paidAt", o."createdAt")) FILTER (WHERE o.paid > 0) AS "lastPurchaseAt",
      (SELECT COUNT(*)::int FROM "CustomerReward" r WHERE r."restaurantId" = ${restaurantId}
        AND r."customerId" = c.id AND r.status = 'ISSUED' AND r."createdAt" <= ${now} AND r."expiresAt" > ${now} AND r.currency = ${currency}
        AND r."minSpendInCents" >= 0 AND (r."maxDiscountInCents" IS NULL OR r."maxDiscountInCents" > 0)
        AND ((r.kind = 'FIXED' AND r.value > 0) OR (r.kind = 'PERCENT' AND r.value BETWEEN 1 AND 100) OR r.kind = 'FREE_ITEM')
        AND (r."couponId" IS NULL OR EXISTS (SELECT 1 FROM "CustomerCoupon" cp
          WHERE cp.id = r."couponId" AND cp."restaurantId" = ${restaurantId} AND cp."isActive" AND cp."expiresAt" > ${now} AND cp.currency = ${currency}))
        AND (r.kind <> 'FREE_ITEM' OR EXISTS (SELECT 1 FROM "MenuItem" m JOIN "Category" cat
          ON cat.id = m."categoryId" AND cat."restaurantId" = ${restaurantId} AND cat."isActive"
          WHERE m.id = r."freeItemId" AND m."restaurantId" = ${restaurantId} AND m."isAvailable" AND m."priceInCents" > 0))) AS "unusedRewards"
    FROM "CustomerAccount" c LEFT JOIN member_orders o ON o."memberId" = c.id
    WHERE c."restaurantId" = ${restaurantId} GROUP BY c.id
  ), settled_rewards AS (
    SELECT r.id, o.id AS "orderId", GREATEST(0, LEAST(o."discountInCents", o."subtotalInCents"))::bigint AS discount
    FROM "CustomerReward" r JOIN member_orders o ON o.id = r."orderId" AND o."memberId" = r."customerId"
    WHERE r."restaurantId" = ${restaurantId} AND r.currency = ${currency} AND r.status = 'REDEEMED' AND o.settled
  )`;
}

export async function getCustomerInsights(input: {
  restaurantId: string; currency: string; loyalty: CustomerLoyaltySettings;
  search?: string; segment?: string; page?: number;
}, now = new Date(), db: DB = prisma) {
  const base = purchaseQuery(input.restaurantId, input.currency, now);
  const segment = customerSegment(input.segment), search = customerSearch(input.search);
  const newCutoff = new Date(now.valueOf() - 7 * 86_400_000);
  const dormantCutoff = new Date(now.valueOf() - 30 * 86_400_000);
  const segments = {
    all: Prisma.sql`true`, new: Prisma.sql`"isActive" AND "createdAt" >= ${newCutoff} AND "createdAt" <= ${now}`,
    dormant: Prisma.sql`"isActive" AND "lastPurchaseAt" < ${dormantCutoff}`,
    vip: Prisma.sql`"isActive" AND "paidOrders" >= ${input.loyalty.vipOrders}`,
    unused: Prisma.sql`"isActive" AND "unusedRewards" > 0`,
    consented: Prisma.sql`"isActive" AND "marketingConsent"`, inactive: Prisma.sql`NOT "isActive"`,
  };
  const filter = Prisma.sql`${segments[segment]} AND (${search} = ''
    OR STRPOS(LOWER(COALESCE(name, '')), LOWER(${search})) > 0 OR STRPOS(phone, ${search}) > 0
    OR EXISTS (SELECT 1 FROM UNNEST(tags) tag WHERE STRPOS(LOWER(tag), LOWER(${search})) > 0))`;
  const [summary] = await db.$queryRaw<CustomerClubSummary[]>(Prisma.sql`${base} SELECT
    COUNT(*)::int AS total, COUNT(*) FILTER (WHERE ${segments.consented})::int AS consented,
    COUNT(*) FILTER (WHERE ${segments.new})::int AS "newMembers",
    COUNT(*) FILTER (WHERE ${segments.dormant})::int AS dormant,
    COUNT(*) FILTER (WHERE ${segments.vip})::int AS vip, COUNT(*) FILTER (WHERE ${segments.unused})::int AS unused,
    COUNT(*) FILTER (WHERE "paidOrders" > 0)::int AS buyers,
    COUNT(*) FILTER (WHERE "paidOrders" >= 2)::int AS "repeatBuyers",
    COALESCE(SUM("totalPaid"), 0)::bigint AS "memberRevenue",
    (SELECT COUNT(*)::int FROM settled_rewards) AS "redeemedRewards",
    (SELECT COALESCE(SUM(discount), 0)::bigint FROM settled_rewards) AS "discountCost",
    COUNT(*) FILTER (WHERE ${filter})::int AS filtered FROM customer_metrics`);
  const pages = Math.max(1, Math.ceil(summary.filtered / 20));
  const requestedPage = Number.isFinite(input.page) ? Math.floor(input.page!) : 1;
  const page = Math.min(pages, Math.max(1, requestedPage));
  const customers = await db.$queryRaw<CustomerPurchaseMetrics[]>(Prisma.sql`${base} SELECT * FROM customer_metrics
    WHERE ${filter} ORDER BY "createdAt" DESC, id LIMIT 20 OFFSET ${(page - 1) * 20}`);
  return { summary, customers, search, segment, page, pages,
    returnRate: summary.buyers ? Math.round(summary.repeatBuyers / summary.buyers * 1000) / 10 : 0 };
}

export async function getCustomerPurchaseProfile(input: { restaurantId: string; currency: string; customerId: string }, now = new Date(), db: DB = prisma) {
  const base = purchaseQuery(input.restaurantId, input.currency, now);
  const [metrics] = await db.$queryRaw<CustomerPurchaseMetrics[]>(Prisma.sql`${base} SELECT * FROM customer_metrics WHERE id = ${input.customerId}`);
  if (!metrics) return null;
  const [favorites, recentOrders] = await Promise.all([
    db.$queryRaw<{ key: string; name: string; quantity: bigint; orders: number }[]>(Prisma.sql`${base} SELECT
      COALESCE(i."menuItemId", 'deleted:' || i."itemNameSnapshot") AS key,
      (ARRAY_AGG(i."itemNameSnapshot" ORDER BY i."createdAt" DESC, i.id))[1] AS name,
      SUM(i.quantity)::bigint AS quantity, COUNT(DISTINCT o.id)::int AS orders
      FROM member_orders o JOIN "OrderItem" i ON i."orderId" = o.id
      WHERE o."memberId" = ${input.customerId} AND o.paid > 0
        AND (i."menuItemId" IS NULL OR EXISTS (SELECT 1 FROM "MenuItem" m WHERE m.id = i."menuItemId" AND m."restaurantId" = ${input.restaurantId}))
      GROUP BY COALESCE(i."menuItemId", 'deleted:' || i."itemNameSnapshot")
      ORDER BY SUM(i.quantity) DESC, COUNT(DISTINCT o.id) DESC, key LIMIT 5`),
    db.$queryRaw<{ id: string; orderNumber: number; status: string; createdAt: Date; totalInCents: number; paid: bigint; settled: boolean }[]>(Prisma.sql`${base}
      SELECT id, "orderNumber", status::text, "createdAt", "totalInCents", paid, settled
      FROM member_orders WHERE "memberId" = ${input.customerId} ORDER BY "createdAt" DESC, id LIMIT 10`),
  ]);
  return { metrics, favorites, recentOrders };
}

// Same definitions as the owner report, restricted to one member. The caller
// must authenticate the customer; no private profile fields leave this query.
export async function getCustomerOfferEligibility(input: {
  restaurantId: string; currency: string; customerId: string; loyalty: CustomerLoyaltySettings;
}, now = new Date(), db: DB = prisma) {
  const base = purchaseQuery(input.restaurantId, input.currency, now);
  const [row] = await db.$queryRaw<{ new: boolean; dormant: boolean; vip: boolean; unused: boolean }[]>(Prisma.sql`${base}
    SELECT "createdAt" >= ${new Date(now.valueOf() - 7 * 86_400_000)} AS new,
      COALESCE("lastPurchaseAt" < ${new Date(now.valueOf() - 30 * 86_400_000)}, false) AS dormant,
      "paidOrders" >= ${input.loyalty.vipOrders} AS vip, "unusedRewards" > 0 AS unused
    FROM customer_metrics WHERE id = ${input.customerId} AND "isActive" AND "createdAt" <= ${now}`);
  return row ?? { new: false, dormant: false, vip: false, unused: false };
}
