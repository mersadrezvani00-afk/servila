CREATE TABLE "MenuBanner" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "imageUrl" TEXT,
    "categoryId" TEXT,
    "destinationUrl" TEXT,
    "startDate" TEXT,
    "endDate" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MenuBanner_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MenuBanner_destination_check" CHECK ("categoryId" IS NULL OR "destinationUrl" IS NULL),
    CONSTRAINT "MenuBanner_schedule_check" CHECK ("startDate" IS NULL OR "endDate" IS NULL OR "startDate" <= "endDate")
);

CREATE INDEX "MenuBanner_restaurantId_sortOrder_idx" ON "MenuBanner"("restaurantId", "sortOrder");
ALTER TABLE "MenuBanner" ADD CONSTRAINT "MenuBanner_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
