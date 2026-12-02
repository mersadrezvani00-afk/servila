import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { birthdayCandidates, type CampaignKind, type CustomerCampaignSettings } from "./customer-campaign-options";
import type { CustomerLoyaltySettings } from "./customer-account-options";
import { getRewardNotificationAudience, type CampaignRecipient } from "./customer-reward-notifications";

type DB = Prisma.TransactionClient | typeof prisma;
export type EngagementCustomer = { id: string; name: string | null; phone: string; birthday: string | null; marketingConsent: boolean; paidOrders: number; totalPaid: bigint; lastPurchaseAt: Date | null; lastPaidOrderId: string | null };

// Same paid-order rules as the existing club, including guest purchases matched
// by normalized phone. All joins (including payments) retain tenant context.
function engagementQuery(restaurantId: string, currency: string) {
  if (!restaurantId) throw new Error("Restaurant context is required");
  return Prisma.sql`WITH order_spend AS (
    SELECT o.id, o."customerAccountId", o."createdAt",
      REGEXP_REPLACE(TRANSLATE(o."customerPhone", '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'), '[^0-9]', '', 'g') AS phone,
      GREATEST(0, LEAST(o."totalInCents"::bigint, COALESCE(p.paid, 0)))::bigint AS paid,
      p."paidAt"
    FROM orders o LEFT JOIN LATERAL (
      SELECT SUM("amountInCents")::bigint AS paid, MAX(COALESCE("paidAt", "createdAt")) AS "paidAt"
      FROM "Payment" WHERE "restaurantId" = ${restaurantId} AND "orderId" = o.id
        AND currency = ${currency} AND status::text = 'SUCCEEDED'
    ) p ON true
    WHERE o."restaurantId" = ${restaurantId} AND o.status::text NOT IN ('DRAFT', 'CANCELLED', 'REJECTED')
  ), customer_metrics AS (
    SELECT c.id, c.name, c.phone, c.birthday, c."marketingConsent",
      COUNT(o.id) FILTER (WHERE o.paid > 0)::int AS "paidOrders",
      COALESCE(SUM(o.paid), 0)::bigint AS "totalPaid",
      MAX(COALESCE(o."paidAt", o."createdAt")) FILTER (WHERE o.paid > 0) AS "lastPurchaseAt",
      (ARRAY_AGG(o.id ORDER BY COALESCE(o."paidAt", o."createdAt") DESC, o.id)
        FILTER (WHERE o.paid > 0))[1] AS "lastPaidOrderId"
    FROM "CustomerAccount" c LEFT JOIN order_spend o ON o."customerAccountId" = c.id
      OR (o."customerAccountId" IS NULL AND o.phone IN (c.phone, '98' || SUBSTRING(c.phone FROM 2), '0098' || SUBSTRING(c.phone FROM 2)))
    WHERE c."restaurantId" = ${restaurantId} AND c."isActive" = true
    GROUP BY c.id
  )`;
}

export async function getCustomerEngagementReport(input: {
  restaurantId: string; currency: string; loyalty: CustomerLoyaltySettings; settings: CustomerCampaignSettings;
  search?: string; segment?: string; page?: number;
}, now = new Date(), db: DB = prisma) {
  const base = engagementQuery(input.restaurantId, input.currency);
  const cutoff = new Date(now.valueOf() - input.settings.dormantDays * 86_400_000);
  const births = [...new Set(Array.from({ length: 8 }, (_, lead) => birthdayCandidates(now, lead).dates).flat())];
  const birthday = births.length ? Prisma.sql`birthday IN (${Prisma.join(births)})` : Prisma.sql`false`;
  const segments: Record<string, Prisma.Sql> = {
    all: Prisma.sql`true`, loyal: Prisma.sql`"paidOrders" >= ${input.loyalty.loyalOrders}`,
    dormant: Prisma.sql`"lastPurchaseAt" <= ${cutoff}`, never: Prisma.sql`"paidOrders" = 0`,
    birthday, consented: Prisma.sql`"marketingConsent" = true`,
  };
  const segment = input.segment && Object.prototype.hasOwnProperty.call(segments, input.segment) ? input.segment : "all";
  const search = (input.search ?? "").trim().slice(0, 80).replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
  const filter = Prisma.sql`${segments[segment]} AND (${search} = '' OR name ILIKE ${`%${search}%`} OR phone LIKE ${`%${search}%`})`;
  type Summary = { total: number; loyal: number; dormant: number; never: number; birthday: number; consented: number; filtered: number };
  const [summary] = await db.$queryRaw<Summary[]>(Prisma.sql`${base} SELECT
    COUNT(*)::int AS total, COUNT(*) FILTER (WHERE "paidOrders" >= ${input.loyalty.loyalOrders})::int AS loyal,
    COUNT(*) FILTER (WHERE "lastPurchaseAt" <= ${cutoff})::int AS dormant,
    COUNT(*) FILTER (WHERE "paidOrders" = 0)::int AS never, COUNT(*) FILTER (WHERE ${birthday})::int AS birthday,
    COUNT(*) FILTER (WHERE "marketingConsent")::int AS consented, COUNT(*) FILTER (WHERE ${filter})::int AS filtered
    FROM customer_metrics`);
  const pages = Math.max(1, Math.ceil(summary.filtered / 20));
  const page = Math.min(pages, Math.max(1, Math.floor(input.page ?? 1) || 1));
  const customers = await db.$queryRaw<EngagementCustomer[]>(Prisma.sql`${base} SELECT * FROM customer_metrics
    WHERE ${filter} ORDER BY "lastPurchaseAt" DESC NULLS LAST, id LIMIT 20 OFFSET ${(page - 1) * 20}`);
  return { summary, customers, page, pages, segment, search };
}

export async function getCampaignAudience(input: {
  restaurantId: string; currency: string; settings: CustomerCampaignSettings; kind: CampaignKind;
  customerId?: string; notificationKey?: string; excludeQueued?: boolean; excludeCoolingDown?: boolean; limit?: number;
}, now: Date, db: DB = prisma) {
  if (input.kind === "REWARD_READY" || input.kind === "REWARD_EXPIRING") return getRewardNotificationAudience({ ...input, kind: input.kind }, now, db);
  const base = engagementQuery(input.restaurantId, input.currency);
  const birth = birthdayCandidates(now, input.settings.birthdayLeadDays);
  const target = input.kind === "BIRTHDAY"
    ? birth.dates.length ? Prisma.sql`c.birthday IN (${Prisma.join(birth.dates)})` : Prisma.sql`false`
    : Prisma.sql`c."lastPurchaseAt" <= ${new Date(now.valueOf() - input.settings.dormantDays * 86_400_000)}`;
  const key = input.kind === "BIRTHDAY" ? Prisma.sql`${`birthday:${birth.year}`}` : Prisma.sql`'reengagement:' || c."lastPaidOrderId"`;
  const exclude = input.excludeQueued ? Prisma.sql`AND NOT EXISTS (SELECT 1 FROM "CustomerCampaignDelivery" d
    WHERE d."restaurantId" = ${input.restaurantId} AND d."customerId" = c.id AND d."dedupeKey" = ${key})` : Prisma.empty;
  const since = new Date(now.valueOf() - input.settings.customerCooldownDays * 86_400_000);
  const cooldown = input.excludeCoolingDown ? Prisma.sql`
    AND NOT EXISTS (SELECT 1 FROM "CustomerCampaignDelivery" d WHERE d."restaurantId" = ${input.restaurantId}
      AND d."customerId" = c.id AND d.status IN ('SENDING', 'SENT', 'UNKNOWN') AND d."claimedAt" >= ${since})
    AND NOT EXISTS (SELECT 1 FROM "AuditLog" a WHERE a."restaurantId" = ${input.restaurantId}
      AND a."entityId" = c.id AND a.action = 'customer.club_message_queued' AND a."createdAt" >= ${since})
    AND NOT EXISTS (SELECT 1 FROM "SmsDeliveryLog" s WHERE s."restaurantId" = ${input.restaurantId}
      AND s."entityId" = c.id AND s."eventType"::text = 'LOYALTY_MESSAGE' AND s.status::text = 'SENT' AND s."createdAt" >= ${since})` : Prisma.empty;
  return db.$queryRaw<CampaignRecipient[]>(Prisma.sql`${base} SELECT c.* FROM customer_metrics c
    WHERE c."marketingConsent" = true AND ${target}
    ${input.customerId ? Prisma.sql`AND c.id = ${input.customerId}` : Prisma.empty} ${exclude} ${cooldown}
    ORDER BY c."lastPurchaseAt" ASC NULLS LAST, c.id LIMIT ${Math.min(200, Math.max(1, input.limit ?? 100))}`);
}
