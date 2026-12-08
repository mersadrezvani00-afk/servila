CREATE TABLE "RestaurantKiosk" (
  "id" UUID PRIMARY KEY,
  "restaurantId" TEXT NOT NULL REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "allowCash" BOOLEAN NOT NULL DEFAULT true,
  "allowOnline" BOOLEAN NOT NULL DEFAULT false,
  "idleSeconds" INTEGER NOT NULL DEFAULT 120 CHECK ("idleSeconds" BETWEEN 45 AND 600),
  CONSTRAINT "RestaurantKiosk_payment_check" CHECK ("allowCash" OR "allowOnline")
);

CREATE INDEX "RestaurantKiosk_restaurantId_idx" ON "RestaurantKiosk"("restaurantId");
ALTER TABLE "orders" ADD COLUMN "kioskId" UUID REFERENCES "RestaurantKiosk"("id") ON DELETE SET NULL ON UPDATE CASCADE;
