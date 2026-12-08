CREATE TYPE "RestaurantLaunchRequestStatus" AS ENUM ('REQUESTED', 'IN_PROGRESS', 'READY', 'DELIVERED', 'CANCELLED');

CREATE TABLE "RestaurantLaunchRequest" (
  "id" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "status" "RestaurantLaunchRequestStatus" NOT NULL DEFAULT 'REQUESTED',
  "businessType" TEXT NOT NULL,
  "branchCount" INTEGER NOT NULL,
  "contactPhone" TEXT NOT NULL,
  "services" TEXT[] NOT NULL,
  "notes" TEXT,
  "staffNotes" TEXT,
  "fileName" TEXT,
  "fileData" BYTEA,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RestaurantLaunchRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RestaurantLaunchRequest_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "RestaurantLaunchRequest_restaurantId_createdAt_idx" ON "RestaurantLaunchRequest"("restaurantId", "createdAt");
CREATE INDEX "RestaurantLaunchRequest_status_updatedAt_idx" ON "RestaurantLaunchRequest"("status", "updatedAt");
CREATE UNIQUE INDEX "RestaurantLaunchRequest_one_open_per_restaurant" ON "RestaurantLaunchRequest"("restaurantId") WHERE "status" IN ('REQUESTED', 'IN_PROGRESS', 'READY');
