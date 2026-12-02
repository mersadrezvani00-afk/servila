CREATE TABLE "CustomerCampaignSetting" (
  "restaurantId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "settings" JSONB NOT NULL,
  "lastRunAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerCampaignSetting_pkey" PRIMARY KEY ("restaurantId")
);
CREATE TABLE "CustomerCampaignDelivery" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "dedupeKey" TEXT NOT NULL,
  "campaignDay" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "traceId" TEXT NOT NULL,
  "reasonCode" TEXT,
  "scheduledAt" TIMESTAMP(3) NOT NULL,
  "claimedAt" TIMESTAMP(3),
  "finishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerCampaignDelivery_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CustomerCampaignSetting_enabled_lastRunAt_idx" ON "CustomerCampaignSetting"("enabled", "lastRunAt");
CREATE UNIQUE INDEX "CustomerCampaignDelivery_traceId_key" ON "CustomerCampaignDelivery"("traceId");
CREATE UNIQUE INDEX "CustomerCampaignDelivery_restaurantId_customerId_dedupeKey_key" ON "CustomerCampaignDelivery"("restaurantId", "customerId", "dedupeKey");
CREATE INDEX "CustomerCampaignDelivery_restaurantId_status_scheduledAt_idx" ON "CustomerCampaignDelivery"("restaurantId", "status", "scheduledAt");
CREATE INDEX "CustomerCampaignDelivery_restaurantId_campaignDay_kind_idx" ON "CustomerCampaignDelivery"("restaurantId", "campaignDay", "kind");
CREATE INDEX "CustomerCampaignDelivery_restaurantId_customerId_createdAt_idx" ON "CustomerCampaignDelivery"("restaurantId", "customerId", "createdAt");
ALTER TABLE "CustomerCampaignSetting" ADD CONSTRAINT "CustomerCampaignSetting_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerCampaignDelivery" ADD CONSTRAINT "CustomerCampaignDelivery_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerCampaignDelivery" ADD CONSTRAINT "CustomerCampaignDelivery_customerId_restaurantId_fkey" FOREIGN KEY ("customerId", "restaurantId") REFERENCES "CustomerAccount"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE;
