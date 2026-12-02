CREATE TYPE "SmsEventType" AS ENUM (
  'ORDER_CREATED',
  'PAYMENT_SUCCESS',
  'ORDER_READY',
  'WAITER_CALL'
);

CREATE TYPE "SmsDeliveryStatus" AS ENUM ('SENT', 'FAILED');

CREATE TABLE "RestaurantSmsSetting" (
  "id" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "orderCreatedEnabled" BOOLEAN NOT NULL DEFAULT false,
  "orderCreatedTemplateId" TEXT,
  "paymentSuccessEnabled" BOOLEAN NOT NULL DEFAULT false,
  "paymentSuccessTemplateId" TEXT,
  "orderReadyEnabled" BOOLEAN NOT NULL DEFAULT false,
  "orderReadyTemplateId" TEXT,
  "waiterCallEnabled" BOOLEAN NOT NULL DEFAULT false,
  "waiterCallTemplateId" TEXT,
  "restaurantId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RestaurantSmsSetting_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SmsDeliveryLog" (
  "id" TEXT NOT NULL,
  "eventType" "SmsEventType" NOT NULL,
  "status" "SmsDeliveryStatus" NOT NULL,
  "phoneNumber" TEXT NOT NULL,
  "templateId" TEXT NOT NULL,
  "traceId" TEXT NOT NULL,
  "providerMessageId" TEXT,
  "errorMessage" TEXT,
  "restaurantId" TEXT NOT NULL,
  "entityId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SmsDeliveryLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RestaurantSmsSetting_restaurantId_key"
ON "RestaurantSmsSetting"("restaurantId");

CREATE INDEX "RestaurantSmsSetting_enabled_idx"
ON "RestaurantSmsSetting"("enabled");

CREATE UNIQUE INDEX "SmsDeliveryLog_traceId_key"
ON "SmsDeliveryLog"("traceId");

CREATE INDEX "SmsDeliveryLog_restaurantId_createdAt_idx"
ON "SmsDeliveryLog"("restaurantId", "createdAt");

CREATE INDEX "SmsDeliveryLog_restaurantId_eventType_createdAt_idx"
ON "SmsDeliveryLog"("restaurantId", "eventType", "createdAt");

CREATE INDEX "SmsDeliveryLog_status_createdAt_idx"
ON "SmsDeliveryLog"("status", "createdAt");

ALTER TABLE "RestaurantSmsSetting"
ADD CONSTRAINT "RestaurantSmsSetting_restaurantId_fkey"
FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SmsDeliveryLog"
ADD CONSTRAINT "SmsDeliveryLog_restaurantId_fkey"
FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
