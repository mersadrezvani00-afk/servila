ALTER TABLE "PlatformSetting"
ADD COLUMN "paymentMerchantId" TEXT,
ADD COLUMN "paymentCallbackUrl" TEXT;

CREATE TABLE "RestaurantPaymentSetting" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "customGatewayEnabled" BOOLEAN NOT NULL DEFAULT false,
    "customMerchantId" TEXT,
    "customApiKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RestaurantPaymentSetting_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RestaurantPaymentSetting_restaurantId_key"
ON "RestaurantPaymentSetting"("restaurantId");

CREATE INDEX "RestaurantPaymentSetting_customGatewayEnabled_idx"
ON "RestaurantPaymentSetting"("customGatewayEnabled");

ALTER TABLE "RestaurantPaymentSetting"
ADD CONSTRAINT "RestaurantPaymentSetting_restaurantId_fkey"
FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
