CREATE TABLE "RestaurantMenu" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "categoryIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "days" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
    "opensAt" TEXT,
    "closesAt" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RestaurantMenu_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RestaurantMenu_hours_pair_check" CHECK (("opensAt" IS NULL AND "closesAt" IS NULL) OR ("opensAt" IS NOT NULL AND "closesAt" IS NOT NULL AND "opensAt" <> "closesAt"))
);

CREATE UNIQUE INDEX "RestaurantMenu_restaurantId_slug_key" ON "RestaurantMenu"("restaurantId", "slug");
ALTER TABLE "RestaurantMenu" ADD CONSTRAINT "RestaurantMenu_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
