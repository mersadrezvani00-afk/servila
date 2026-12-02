CREATE TABLE "MenuImportBatch" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "changes" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "appliedAt" TIMESTAMP(3),
    CONSTRAINT "MenuImportBatch_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MenuImportBatch_restaurantId_createdAt_idx" ON "MenuImportBatch"("restaurantId", "createdAt");
CREATE INDEX "MenuImportBatch_actorUserId_idx" ON "MenuImportBatch"("actorUserId");

ALTER TABLE "MenuImportBatch" ADD CONSTRAINT "MenuImportBatch_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MenuImportBatch" ADD CONSTRAINT "MenuImportBatch_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
