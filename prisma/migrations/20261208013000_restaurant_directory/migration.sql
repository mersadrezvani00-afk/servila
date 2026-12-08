CREATE TABLE "RestaurantDirectoryListing" (
  "restaurantId" TEXT PRIMARY KEY REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "city" TEXT NOT NULL,
  "venueType" TEXT NOT NULL,
  "imageUrl" TEXT NOT NULL,
  "isPublished" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE INDEX "RestaurantDirectoryListing_isPublished_venueType_idx" ON "RestaurantDirectoryListing"("isPublished", "venueType");
