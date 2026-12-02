ALTER TYPE "OrderStatus" ADD VALUE 'AWAITING_PAYMENT';
CREATE TYPE "OrderPaymentReviewReason" AS ENUM ('LATE', 'DUPLICATE', 'AMOUNT_MISMATCH');

ALTER TABLE "orders"
  ADD COLUMN "onlinePaymentExpiresAt" TIMESTAMP(3),
  ADD COLUMN "onlinePaymentExpiredAt" TIMESTAMP(3);
ALTER TABLE "Payment" ADD COLUMN "orderReviewReason" "OrderPaymentReviewReason";

CREATE INDEX "orders_status_onlinePaymentExpiresAt_idx" ON "orders"("status", "onlinePaymentExpiresAt");
CREATE INDEX "Payment_restaurantId_orderReviewReason_createdAt_idx" ON "Payment"("restaurantId", "orderReviewReason", "createdAt");
