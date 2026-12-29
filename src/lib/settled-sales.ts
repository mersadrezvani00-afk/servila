import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

// Used in queries with order alias o. Mirror hasOrderHandoff, including delivered courier orders.
export const settledSale = Prisma.sql`
 o."totalInCents">0 AND o."onlinePaymentExpiredAt" IS NULL
 AND CASE WHEN o."fulfillmentType"='DELIVERY' THEN o.status IN ('READY','SERVED','COMPLETED') AND o."deliveryStatus"='DELIVERED'
 ELSE o.status IN ('SERVED','COMPLETED') END
 AND (SELECT coalesce(sum(p."amountInCents"),0) FROM "Payment" p WHERE p."orderId"=o.id
    AND p."restaurantId"=o."restaurantId" AND p.status='SUCCEEDED' AND p.currency=o.currency
    AND p."orderReviewReason" IS NULL) >= o."totalInCents"`;

export function registrationChannel(value: unknown) {
  return value === "demo" || value === "guide" || value === "pricing" ? value : "direct";
}
export function registrationFunnel() {
  return prisma.$queryRaw<
    { channel: string; registered: number; menu: number; sale: number; paid: number; renewed: number }[]
  >`
 WITH registrations AS (
   SELECT DISTINCT ON (r.id) r.id, CASE WHEN a.metadata->>'channel' IN ('demo','guide','pricing','direct') THEN a.metadata->>'channel' ELSE 'unknown' END channel
   FROM "AuditLog" a JOIN "Restaurant" r ON a."restaurantId"=r.id JOIN "User" u ON u.id=a."actorUserId"
   WHERE a.action='restaurant.created' AND a.metadata->>'source'='registration' AND u.role='USER'
   AND u.email NOT LIKE '%.invalid' AND u.email NOT LIKE '%@example.com'
   ORDER BY r.id,a."createdAt"
 )
 SELECT channel, count(*)::integer registered,
 count(*) FILTER (WHERE EXISTS (SELECT FROM "MenuItem" m WHERE m."restaurantId"=r.id AND m."isAvailable"))::integer menu,
 count(*) FILTER (WHERE EXISTS (SELECT FROM orders o WHERE o."restaurantId"=r.id AND o."menuVisitId" IS NOT NULL AND ${settledSale}))::integer sale,
 count(*) FILTER (WHERE purchases.n>=1)::integer paid,
 count(*) FILTER (WHERE purchases.n>=2)::integer renewed
 FROM registrations r CROSS JOIN LATERAL (
   SELECT count(*) n FROM "Payment" p JOIN "Subscription" s ON s.id=p."subscriptionId" AND s."restaurantId"=r.id
   WHERE p."restaurantId"=r.id AND p."amountInCents">0 AND p.status='SUCCEEDED' AND p."orderId" IS NULL AND p."walletPurchaseId" IS NULL AND p."reservationId" IS NULL
 ) purchases GROUP BY channel ORDER BY registered DESC`;
}
