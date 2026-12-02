import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { CAMPAIGN_KINDS, type CampaignKind } from "./customer-campaign-options";

type DB = Prisma.TransactionClient | typeof prisma;
export const CAMPAIGN_ATTRIBUTION_DAYS = 7;
export type CampaignAttributionMetrics = {
  sent: number; convertedCampaigns: number; customers: number; orders: number;
  revenue: bigint; couponOrders: number; couponDiscountCost: bigint;
};
export type CampaignAttributionReport = {
  summary: CampaignAttributionMetrics & { untrackedSent: number; conversionRate: number };
  byKind: (CampaignAttributionMetrics & { kind: CampaignKind })[];
  recent: { orderId: string; orderNumber: number; customerId: string; kind: CampaignKind;
    traceId: string; sentAt: Date; settledAt: Date; paid: bigint; attribution: "COUPON" | "AFTER_MESSAGE" }[];
  windowDays: number;
};
type RawMetrics = Omit<CampaignAttributionMetrics, "revenue" | "couponDiscountCost"> & { revenue: string; couponDiscountCost: string };
type RawReport = CampaignAttributionMetrics & {
  untrackedSent: number;
  byKind: (RawMetrics & { kind: CampaignKind })[] | null;
  recent: (Omit<CampaignAttributionReport["recent"][number], "sentAt" | "settledAt" | "paid"> & { sentAt: string; settledAt: string; paid: string })[] | null;
};

// Read-only, one statement/snapshot. Correlation is not proof of causation.
// Prefer a redeemed code actually included in a confirmed message, otherwise
// the latest confirmed touch. Each fully settled positive-value order counts
// once, including guest orders matched by normalized phone in this tenant.
export async function getCustomerCampaignAttribution(input: { restaurantId: string; currency: string }, now = new Date(), db: DB = prisma): Promise<CampaignAttributionReport> {
  const { restaurantId, currency } = input;
  if (!restaurantId || !currency || !Number.isFinite(now.valueOf())) throw new Error("Restaurant attribution context is required");
  const [row] = await db.$queryRaw<RawReport[]>(Prisma.sql`WITH sent AS (
    SELECT d.id, d."customerId", d.kind, d."traceId", d."sentAtSnapshot" AS "sentAt", d."couponIdSnapshot"
    FROM "CustomerCampaignDelivery" d JOIN "CustomerAccount" c
      ON c.id = d."customerId" AND c."restaurantId" = ${restaurantId} AND c."createdAt" <= d."sentAtSnapshot"
    WHERE d."restaurantId" = ${restaurantId} AND d.status = 'SENT' AND d."currencySnapshot" = ${currency}
      AND d.kind IN (${Prisma.join([...CAMPAIGN_KINDS])}) AND d."finishedAt" <= ${now} AND d."sentAtSnapshot" <= ${now}
      AND d."claimedAt" IS NOT NULL AND d."claimedAt" <= d."sentAtSnapshot"
  ), settled_orders AS (
    SELECT o.id AS "orderId", o."orderNumber", o."createdAt", c.id AS "customerId",
      LEAST(o."totalInCents"::bigint, p.amount)::bigint AS paid, p."settledAt",
      GREATEST(0, LEAST(o."discountInCents", o."subtotalInCents"))::bigint AS discount,
      r."couponId", r."sourceKey"
    FROM orders o JOIN "CustomerAccount" c ON c."restaurantId" = ${restaurantId}
      AND (o."customerAccountId" = c.id OR (o."customerAccountId" IS NULL AND
        REGEXP_REPLACE(TRANSLATE(o."customerPhone", '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'), '[^0-9]', '', 'g')
          IN (c.phone, '98' || SUBSTRING(c.phone FROM 2), '0098' || SUBSTRING(c.phone FROM 2))))
    JOIN LATERAL (
      SELECT SUM(payment."amountInCents")::bigint AS amount,
        MIN(payment.at) FILTER (WHERE payment.running >= o."totalInCents") AS "settledAt"
      FROM (SELECT p."amountInCents", COALESCE(p."paidAt", p."createdAt") AS at,
          SUM(p."amountInCents") OVER (ORDER BY COALESCE(p."paidAt", p."createdAt"), p.id ROWS UNBOUNDED PRECEDING) AS running
        FROM "Payment" p WHERE p."restaurantId" = ${restaurantId} AND p."orderId" = o.id AND p.currency = ${currency}
          AND p.status::text = 'SUCCEEDED' AND p."amountInCents" > 0 AND p."createdAt" <= ${now}
          AND COALESCE(p."paidAt", p."createdAt") BETWEEN o."createdAt" AND ${now}) payment
    ) p ON p.amount >= o."totalInCents" AND p."settledAt" IS NOT NULL
    LEFT JOIN "CustomerReward" r ON r."restaurantId" = ${restaurantId} AND r."customerId" = c.id
      AND r."orderId" = o.id AND r.status = 'REDEEMED' AND r.currency = ${currency} AND r."createdAt" <= ${now}
    WHERE o."restaurantId" = ${restaurantId} AND o."createdAt" <= ${now} AND o."totalInCents" > 0
      AND o.status::text NOT IN ('DRAFT', 'CANCELLED', 'REJECTED')
  ), conversions AS (
    SELECT o.*, d.id AS "deliveryId", d.kind, d."traceId", d."sentAt",
      CASE WHEN d."couponMatch" THEN 'COUPON' ELSE 'AFTER_MESSAGE' END AS attribution
    FROM settled_orders o JOIN LATERAL (
      SELECT s.*, COALESCE(o.discount > 0 AND s."couponIdSnapshot" IS NOT NULL AND
        (o."couponId" = s."couponIdSnapshot" OR (o."couponId" IS NULL AND o."sourceKey" = 'coupon:' || s."couponIdSnapshot")), false) AS "couponMatch"
      FROM sent s WHERE s."customerId" = o."customerId" AND s."sentAt" <= o."createdAt"
        AND o."settledAt" <= s."sentAt" + ${CAMPAIGN_ATTRIBUTION_DAYS} * INTERVAL '1 day'
      ORDER BY "couponMatch" DESC, s."sentAt" DESC, s.id DESC LIMIT 1
    ) d ON true
  ) SELECT
    (SELECT COUNT(*)::int FROM sent) AS sent,
    (SELECT COUNT(DISTINCT "deliveryId")::int FROM conversions) AS "convertedCampaigns",
    (SELECT COUNT(DISTINCT "customerId")::int FROM conversions) AS customers,
    (SELECT COUNT(*)::int FROM conversions) AS orders,
    (SELECT COALESCE(SUM(paid), 0)::bigint FROM conversions) AS revenue,
    (SELECT COUNT(*)::int FROM conversions WHERE attribution = 'COUPON') AS "couponOrders",
    (SELECT COALESCE(SUM(discount), 0)::bigint FROM conversions WHERE attribution = 'COUPON') AS "couponDiscountCost",
    (SELECT COUNT(*)::int FROM "CustomerCampaignDelivery" d WHERE d."restaurantId" = ${restaurantId}
      AND d.status = 'SENT' AND (d."currencySnapshot" IS NULL OR d."sentAtSnapshot" IS NULL) AND d."finishedAt" <= ${now}
      AND d.kind IN (${Prisma.join([...CAMPAIGN_KINDS])})) AS "untrackedSent",
    (SELECT JSONB_AGG(TO_JSONB(metrics)) FROM (
      SELECT s.kind, COUNT(DISTINCT s.id)::int AS sent, COUNT(DISTINCT c."deliveryId")::int AS "convertedCampaigns",
        COUNT(DISTINCT c."customerId")::int AS customers, COUNT(c."orderId")::int AS orders,
        COALESCE(SUM(c.paid), 0)::text AS revenue,
        COUNT(c."orderId") FILTER (WHERE c.attribution = 'COUPON')::int AS "couponOrders",
        COALESCE(SUM(c.discount) FILTER (WHERE c.attribution = 'COUPON'), 0)::text AS "couponDiscountCost"
      FROM sent s LEFT JOIN conversions c ON c."deliveryId" = s.id GROUP BY s.kind
    ) metrics) AS "byKind",
    (SELECT JSONB_AGG(TO_JSONB(recent)) FROM (
      SELECT "orderId", "orderNumber", "customerId", kind, "traceId",
        ("sentAt" AT TIME ZONE 'UTC') AS "sentAt", ("settledAt" AT TIME ZONE 'UTC') AS "settledAt", paid::text,
        attribution FROM conversions ORDER BY "settledAt" DESC, "orderId" DESC LIMIT 30
    ) recent) AS recent`);
  const { byKind, recent, ...summary } = row;
  return {
    windowDays: CAMPAIGN_ATTRIBUTION_DAYS,
    summary: { ...summary, conversionRate: summary.sent ? Math.round(summary.convertedCampaigns / summary.sent * 1000) / 10 : 0 },
    byKind: CAMPAIGN_KINDS.map(kind => {
      const metrics = byKind?.find(value => value.kind === kind);
      return metrics ? { ...metrics, revenue: BigInt(metrics.revenue), couponDiscountCost: BigInt(metrics.couponDiscountCost) }
        : { kind, sent: 0, convertedCampaigns: 0, customers: 0, orders: 0, revenue: BigInt(0), couponOrders: 0, couponDiscountCost: BigInt(0) };
    }),
    recent: (recent ?? []).map(value => ({ ...value, paid: BigInt(value.paid), sentAt: new Date(value.sentAt), settledAt: new Date(value.settledAt) })),
  };
}
