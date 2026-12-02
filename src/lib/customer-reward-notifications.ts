import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { customerLoyaltySettings } from "./customer-account-options";
import type { CustomerCampaignSettings } from "./customer-campaign-options";
import type { EngagementCustomer } from "./customer-engagement";

type DB = Prisma.TransactionClient | typeof prisma;
export type CampaignRecipient = EngagementCustomer & { notificationKey?: string; rewardTitle?: string; expiresAt?: Date | null };

// Read-only projection of syncPoints: replace recorded purchase points with the
// current entitlement under the ORIGINAL rule, retain spend/manual entries and
// include unreleased expired rewards. No login, reward issuance or ledger write.
export async function getRewardNotificationAudience(input: {
  restaurantId: string; currency: string; settings: CustomerCampaignSettings;
  kind: "REWARD_READY" | "REWARD_EXPIRING"; customerId?: string; notificationKey?: string;
  excludeQueued?: boolean; excludeCoolingDown?: boolean; limit?: number;
}, now: Date, db: DB = prisma): Promise<CampaignRecipient[]> {
  const rid = input.restaurantId;
  if (!rid) throw new Error("Restaurant context is required");
  const restaurant = await db.restaurant.findFirst({ where: { id: rid, currency: input.currency }, select: { loyaltySettings: true } });
  if (!restaurant) return [];
  const loyalty = customerLoyaltySettings(restaurant.loyaltySettings, input.currency);
  if (input.kind === "REWARD_READY" && !loyalty.enabled) return [];
  const since = new Date(now.valueOf() - input.settings.customerCooldownDays * 86_400_000);
  const limit = Number.isFinite(input.limit) ? Math.min(200, Math.max(1, Math.floor(input.limit!))) : 100;
  const expiryEnd = new Date(now.valueOf() + input.settings.rewardExpiryLeadDays * 86_400_000);
  const itemAvailable = (id: Prisma.Sql) => Prisma.sql`EXISTS (SELECT 1 FROM "MenuItem" i JOIN "Category" g ON g.id = i."categoryId"
    AND g."restaurantId" = ${rid} AND g."isActive" = true WHERE i.id = ${id} AND i."restaurantId" = ${rid}
    AND i."isAvailable" = true AND i."priceInCents" > 0)`;
  const candidates = input.kind === "REWARD_READY" ? Prisma.sql`
    SELECT c.*, ('reward-ready:' || ${String(loyalty.rewardPoints)} || ':' || COALESCE(c.cycle, 'initial')) AS "notificationKey",
      ${loyalty.rewardKind === "FREE_ITEM" ? "آیتم هدیهٔ باشگاه" : "پاداش وفاداری"}::text AS "rewardTitle", NULL::timestamp AS "expiresAt"
    FROM balances c WHERE c.valid AND c.balance >= ${loyalty.rewardPoints}
      ${loyalty.rewardKind === "FREE_ITEM" ? Prisma.sql`AND ${itemAvailable(Prisma.sql`${loyalty.rewardMenuItemId}`)}` : Prisma.empty}
  ` : Prisma.sql`
    SELECT c.*, ('reward-expiring:' || r.id || ':' || to_char(r."expiresAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS')) AS "notificationKey",
      r.title AS "rewardTitle", r."expiresAt"
    FROM balances c JOIN "CustomerReward" r ON r."customerId" = c.id AND r."restaurantId" = ${rid}
    WHERE c.valid AND r.status = 'ISSUED' AND r."orderId" IS NULL AND r.currency = ${input.currency}
      AND r."createdAt" <= ${now} AND r."expiresAt" > ${now} AND r."expiresAt" <= ${expiryEnd}
      AND r."minSpendInCents" >= 0 AND (r."maxDiscountInCents" IS NULL OR r."maxDiscountInCents" > 0)
      AND (r."pointsCost" = 0 OR c.balance >= 0)
      AND (r."couponId" IS NULL OR EXISTS (SELECT 1 FROM "CustomerCoupon" cp WHERE cp.id = r."couponId"
        AND cp."restaurantId" = ${rid} AND cp.currency = ${input.currency} AND cp."isActive" = true AND cp."expiresAt" > ${now}))
      AND ((r.kind = 'FIXED' AND r.value > 0) OR (r.kind = 'PERCENT' AND r.value BETWEEN 1 AND 100)
        OR (r.kind = 'FREE_ITEM' AND ${itemAvailable(Prisma.sql`r."freeItemId"`)}))
  `;
  return db.$queryRaw<CampaignRecipient[]>(Prisma.sql`WITH customers AS (
    SELECT c.* FROM "CustomerAccount" c WHERE c."restaurantId" = ${rid} AND c."isActive" AND c."marketingConsent"
      ${input.customerId ? Prisma.sql`AND c.id = ${input.customerId}` : Prisma.empty}
  ), entries AS (
    SELECT e.* FROM "CustomerPointEntry" e JOIN customers c ON c.id = e."customerId"
    WHERE e."restaurantId" = ${rid} AND e."createdAt" <= ${now}
  ), spend AS (
    SELECT c.id AS "customerId", o.id AS "orderId", CASE WHEN o.status::text IN ('DRAFT','CANCELLED','REJECTED') THEN 0
      ELSE GREATEST(0, LEAST(o."totalInCents"::bigint, COALESCE(p.paid, 0))) END::bigint AS paid,
      COALESCE(p."paidAt", o."createdAt") AS "paidAt"
    FROM orders o JOIN customers c ON o."customerAccountId" = c.id OR (o."customerAccountId" IS NULL AND
      REGEXP_REPLACE(TRANSLATE(o."customerPhone", '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'), '[^0-9]', '', 'g')
        IN (c.phone, '98' || SUBSTRING(c.phone FROM 2), '0098' || SUBSTRING(c.phone FROM 2)))
    LEFT JOIN LATERAL (SELECT SUM(p."amountInCents")::bigint AS paid, MAX(COALESCE(p."paidAt",p."createdAt")) AS "paidAt"
      FROM "Payment" p WHERE p."restaurantId" = ${rid} AND p."orderId" = o.id AND p.currency = ${input.currency}
        AND p.status::text = 'SUCCEEDED' AND p."createdAt" <= ${now} AND COALESCE(p."paidAt",p."createdAt") <= ${now}) p ON true
    WHERE o."restaurantId" = ${rid} AND o."createdAt" <= ${now}
  ), pairs AS (
    SELECT "customerId", "orderId" FROM spend UNION SELECT "customerId", "orderId" FROM entries WHERE "orderId" IS NOT NULL
  ), entitlement AS (
    SELECT k."customerId", CASE
      WHEN COALESCE(s.paid,0) <= 0 THEN 0
      WHEN e.id IS NULL AND NOT ${loyalty.enabled} THEN 0
      WHEN COALESCE(e."unitInCents", ${loyalty.pointsUnit}) < 1 OR COALESCE(e."minSpendInCents",0) < 0 THEN NULL
      WHEN (CASE WHEN e.id IS NULL THEN ${loyalty.accrualMode} ELSE COALESCE(e."accrualMode",'SPEND') END) = 'VISIT'
        THEN CASE WHEN s.paid >= (CASE WHEN e.id IS NULL THEN ${loyalty.minVisitSpend} ELSE COALESCE(e."minSpendInCents",0) END) THEN 1 ELSE 0 END
      ELSE s.paid / NULLIF(COALESCE(e."unitInCents", ${loyalty.pointsUnit}),0) END::bigint AS points
    FROM pairs k LEFT JOIN spend s ON s."customerId" = k."customerId" AND s."orderId" = k."orderId"
    LEFT JOIN LATERAL (SELECT e.* FROM entries e WHERE e."customerId" = k."customerId" AND e."orderId" = k."orderId"
      ORDER BY (e."sourceKey" = 'order:' || k."orderId") DESC, e."createdAt", e.id LIMIT 1) e ON true
  ), balances AS (
    SELECT c.id, c.name, c.phone, c.birthday, c."marketingConsent",
      (SELECT COUNT(*)::int FROM spend s WHERE s."customerId" = c.id AND s.paid > 0) AS "paidOrders",
      COALESCE((SELECT SUM(s.paid) FROM spend s WHERE s."customerId" = c.id),0)::bigint AS "totalPaid",
      (SELECT MAX(s."paidAt") FROM spend s WHERE s."customerId" = c.id AND s.paid > 0) AS "lastPurchaseAt",
      (SELECT s."orderId" FROM spend s WHERE s."customerId" = c.id AND s.paid > 0 ORDER BY s."paidAt" DESC, s."orderId" LIMIT 1) AS "lastPaidOrderId",
      (SELECT e.id FROM entries e WHERE e."customerId" = c.id AND e."entryType" = 'SPEND' ORDER BY e."createdAt" DESC,e.id DESC LIMIT 1) AS cycle,
      NOT EXISTS (SELECT 1 FROM entitlement e WHERE e."customerId" = c.id AND (e.points IS NULL OR e.points > 2147483647)) AS valid,
      (COALESCE((SELECT SUM(e.points) FROM entitlement e WHERE e."customerId" = c.id),0)
      + COALESCE((SELECT SUM(e.points) FROM entries e WHERE e."customerId" = c.id AND e."orderId" IS NULL),0)
      + COALESCE((SELECT SUM(r."pointsCost") FROM "CustomerReward" r WHERE r."restaurantId" = ${rid} AND r."customerId" = c.id
        AND r."createdAt" <= ${now} AND r."expiresAt" <= ${now} AND r."pointsCost" > 0
        AND (r.status = 'ISSUED' OR (r.status = 'REDEEMED' AND EXISTS (SELECT 1 FROM orders o WHERE o.id = r."orderId" AND o."restaurantId" = ${rid}
          AND (o.status::text IN ('CANCELLED','REJECTED') OR (EXISTS (SELECT 1 FROM "Payment" p WHERE p."orderId" = o.id AND p."restaurantId" = ${rid} AND p.currency = ${input.currency} AND p.status::text = 'REFUNDED')
            AND NOT EXISTS (SELECT 1 FROM "Payment" p WHERE p."orderId" = o.id AND p."restaurantId" = ${rid} AND p.currency = ${input.currency} AND p.status::text = 'SUCCEEDED'))))))
        AND NOT EXISTS (SELECT 1 FROM entries e WHERE e."customerId" = c.id AND e."sourceKey" = 'release:' || r.id)),0))::bigint AS balance
    FROM customers c
  ), candidates AS (${candidates})
  SELECT c.id,c.name,c.phone,c.birthday,c."marketingConsent",c."paidOrders",c."totalPaid",c."lastPurchaseAt",c."lastPaidOrderId",
    c."notificationKey",c."rewardTitle",c."expiresAt" FROM candidates c
  WHERE true ${input.notificationKey ? Prisma.sql`AND c."notificationKey" = ${input.notificationKey}` : Prisma.empty}
    ${input.excludeQueued ? Prisma.sql`AND NOT EXISTS (SELECT 1 FROM "CustomerCampaignDelivery" d WHERE d."restaurantId" = ${rid} AND d."customerId" = c.id AND d."dedupeKey" = c."notificationKey")` : Prisma.empty}
    ${input.excludeCoolingDown ? Prisma.sql`
      AND NOT EXISTS (SELECT 1 FROM "CustomerCampaignDelivery" d WHERE d."restaurantId" = ${rid} AND d."customerId" = c.id AND d.status IN ('SENDING','SENT','UNKNOWN') AND d."claimedAt" >= ${since})
      AND NOT EXISTS (SELECT 1 FROM "AuditLog" a WHERE a."restaurantId" = ${rid} AND a."entityId" = c.id AND a.action = 'customer.club_message_queued' AND a."createdAt" >= ${since})
      AND NOT EXISTS (SELECT 1 FROM "SmsDeliveryLog" s WHERE s."restaurantId" = ${rid} AND s."entityId" = c.id AND s."eventType"::text = 'LOYALTY_MESSAGE' AND s.status::text = 'SENT' AND s."createdAt" >= ${since})` : Prisma.empty}
  ORDER BY c."expiresAt" ASC NULLS LAST,c."lastPurchaseAt" ASC NULLS LAST,c.id,c."notificationKey" LIMIT ${limit}`);
}
