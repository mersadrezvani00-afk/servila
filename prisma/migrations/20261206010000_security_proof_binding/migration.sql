BEGIN;

ALTER TABLE "AdminLoginSession" ADD COLUMN "verificationProofHash" TEXT;
ALTER TABLE "Payment" ADD COLUMN "gatewayReturnProofRequired" BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE "ImageStorageBudget" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "usedBytes" BIGINT NOT NULL,
    "measuredAt" TIMESTAMP(3) NOT NULL
);

COMMIT;
