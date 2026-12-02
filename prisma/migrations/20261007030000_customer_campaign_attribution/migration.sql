-- Additive only. Existing campaign rows remain untracked: do not infer old
-- currency/coupon values from mutable current restaurant settings.
ALTER TABLE "CustomerCampaignDelivery"
  ADD COLUMN "couponIdSnapshot" TEXT,
  ADD COLUMN "currencySnapshot" TEXT,
  ADD COLUMN "sentAtSnapshot" TIMESTAMP(3);

CREATE INDEX "CustomerCampaignDelivery_attribution_idx"
  ON "CustomerCampaignDelivery"("restaurantId", "customerId", "status", "sentAtSnapshot");
