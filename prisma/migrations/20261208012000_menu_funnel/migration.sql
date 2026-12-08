CREATE TYPE "MenuVisitSource" AS ENUM ('LINK', 'MENU_QR', 'TABLE_QR');

CREATE TABLE "MenuVisit" (
  "id" TEXT PRIMARY KEY,
  "restaurantId" TEXT NOT NULL REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "dayKey" VARCHAR(10) NOT NULL,
  "visitorKey" CHAR(64) NOT NULL,
  "source" "MenuVisitSource" NOT NULL,
  "checkoutAt" TIMESTAMP(3)
);

CREATE UNIQUE INDEX "MenuVisit_restaurantId_dayKey_source_visitorKey_key" ON "MenuVisit"("restaurantId", "dayKey", "source", "visitorKey");
CREATE INDEX "MenuVisit_restaurantId_dayKey_source_idx" ON "MenuVisit"("restaurantId", "dayKey", "source");

CREATE TABLE "MenuItemView" (
  "visitId" TEXT NOT NULL REFERENCES "MenuVisit"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "itemId" TEXT NOT NULL,
  PRIMARY KEY ("visitId", "itemId")
);

ALTER TABLE "orders" ADD COLUMN "menuVisitId" TEXT REFERENCES "MenuVisit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "orders_menuVisitId_idx" ON "orders"("menuVisitId");
