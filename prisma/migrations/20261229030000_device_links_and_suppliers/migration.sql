-- AlterTable
ALTER TABLE "InventoryResource" ADD COLUMN     "warehouse" TEXT NOT NULL DEFAULT 'اصلی';

-- CreateTable
CREATE TABLE "DeviceLink" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "sessionVersion" INTEGER NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "categoryIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "DeviceLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceJob" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "pendingOrderId" TEXT,
    "actorId" TEXT,
    "status" TEXT NOT NULL,
    "amountRial" BIGINT,
    "reference" TEXT,
    "reconciledBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierPayment" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "supplier" TEXT NOT NULL,
    "invoice" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "amount" BIGINT NOT NULL,
    "currency" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeviceLink_tokenHash_key" ON "DeviceLink"("tokenHash");

-- CreateIndex
CREATE INDEX "DeviceLink_restaurantId_revokedAt_idx" ON "DeviceLink"("restaurantId", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceLink_id_restaurantId_key" ON "DeviceLink"("id", "restaurantId");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceJob_requestKey_key" ON "DeviceJob"("requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceJob_pendingOrderId_key" ON "DeviceJob"("pendingOrderId");

-- CreateIndex
CREATE INDEX "DeviceJob_deviceId_status_createdAt_idx" ON "DeviceJob"("deviceId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "DeviceJob_restaurantId_createdAt_idx" ON "DeviceJob"("restaurantId", "createdAt");

-- CreateIndex
CREATE INDEX "DeviceJob_orderId_deviceId_idx" ON "DeviceJob"("orderId", "deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceJob_deviceId_reference_key" ON "DeviceJob"("deviceId", "reference");

-- CreateIndex
CREATE INDEX "SupplierPayment_restaurantId_createdAt_idx" ON "SupplierPayment"("restaurantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierPayment_restaurantId_supplier_reference_key" ON "SupplierPayment"("restaurantId", "supplier", "reference");

-- AddForeignKey
ALTER TABLE "DeviceLink" ADD CONSTRAINT "DeviceLink_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceJob" ADD CONSTRAINT "DeviceJob_deviceId_restaurantId_fkey" FOREIGN KEY ("deviceId", "restaurantId") REFERENCES "DeviceLink"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceJob" ADD CONSTRAINT "DeviceJob_orderId_restaurantId_fkey" FOREIGN KEY ("orderId", "restaurantId") REFERENCES "orders"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
