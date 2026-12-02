CREATE TABLE "TakeawaySlot" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "kitchenReleaseAt" TIMESTAMP(3) NOT NULL,
    "capacity" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TakeawaySlot_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TakeawaySlot_time_check" CHECK ("kitchenReleaseAt" <= "startsAt" AND "startsAt" < "endsAt"),
    CONSTRAINT "TakeawaySlot_capacity_check" CHECK ("capacity" BETWEEN 1 AND 1000),
    CONSTRAINT "TakeawaySlot_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TakeawaySlot_id_restaurantId_key" ON "TakeawaySlot"("id", "restaurantId");
CREATE INDEX "TakeawaySlot_restaurantId_startsAt_idx" ON "TakeawaySlot"("restaurantId", "startsAt");

ALTER TABLE "orders" ADD COLUMN "takeawaySlotId" TEXT, ADD COLUMN "kitchenReleaseAt" TIMESTAMP(3);
ALTER TABLE "orders" ADD CONSTRAINT "orders_takeawaySlotId_restaurantId_fkey"
    FOREIGN KEY ("takeawaySlotId", "restaurantId") REFERENCES "TakeawaySlot"("id", "restaurantId") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_takeaway_slot_check" CHECK (
    ("takeawaySlotId" IS NULL AND "kitchenReleaseAt" IS NULL)
    OR ("takeawaySlotId" IS NOT NULL AND "kitchenReleaseAt" IS NOT NULL AND "fulfillmentType" IS NOT DISTINCT FROM 'TAKEAWAY')
);
CREATE INDEX "orders_restaurantId_takeawaySlotId_status_idx" ON "orders"("restaurantId", "takeawaySlotId", "status");
CREATE INDEX "orders_restaurantId_kitchenReleaseAt_status_idx" ON "orders"("restaurantId", "kitchenReleaseAt", "status");
