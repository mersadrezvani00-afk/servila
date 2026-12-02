ALTER TYPE "OrderPaymentReviewReason" ADD VALUE 'ORDER_CANCELED';
CREATE TYPE "PosRefundMethod" AS ENUM ('CASH', 'CARD', 'BANK_TRANSFER', 'GATEWAY');

ALTER TABLE "orders" ADD COLUMN "refundFollowupUserId" TEXT;
ALTER TABLE "PosRefund" ADD COLUMN "refundMethod" "PosRefundMethod";
ALTER TABLE "PosRefund"
  DROP CONSTRAINT "PosRefund_manual_provider_check",
  ADD CONSTRAINT "PosRefund_recorded_method_check" CHECK ("provider" IN ('CASH', 'CARD') OR "refundMethod" IS NOT NULL);
