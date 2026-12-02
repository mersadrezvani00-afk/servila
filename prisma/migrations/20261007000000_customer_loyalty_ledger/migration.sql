-- Additive: keep all existing balances, keys and reward records untouched.
ALTER TABLE "CustomerPointEntry"
  ADD COLUMN "entryType" TEXT NOT NULL DEFAULT 'LEGACY',
  ADD COLUMN "accrualMode" TEXT,
  ADD COLUMN "minSpendInCents" INTEGER;

CREATE UNIQUE INDEX "CustomerReward_id_customerId_restaurantId_key"
  ON "CustomerReward"("id", "customerId", "restaurantId");

CREATE TABLE "CustomerRewardEvent" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "rewardId" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL,
  "eventType" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "orderId" TEXT,
  "discountInCents" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerRewardEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerRewardEvent_customerId_restaurantId_fkey"
    FOREIGN KEY ("customerId", "restaurantId") REFERENCES "CustomerAccount"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "CustomerRewardEvent_rewardId_customerId_restaurantId_fkey"
    FOREIGN KEY ("rewardId", "customerId", "restaurantId") REFERENCES "CustomerReward"("id", "customerId", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CustomerRewardEvent_rewardId_sequence_key" ON "CustomerRewardEvent"("rewardId", "sequence");
CREATE INDEX "CustomerRewardEvent_restaurantId_customerId_createdAt_idx" ON "CustomerRewardEvent"("restaurantId", "customerId", "createdAt");
CREATE INDEX "CustomerRewardEvent_restaurantId_eventType_createdAt_idx" ON "CustomerRewardEvent"("restaurantId", "eventType", "createdAt");
