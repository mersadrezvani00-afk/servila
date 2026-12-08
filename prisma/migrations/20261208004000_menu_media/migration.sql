ALTER TABLE "MenuItem" ADD COLUMN "galleryImageUrls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TYPE "MenuMediaKind" AS ENUM ('VIDEO', 'IOS_MODEL', 'ANDROID_MODEL');

CREATE TABLE "MenuMediaAsset" (
    "id" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "itemId" TEXT,
    "kind" "MenuMediaKind" NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    CONSTRAINT "MenuMediaAsset_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MenuMediaAsset_item_required" CHECK ("itemId" IS NOT NULL OR "kind" = 'VIDEO'),
    CONSTRAINT "MenuMediaAsset_size" CHECK ("sizeBytes" = octet_length("data") AND "sizeBytes" BETWEEN 1 AND 8388608)
);

CREATE UNIQUE INDEX "MenuMediaAsset_slot_key" ON "MenuMediaAsset"("slot");
CREATE INDEX "MenuMediaAsset_restaurantId_itemId_idx" ON "MenuMediaAsset"("restaurantId", "itemId");
CREATE INDEX "MenuMediaAsset_itemId_idx" ON "MenuMediaAsset"("itemId");
ALTER TABLE "MenuMediaAsset" ADD CONSTRAINT "MenuMediaAsset_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MenuMediaAsset" ADD CONSTRAINT "MenuMediaAsset_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
