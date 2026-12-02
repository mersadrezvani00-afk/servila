ALTER TABLE "MenuItem" ADD COLUMN "inventoryRecipe" JSONB;
ALTER TABLE "orders" ADD COLUMN "inventoryHandledAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "orders_id_restaurantId_key" ON "orders"("id","restaurantId");
CREATE TABLE "InventoryResource" (
 "id" TEXT PRIMARY KEY, "restaurantId" TEXT NOT NULL, "name" TEXT NOT NULL,
 "kind" TEXT NOT NULL DEFAULT 'INGREDIENT', "unit" TEXT NOT NULL DEFAULT 'UNIT', "currency" TEXT NOT NULL,
 "quantityMilli" INTEGER NOT NULL DEFAULT 0 CHECK("quantityMilli">=0),
 "lowStockMilli" INTEGER NOT NULL DEFAULT 0 CHECK("lowStockMilli">=0),
 "unitCostInCents" INTEGER NOT NULL DEFAULT 0 CHECK("unitCostInCents">=0),
 "daily" BOOLEAN NOT NULL DEFAULT false, "dayKey" TEXT, "isActive" BOOLEAN NOT NULL DEFAULT true,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "InventoryResource_kind_check" CHECK("kind" IN ('INGREDIENT','PREPARED')),
 CONSTRAINT "InventoryResource_unit_check" CHECK("unit" IN ('UNIT','KG','LITER')),
 CONSTRAINT "InventoryResource_restaurantId_fkey" FOREIGN KEY("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InventoryResource_id_restaurantId_key" ON "InventoryResource"("id","restaurantId");
CREATE INDEX "InventoryResource_restaurantId_isActive_idx" ON "InventoryResource"("restaurantId","isActive");
CREATE TABLE "InventoryMovement" (
 "id" TEXT PRIMARY KEY, "restaurantId" TEXT NOT NULL, "resourceId" TEXT NOT NULL,
 "deltaMilli" INTEGER NOT NULL, "balanceMilli" INTEGER NOT NULL CHECK("balanceMilli">=0),
 "kind" TEXT NOT NULL, "reason" TEXT NOT NULL, "actorUserId" TEXT, "orderId" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "InventoryMovement_resourceId_restaurantId_fkey" FOREIGN KEY("resourceId","restaurantId") REFERENCES "InventoryResource"("id","restaurantId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "InventoryMovement_restaurantId_resourceId_createdAt_idx" ON "InventoryMovement"("restaurantId","resourceId","createdAt");
CREATE INDEX "InventoryMovement_restaurantId_orderId_idx" ON "InventoryMovement"("restaurantId","orderId");
CREATE TABLE "InventoryAllocation" (
 "id" TEXT PRIMARY KEY, "restaurantId" TEXT NOT NULL, "orderId" TEXT NOT NULL, "resourceId" TEXT NOT NULL,
 "quantityMilli" INTEGER NOT NULL CHECK("quantityMilli">0), "unitCostInCents" INTEGER NOT NULL CHECK("unitCostInCents">=0),
 "costInCents" BIGINT NOT NULL CHECK("costInCents">=0), "currency" TEXT NOT NULL, "dayKey" TEXT,
 "status" TEXT NOT NULL DEFAULT 'DEDUCTED' CHECK("status" IN ('DEDUCTED','RESTORED','WASTED')),
 "resourceName" TEXT NOT NULL, "unit" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "InventoryAllocation_resourceId_restaurantId_fkey" FOREIGN KEY("resourceId","restaurantId") REFERENCES "InventoryResource"("id","restaurantId") ON DELETE CASCADE ON UPDATE CASCADE,
 CONSTRAINT "InventoryAllocation_orderId_restaurantId_fkey" FOREIGN KEY("orderId","restaurantId") REFERENCES "orders"("id","restaurantId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "InventoryAllocation_orderId_resourceId_key" ON "InventoryAllocation"("orderId","resourceId");
CREATE INDEX "InventoryAllocation_restaurantId_status_createdAt_idx" ON "InventoryAllocation"("restaurantId","status","createdAt");
