ALTER TYPE "SmsEventType" ADD VALUE IF NOT EXISTS 'CUSTOMER_LOGIN';
ALTER TYPE "SmsEventType" ADD VALUE IF NOT EXISTS 'LOYALTY_MESSAGE';

ALTER TABLE "Restaurant" ADD COLUMN "customerAccountEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "customerLoginTemplateId" TEXT, ADD COLUMN "loyaltySettings" JSONB;
ALTER TABLE "orders" ADD COLUMN "customerAccountId" TEXT, ADD COLUMN "discountInCents" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "CustomerAccount" (
  "id" TEXT NOT NULL, "restaurantId" TEXT NOT NULL, "phone" TEXT NOT NULL,
  "name" TEXT, "birthday" TEXT, "marketingConsent" BOOLEAN NOT NULL DEFAULT false,
  "notes" TEXT, "tags" TEXT[] DEFAULT ARRAY[]::TEXT[], "isActive" BOOLEAN NOT NULL DEFAULT true,
  "lastLoginAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerAccount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CustomerAccount_restaurantId_phone_key" ON "CustomerAccount"("restaurantId", "phone");
CREATE UNIQUE INDEX "CustomerAccount_id_restaurantId_key" ON "CustomerAccount"("id", "restaurantId");
CREATE INDEX "CustomerAccount_restaurantId_createdAt_idx" ON "CustomerAccount"("restaurantId", "createdAt");
ALTER TABLE "CustomerAccount" ADD CONSTRAINT "CustomerAccount_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_customerAccountId_restaurantId_fkey" FOREIGN KEY ("customerAccountId", "restaurantId") REFERENCES "CustomerAccount"("id", "restaurantId") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "orders_restaurantId_customerAccountId_createdAt_idx" ON "orders"("restaurantId", "customerAccountId", "createdAt");

CREATE TABLE "CustomerOtpChallenge" (
  "id" TEXT NOT NULL, "restaurantId" TEXT NOT NULL, "phone" TEXT NOT NULL, "ipHash" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL, "attempts" INTEGER NOT NULL DEFAULT 0, "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3), "sentAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerOtpChallenge_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CustomerOtpChallenge_restaurantId_phone_createdAt_idx" ON "CustomerOtpChallenge"("restaurantId", "phone", "createdAt");
CREATE INDEX "CustomerOtpChallenge_ipHash_createdAt_idx" ON "CustomerOtpChallenge"("ipHash", "createdAt");
CREATE INDEX "CustomerOtpChallenge_expiresAt_idx" ON "CustomerOtpChallenge"("expiresAt");
ALTER TABLE "CustomerOtpChallenge" ADD CONSTRAINT "CustomerOtpChallenge_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CustomerSession" (
  "id" TEXT NOT NULL, "restaurantId" TEXT NOT NULL, "customerId" TEXT NOT NULL, "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CustomerSession_tokenHash_key" ON "CustomerSession"("tokenHash");
CREATE INDEX "CustomerSession_restaurantId_customerId_idx" ON "CustomerSession"("restaurantId", "customerId");
CREATE INDEX "CustomerSession_expiresAt_idx" ON "CustomerSession"("expiresAt");
ALTER TABLE "CustomerSession" ADD CONSTRAINT "CustomerSession_customerId_restaurantId_fkey" FOREIGN KEY ("customerId", "restaurantId") REFERENCES "CustomerAccount"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CustomerAddress" (
  "id" TEXT NOT NULL, "restaurantId" TEXT NOT NULL, "customerId" TEXT NOT NULL, "title" TEXT NOT NULL,
  "address" TEXT NOT NULL, "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerAddress_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CustomerAddress_restaurantId_customerId_idx" ON "CustomerAddress"("restaurantId", "customerId");
ALTER TABLE "CustomerAddress" ADD CONSTRAINT "CustomerAddress_customerId_restaurantId_fkey" FOREIGN KEY ("customerId", "restaurantId") REFERENCES "CustomerAccount"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "CustomerAddress_one_default_per_customer" ON "CustomerAddress"("restaurantId", "customerId") WHERE "isDefault" = true;

CREATE TABLE "CustomerCoupon" (
  "id" TEXT NOT NULL, "restaurantId" TEXT NOT NULL, "code" TEXT NOT NULL, "title" TEXT NOT NULL, "kind" TEXT NOT NULL,
  "value" INTEGER NOT NULL, "maxDiscountInCents" INTEGER, "minSpendInCents" INTEGER NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL, "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerCoupon_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerCoupon_valid_discount" CHECK ("kind" IN ('FIXED', 'PERCENT') AND "value" > 0 AND ("kind" <> 'PERCENT' OR "value" <= 100))
);
CREATE UNIQUE INDEX "CustomerCoupon_restaurantId_code_key" ON "CustomerCoupon"("restaurantId", "code");
CREATE UNIQUE INDEX "CustomerCoupon_id_restaurantId_key" ON "CustomerCoupon"("id", "restaurantId");
CREATE INDEX "CustomerCoupon_restaurantId_isActive_expiresAt_idx" ON "CustomerCoupon"("restaurantId", "isActive", "expiresAt");
ALTER TABLE "CustomerCoupon" ADD CONSTRAINT "CustomerCoupon_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CustomerReward" (
  "id" TEXT NOT NULL, "restaurantId" TEXT NOT NULL, "customerId" TEXT NOT NULL, "couponId" TEXT,
  "sourceKey" TEXT NOT NULL, "title" TEXT NOT NULL, "kind" TEXT NOT NULL, "value" INTEGER NOT NULL,
  "currency" TEXT NOT NULL, "minSpendInCents" INTEGER NOT NULL DEFAULT 0, "maxDiscountInCents" INTEGER,
  "pointsCost" INTEGER NOT NULL DEFAULT 0, "status" TEXT NOT NULL DEFAULT 'ISSUED', "orderId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerReward_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerReward_valid_status" CHECK ("status" IN ('ISSUED', 'REDEEMED', 'EXPIRED'))
);
CREATE UNIQUE INDEX "CustomerReward_orderId_key" ON "CustomerReward"("orderId");
CREATE UNIQUE INDEX "CustomerReward_customerId_sourceKey_key" ON "CustomerReward"("customerId", "sourceKey");
CREATE INDEX "CustomerReward_restaurantId_customerId_status_idx" ON "CustomerReward"("restaurantId", "customerId", "status");
ALTER TABLE "CustomerReward" ADD CONSTRAINT "CustomerReward_customerId_restaurantId_fkey" FOREIGN KEY ("customerId", "restaurantId") REFERENCES "CustomerAccount"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerReward" ADD CONSTRAINT "CustomerReward_couponId_restaurantId_fkey" FOREIGN KEY ("couponId", "restaurantId") REFERENCES "CustomerCoupon"("id", "restaurantId") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "CustomerPointEntry" (
  "id" TEXT NOT NULL, "restaurantId" TEXT NOT NULL, "customerId" TEXT NOT NULL, "sourceKey" TEXT NOT NULL,
  "orderId" TEXT, "points" INTEGER NOT NULL, "unitInCents" INTEGER, "description" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerPointEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CustomerPointEntry_customerId_sourceKey_key" ON "CustomerPointEntry"("customerId", "sourceKey");
CREATE INDEX "CustomerPointEntry_restaurantId_customerId_createdAt_idx" ON "CustomerPointEntry"("restaurantId", "customerId", "createdAt");
ALTER TABLE "CustomerPointEntry" ADD CONSTRAINT "CustomerPointEntry_customerId_restaurantId_fkey" FOREIGN KEY ("customerId", "restaurantId") REFERENCES "CustomerAccount"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE;
