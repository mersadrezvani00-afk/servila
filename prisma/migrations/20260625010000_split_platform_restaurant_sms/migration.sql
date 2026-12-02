ALTER TYPE "SmsEventType" ADD VALUE IF NOT EXISTS 'RESTAURANT_CREATED';
ALTER TYPE "SmsEventType" ADD VALUE IF NOT EXISTS 'SUBSCRIPTION_PURCHASED';
ALTER TYPE "SmsEventType" ADD VALUE IF NOT EXISTS 'SUBSCRIPTION_RENEWED';
ALTER TYPE "SmsEventType" ADD VALUE IF NOT EXISTS 'NEWS';

ALTER TABLE "PlatformSmsConfig"
ADD COLUMN "restaurantCreatedEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "restaurantCreatedPatternId" TEXT,
ADD COLUMN "subscriptionPurchasedEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "subscriptionPurchasedPatternId" TEXT,
ADD COLUMN "subscriptionRenewedEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "subscriptionRenewedPatternId" TEXT,
ADD COLUMN "newsEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "newsPatternId" TEXT;

ALTER TABLE "RestaurantSmsSetting"
ADD COLUMN "username" TEXT,
ADD COLUMN "password" TEXT,
ADD COLUMN "baseNumber" TEXT;
