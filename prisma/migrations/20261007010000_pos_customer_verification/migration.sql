-- Existing menu sessions remain valid; POS grants are a distinct short-lived purpose.
ALTER TABLE "CustomerAccount" ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3);
ALTER TABLE "CustomerSession" ADD COLUMN "purpose" TEXT NOT NULL DEFAULT 'MENU',
  ADD COLUMN "actorUserId" TEXT;
