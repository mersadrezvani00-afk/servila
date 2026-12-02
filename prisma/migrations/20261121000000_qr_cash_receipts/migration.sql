ALTER TABLE "Payment" ADD COLUMN "posShiftId" TEXT, ADD COLUMN "receivedByUserId" TEXT;

CREATE UNIQUE INDEX "PosShift_id_restaurantId_key" ON "PosShift"("id", "restaurantId");
CREATE INDEX "Payment_restaurantId_posShiftId_idx" ON "Payment"("restaurantId", "posShiftId");

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_posShiftId_restaurantId_fkey"
  FOREIGN KEY ("posShiftId", "restaurantId") REFERENCES "PosShift"("id", "restaurantId")
  ON DELETE NO ACTION ON UPDATE CASCADE;

CREATE UNIQUE INDEX "Payment_one_qr_receipt_per_order" ON "Payment"("orderId")
  WHERE "providerPaymentId" LIKE 'qr:receipt:%';
