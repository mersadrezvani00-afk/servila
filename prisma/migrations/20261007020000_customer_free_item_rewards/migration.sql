-- Additive, nullable: existing fixed/percentage rewards keep their behaviour.
ALTER TABLE "CustomerReward" ADD COLUMN "freeItemId" TEXT;
ALTER TABLE "CustomerReward" ADD COLUMN "freeItemNameSnapshot" TEXT;
