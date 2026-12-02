ALTER TABLE "orders" ADD COLUMN "fulfilledAt" TIMESTAMP(3);

-- Recover historical timestamps only from the restaurant's recorded handoff.
UPDATE "orders" AS o
SET "fulfilledAt" = handoffs."fulfilledAt"
FROM (
    SELECT o."id", MIN(a."createdAt") AS "fulfilledAt"
    FROM "orders" AS o
    JOIN "AuditLog" AS a ON a."entityType" = 'Order'
        AND a."entityId" = o."id" AND a."restaurantId" = o."restaurantId"
        AND a."createdAt" >= o."createdAt"
    WHERE (o."fulfillmentType" = 'DELIVERY' AND o."deliveryStatus" = 'DELIVERED'
        AND o."status" IN ('READY', 'SERVED', 'COMPLETED')
        AND a."action" = 'delivery.updated' AND a."metadata"->>'status' = 'DELIVERED')
        OR (o."fulfillmentType" IS DISTINCT FROM 'DELIVERY'
        AND o."status" IN ('SERVED', 'COMPLETED') AND a."action" = 'order.status_changed'
        AND a."metadata"->>'from' = 'READY' AND a."metadata"->>'to' IN ('SERVED', 'COMPLETED'))
    GROUP BY o."id"
) AS handoffs
WHERE o."id" = handoffs."id";

CREATE INDEX "orders_restaurantId_fulfilledAt_idx" ON "orders"("restaurantId", "fulfilledAt");
CREATE UNIQUE INDEX "OrderItem_id_orderId_key" ON "OrderItem"("id", "orderId");

CREATE TABLE "OrderFeedback" (
    "orderId" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "serviceRating" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OrderFeedback_pkey" PRIMARY KEY ("orderId"),
    CONSTRAINT "OrderFeedback_serviceRating_check" CHECK ("serviceRating" BETWEEN 1 AND 5),
    CONSTRAINT "OrderFeedback_orderId_restaurantId_fkey" FOREIGN KEY ("orderId", "restaurantId") REFERENCES "orders"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "OrderFeedback_orderId_restaurantId_key" ON "OrderFeedback"("orderId", "restaurantId");
CREATE INDEX "OrderFeedback_restaurantId_createdAt_idx" ON "OrderFeedback"("restaurantId", "createdAt");

CREATE TABLE "OrderFoodRating" (
    "orderId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "menuItemIdSnapshot" TEXT,
    "itemNameSnapshot" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    CONSTRAINT "OrderFoodRating_pkey" PRIMARY KEY ("orderId", "orderItemId"),
    CONSTRAINT "OrderFoodRating_rating_check" CHECK ("rating" BETWEEN 1 AND 5),
    CONSTRAINT "OrderFoodRating_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "OrderFeedback"("orderId") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "OrderFoodRating_orderItemId_orderId_fkey" FOREIGN KEY ("orderItemId", "orderId") REFERENCES "OrderItem"("id", "orderId") ON DELETE CASCADE ON UPDATE CASCADE
);
