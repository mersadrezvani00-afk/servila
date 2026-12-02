ALTER TABLE "Restaurant" ADD COLUMN "operationsSettings" JSONB;
ALTER TABLE "RestaurantUser" ADD COLUMN "permissions" JSONB;
ALTER TABLE orders ADD COLUMN "deliveryFeeInCents" INTEGER NOT NULL DEFAULT 0 CHECK("deliveryFeeInCents">=0), ADD COLUMN "deliveryZoneSnapshot" JSONB, ADD COLUMN "courierUserId" TEXT, ADD COLUMN "deliveryStatus" TEXT;
CREATE TABLE "PosBillPart" (
 "id" TEXT PRIMARY KEY,"restaurantId" TEXT NOT NULL,"orderId" TEXT NOT NULL,"label" TEXT NOT NULL,
 "amountInCents" INTEGER NOT NULL CHECK("amountInCents">0),"itemAllocation" JSONB,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "PosBillPart_orderId_restaurantId_fkey" FOREIGN KEY("orderId","restaurantId") REFERENCES orders("id","restaurantId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PosBillPart_id_restaurantId_key" ON "PosBillPart"("id","restaurantId");
CREATE INDEX "PosBillPart_restaurantId_orderId_idx" ON "PosBillPart"("restaurantId","orderId");
ALTER TABLE "Payment" ADD COLUMN "posBillPartId" TEXT;
CREATE UNIQUE INDEX "Payment_id_restaurantId_key" ON "Payment"("id","restaurantId");
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_posBillPartId_restaurantId_fkey" FOREIGN KEY("posBillPartId","restaurantId") REFERENCES "PosBillPart"("id","restaurantId") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "PosRefund" (
 "id" TEXT PRIMARY KEY,"restaurantId" TEXT NOT NULL,"paymentId" TEXT NOT NULL,"actorUserId" TEXT NOT NULL,"reason" TEXT NOT NULL,
 "amountInCents" INTEGER NOT NULL CHECK("amountInCents">0),"currency" TEXT NOT NULL,"provider" "PaymentProvider" NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "PosRefund_paymentId_restaurantId_fkey" FOREIGN KEY("paymentId","restaurantId") REFERENCES "Payment"("id","restaurantId") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "PosRefund_manual_provider_check" CHECK("provider" IN ('CASH','CARD'))
);
CREATE UNIQUE INDEX "PosRefund_paymentId_key" ON "PosRefund"("paymentId");
CREATE UNIQUE INDEX "PosRefund_paymentId_restaurantId_key" ON "PosRefund"("paymentId","restaurantId");
CREATE INDEX "PosRefund_restaurantId_createdAt_idx" ON "PosRefund"("restaurantId","createdAt");
