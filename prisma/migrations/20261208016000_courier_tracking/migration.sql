ALTER TABLE "orders" ADD COLUMN "courierStartedAt" TIMESTAMP(3);

CREATE TABLE "CourierPosition" (
  "orderId" TEXT PRIMARY KEY,
  "restaurantId" TEXT NOT NULL,
  "latitude" DOUBLE PRECISION NOT NULL CHECK ("latitude" BETWEEN -85 AND 85),
  "longitude" DOUBLE PRECISION NOT NULL CHECK ("longitude" BETWEEN -180 AND 180),
  "accuracy" DOUBLE PRECISION,
  "receivedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CourierPosition_orderId_restaurantId_fkey" FOREIGN KEY ("orderId", "restaurantId") REFERENCES "orders"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE
);
