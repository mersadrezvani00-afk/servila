DROP INDEX IF EXISTS "Payment_provider_providerPaymentId_idx";

CREATE UNIQUE INDEX "Payment_provider_providerPaymentId_key"
ON "Payment"("provider", "providerPaymentId");
