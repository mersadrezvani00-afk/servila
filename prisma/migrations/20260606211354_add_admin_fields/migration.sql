-- AlterTable
ALTER TABLE "SubscriptionPlan" ADD COLUMN     "allowCustomDomain" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "allowCustomTheme" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "allowMultiLanguage" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "allowOrdering" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "allowQRCode" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "maxCategories" INTEGER;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true;

-- CreateIndex
CREATE INDEX "Payment_restaurantId_createdAt_idx" ON "Payment"("restaurantId", "createdAt");

-- CreateIndex
CREATE INDEX "Restaurant_createdAt_idx" ON "Restaurant"("createdAt");

-- CreateIndex
CREATE INDEX "Subscription_restaurantId_createdAt_idx" ON "Subscription"("restaurantId", "createdAt");

-- CreateIndex
CREATE INDEX "SubscriptionPlan_slug_isActive_idx" ON "SubscriptionPlan"("slug", "isActive");

-- CreateIndex
CREATE INDEX "User_isActive_idx" ON "User"("isActive");

-- CreateIndex
CREATE INDEX "User_createdAt_idx" ON "User"("createdAt");
