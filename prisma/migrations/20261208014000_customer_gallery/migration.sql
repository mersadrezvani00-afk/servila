CREATE TYPE "GalleryPhotoStatus" AS ENUM ('PENDING', 'PUBLISHED', 'REJECTED', 'REMOVED');

CREATE TABLE "CustomerGalleryPhoto" (
  "id" UUID PRIMARY KEY,
  "restaurantId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "status" "GalleryPhotoStatus" NOT NULL DEFAULT 'PENDING',
  "image" BYTEA,
  "caption" TEXT NOT NULL CHECK (char_length("caption") <= 250),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "moderatedAt" TIMESTAMP(3),
  CONSTRAINT "CustomerGalleryPhoto_image_check" CHECK (
    ("status" IN ('PENDING', 'PUBLISHED') AND "image" IS NOT NULL AND octet_length("image") <= 750000) OR
    ("status" IN ('REJECTED', 'REMOVED') AND "image" IS NULL)
  ),
  CONSTRAINT "CustomerGalleryPhoto_orderId_restaurantId_fkey" FOREIGN KEY ("orderId", "restaurantId") REFERENCES "orders"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "CustomerGalleryPhoto_restaurantId_status_createdAt_idx" ON "CustomerGalleryPhoto"("restaurantId", "status", "createdAt");
CREATE INDEX "CustomerGalleryPhoto_orderId_idx" ON "CustomerGalleryPhoto"("orderId");
CREATE UNIQUE INDEX "CustomerGalleryPhoto_one_active_per_order" ON "CustomerGalleryPhoto"("orderId") WHERE "status" IN ('PENDING', 'PUBLISHED');

CREATE TABLE "CustomerGalleryResponse" (
  "photoId" UUID NOT NULL REFERENCES "CustomerGalleryPhoto"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "browserKey" CHAR(64) NOT NULL,
  "liked" BOOLEAN NOT NULL DEFAULT false,
  "comment" TEXT CHECK ("comment" IS NULL OR char_length("comment") BETWEEN 1 AND 250),
  "commentPublishedAt" TIMESTAMP(3),
  "reportReason" TEXT,
  "reportAt" TIMESTAMP(3),
  "reportResolvedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("photoId", "browserKey")
);

CREATE INDEX "CustomerGalleryResponse_photoId_commentPublishedAt_idx" ON "CustomerGalleryResponse"("photoId", "commentPublishedAt");
