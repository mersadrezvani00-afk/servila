ALTER TYPE "PaymentProvider" ADD VALUE IF NOT EXISTS 'DEPOSIT';
ALTER TABLE "Subscription" ADD COLUMN "selection" JSONB;
ALTER TABLE "Reservation"
  ADD COLUMN "depositOutcome" TEXT,
  ADD COLUMN "depositReference" TEXT,
  ADD COLUMN "depositResolvedAt" TIMESTAMP(3),
  ADD COLUMN "depositResolvedBy" TEXT,
  ADD COLUMN "depositOrderId" TEXT,
  ADD CONSTRAINT "Reservation_deposit_resolution" CHECK (
    ("depositOutcome" IS NULL AND "depositResolvedAt" IS NULL AND "depositResolvedBy" IS NULL AND "depositOrderId" IS NULL AND "depositReference" IS NULL)
    OR ("depositOutcome" IS NOT NULL AND "depositResolvedAt" IS NOT NULL AND "depositResolvedBy" IS NOT NULL AND
       (("depositOutcome" = 'REFUND' AND "depositReference" IS NOT NULL AND "depositOrderId" IS NULL)
       OR ("depositOutcome" = 'APPLY' AND "depositOrderId" IS NOT NULL AND "depositReference" IS NULL)))
  );
CREATE INDEX "Reservation_restaurantId_depositResolvedAt_idx" ON "Reservation" ("restaurantId", "depositResolvedAt");
ALTER TABLE "User" ADD COLUMN "resetTokenHash" TEXT, ADD COLUMN "resetExpiresAt" TIMESTAMP(3), ADD COLUMN "resetRequestedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "User_resetTokenHash_key" ON "User" ("resetTokenHash");
