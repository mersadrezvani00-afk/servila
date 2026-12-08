CREATE UNIQUE INDEX "CourierPosition_orderId_restaurantId_key" ON "CourierPosition"("orderId", "restaurantId");

CREATE TABLE "CourierSettlement" (
  "id" TEXT PRIMARY KEY,
  "orderId" TEXT NOT NULL UNIQUE,
  "restaurantId" TEXT NOT NULL,
  "courierUserId" TEXT NOT NULL,
  "currency" TEXT NOT NULL,
  "wageInCents" INTEGER NOT NULL CHECK ("wageInCents" >= 0),
  "cashInCents" INTEGER NOT NULL CHECK ("cashInCents" >= 0),
  "recordedById" TEXT NOT NULL,
  "shiftId" TEXT,
  "cashReceiptId" TEXT,
  "wageMovementId" TEXT,
  "settledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CourierSettlement_orderId_restaurantId_fkey" FOREIGN KEY ("orderId", "restaurantId") REFERENCES "orders"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CourierSettlement_orderId_restaurantId_key" ON "CourierSettlement"("orderId", "restaurantId");
CREATE INDEX "CourierSettlement_restaurantId_settledAt_idx" ON "CourierSettlement"("restaurantId", "settledAt");

CREATE TABLE "CourierSettlementAdjustment" (
  "id" UUID PRIMARY KEY,
  "settlementId" TEXT NOT NULL REFERENCES "CourierSettlement"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "shiftId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "wageDelta" INTEGER NOT NULL,
  "cashDelta" INTEGER NOT NULL,
  "movementId" TEXT,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CourierSettlementAdjustment_nonzero_check" CHECK ("wageDelta" <> 0 OR "cashDelta" <> 0)
);

CREATE INDEX "CourierSettlementAdjustment_settlementId_createdAt_idx" ON "CourierSettlementAdjustment"("settlementId", "createdAt");
