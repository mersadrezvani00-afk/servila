CREATE TABLE "RestaurantPublicPage" (
    "restaurantId" TEXT NOT NULL,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "introduction" TEXT NOT NULL DEFAULT '',
    "services" TEXT[],
    "gallery" TEXT[],
    "websiteUrl" TEXT,
    "instagramUrl" TEXT,
    "telegramUrl" TEXT,
    "mapUrl" TEXT,
    CONSTRAINT "RestaurantPublicPage_pkey" PRIMARY KEY ("restaurantId")
);

ALTER TABLE "RestaurantPublicPage" ADD CONSTRAINT "RestaurantPublicPage_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
