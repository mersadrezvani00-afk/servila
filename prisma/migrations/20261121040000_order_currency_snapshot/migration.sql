ALTER TABLE "orders" ADD COLUMN "currency" TEXT;

-- Set a historical snapshot only when the receipt and recorded order evidence agree.
WITH evidence AS (
  SELECT o."id" AS "orderId", upper(trim(p."currency")) AS "currency"
  FROM "orders" AS o
  JOIN "Payment" AS p ON p."orderId" = o."id" AND p."restaurantId" = o."restaurantId"
  WHERE (p."status" IN ('SUCCEEDED', 'REFUNDED') AND p."amountInCents" > 0)
    OR p."providerPaymentId" = 'pos:' || o."id"
    OR p."providerPaymentId" = 'qr:cash:' || o."restaurantId" || ':' || o."idempotencyKey"
    OR (p."provider" = 'MANUAL' AND p."status" IN ('SUCCEEDED', 'REFUNDED')
      AND p."providerPaymentId" IN ('loyalty:public:CASH:' || o."id", 'loyalty:public:ONLINE:' || o."id",
        'pos:loyalty:UNPAID:' || o."id", 'pos:loyalty:CASH:' || o."id", 'pos:loyalty:CARD:' || o."id")
      AND p."amountInCents" = 0 AND o."totalInCents" = 0)
    OR (p."provider" = 'CASH' AND p."providerPaymentId" IS NULL AND p."paidAt" IS NULL
      AND o."idempotencyKey" IS NOT NULL AND p."amountInCents" = o."totalInCents"
      AND p."createdAt" BETWEEN o."createdAt" - INTERVAL '1 minute' AND o."createdAt" + INTERVAL '1 minute')
  UNION ALL
  SELECT allocation."orderId", upper(trim(allocation."currency"))
  FROM "InventoryAllocation" AS allocation
), consistent AS (
  SELECT "orderId", min("currency") AS "currency"
  FROM evidence
  GROUP BY "orderId"
  HAVING count(DISTINCT "currency") = 1 AND bool_and("currency" ~ '^(TOMAN|[A-Z]{3})$')
)
UPDATE "orders" AS o SET "currency" = consistent."currency"
FROM consistent WHERE o."id" = consistent."orderId";
