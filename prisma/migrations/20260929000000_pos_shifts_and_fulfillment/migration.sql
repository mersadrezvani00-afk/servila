CREATE TYPE "OrderFulfillmentType" AS ENUM ('DINE_IN', 'TAKEAWAY', 'DELIVERY');
CREATE TYPE "PosShiftStatus" AS ENUM ('OPEN', 'CLOSED');

ALTER TABLE "Restaurant"
  ADD COLUMN "takeawayEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "deliveryEnabled" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "orders"
  ADD COLUMN "fulfillmentType" "OrderFulfillmentType",
  ADD COLUMN "deliveryAddress" TEXT;

CREATE INDEX "orders_restaurantId_fulfillmentType_createdAt_idx"
  ON "orders"("restaurantId", "fulfillmentType", "createdAt");

CREATE TABLE "PosShift" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'TOMAN',
  "status" "PosShiftStatus" NOT NULL DEFAULT 'OPEN',
  "openedByUserId" TEXT NOT NULL,
  "closedByUserId" TEXT,
  "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMP(3),
  "openingCashInCents" INTEGER NOT NULL DEFAULT 0,
  "expectedCashInCents" INTEGER,
  "expectedCardInCents" INTEGER,
  "expectedOnlineInCents" INTEGER,
  "expectedOtherInCents" INTEGER,
  "countedCashInCents" INTEGER,
  "countedCardInCents" INTEGER,
  "cashVarianceInCents" INTEGER,
  "cardVarianceInCents" INTEGER,
  "closingNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PosShift_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PosShift_restaurantId_openedAt_idx" ON "PosShift"("restaurantId", "openedAt");
CREATE INDEX "PosShift_restaurantId_status_idx" ON "PosShift"("restaurantId", "status");
CREATE UNIQUE INDEX "PosShift_one_open_per_restaurant_idx"
  ON "PosShift"("restaurantId") WHERE "status" = 'OPEN';
ALTER TABLE "PosShift" ADD CONSTRAINT "PosShift_restaurantId_fkey"
  FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PosCashMovement" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "shiftId" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "amountInCents" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PosCashMovement_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PosCashMovement_restaurantId_shiftId_createdAt_idx"
  ON "PosCashMovement"("restaurantId", "shiftId", "createdAt");
ALTER TABLE "PosCashMovement" ADD CONSTRAINT "PosCashMovement_shiftId_fkey"
  FOREIGN KEY ("shiftId") REFERENCES "PosShift"("id") ON DELETE CASCADE ON UPDATE CASCADE;
