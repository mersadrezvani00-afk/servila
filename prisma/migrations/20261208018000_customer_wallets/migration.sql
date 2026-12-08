ALTER TYPE "PaymentProvider" ADD VALUE 'WALLET';
ALTER TABLE "Restaurant" ADD COLUMN "walletPurchasesEnabled" BOOLEAN NOT NULL DEFAULT false;
CREATE TYPE "WalletPurchaseKind" AS ENUM ('TOP_UP', 'GIFT');

CREATE TABLE "CustomerWallet" (
  "id" TEXT PRIMARY KEY,
  "restaurantId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "currency" TEXT NOT NULL,
  "balance" BIGINT NOT NULL DEFAULT 0 CHECK ("balance" >= 0),
  CONSTRAINT "CustomerWallet_customerId_restaurantId_fkey" FOREIGN KEY ("customerId", "restaurantId") REFERENCES "CustomerAccount"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CustomerWallet_customerId_restaurantId_currency_key" ON "CustomerWallet"("customerId", "restaurantId", "currency");

CREATE TABLE "WalletLedger" (
  "id" TEXT PRIMARY KEY,
  "walletId" TEXT NOT NULL REFERENCES "CustomerWallet"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "reference" TEXT NOT NULL,
  "delta" INTEGER NOT NULL CHECK ("delta" <> 0),
  "balanceAfter" BIGINT NOT NULL CHECK ("balanceAfter" >= 0),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "WalletLedger_walletId_reference_key" ON "WalletLedger"("walletId", "reference");
CREATE INDEX "WalletLedger_walletId_createdAt_idx" ON "WalletLedger"("walletId", "createdAt");

CREATE TABLE "WalletPurchase" (
  "id" UUID PRIMARY KEY,
  "restaurantId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "currency" TEXT NOT NULL,
  "amount" INTEGER NOT NULL CHECK ("amount" > 0),
  "kind" "WalletPurchaseKind" NOT NULL,
  "paidAt" TIMESTAMP(3),
  "giftHash" TEXT,
  "giftExpiresAt" TIMESTAMP(3),
  "redeemedAt" TIMESTAMP(3),
  "redeemedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WalletPurchase_customerId_restaurantId_fkey" FOREIGN KEY ("customerId", "restaurantId") REFERENCES "CustomerAccount"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "WalletPurchase_giftHash_key" ON "WalletPurchase"("giftHash");
CREATE INDEX "WalletPurchase_restaurantId_customerId_createdAt_idx" ON "WalletPurchase"("restaurantId", "customerId", "createdAt");
ALTER TABLE "Payment" ADD COLUMN "walletPurchaseId" UUID REFERENCES "WalletPurchase"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Payment_walletPurchaseId_key" ON "Payment"("walletPurchaseId");
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_wallet_target" CHECK ("walletPurchaseId" IS NULL OR ("orderId" IS NULL AND "subscriptionId" IS NULL AND "reservationId" IS NULL));
