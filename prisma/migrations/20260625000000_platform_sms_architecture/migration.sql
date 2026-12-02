ALTER TYPE "SmsEventType" ADD VALUE IF NOT EXISTS 'ADMIN_MESSAGE';
ALTER TYPE "SmsEventType" ADD VALUE IF NOT EXISTS 'BILLING_ALERT';
ALTER TYPE "SmsEventType" ADD VALUE IF NOT EXISTS 'SYSTEM_NOTIFICATION';

CREATE TYPE "SmsTargetType" AS ENUM (
  'CUSTOMER',
  'RESTAURANT_OWNER',
  'SYSTEM'
);

CREATE TYPE "PlatformSmsProvider" AS ENUM ('MELLIPAYAMAK');

ALTER TABLE "SubscriptionPlan"
ADD COLUMN "smsEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "smsLimitPerMonth" INTEGER;

UPDATE "SubscriptionPlan" AS plan
SET "smsEnabled" = true
WHERE EXISTS (
  SELECT 1
  FROM "Subscription" AS subscription
  INNER JOIN "RestaurantSmsSetting" AS setting
    ON setting."restaurantId" = subscription."restaurantId"
  WHERE subscription."planId" = plan."id"
    AND setting."enabled" = true
);

ALTER TABLE "RestaurantSmsSetting"
ADD COLUMN "adminDisabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "PlatformSmsConfig" (
  "key" TEXT NOT NULL DEFAULT 'platform',
  "provider" "PlatformSmsProvider" NOT NULL DEFAULT 'MELLIPAYAMAK',
  "username" TEXT,
  "password" TEXT,
  "baseNumber" TEXT,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "isSandbox" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PlatformSmsConfig_pkey" PRIMARY KEY ("key")
);

ALTER TABLE "SmsDeliveryLog"
ADD COLUMN "targetType" "SmsTargetType" NOT NULL DEFAULT 'CUSTOMER',
ADD COLUMN "platformProvider" BOOLEAN NOT NULL DEFAULT true,
ALTER COLUMN "restaurantId" DROP NOT NULL;

ALTER TABLE "SmsDeliveryLog"
DROP CONSTRAINT "SmsDeliveryLog_restaurantId_fkey";

ALTER TABLE "SmsDeliveryLog"
ADD CONSTRAINT "SmsDeliveryLog_restaurantId_fkey"
FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "SmsDeliveryLog_targetType_createdAt_idx"
ON "SmsDeliveryLog"("targetType", "createdAt");
