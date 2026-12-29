ALTER TABLE "InventoryMovement"
 ADD COLUMN "documentRef" TEXT,
 ADD COLUMN "counterparty" TEXT,
 ADD COLUMN "costAmount" BIGINT,
 ADD COLUMN "documentCurrency" TEXT,
 ADD CONSTRAINT "InventoryMovement_document_fields" CHECK (
  ("documentRef" IS NULL AND "counterparty" IS NULL AND "costAmount" IS NULL AND "documentCurrency" IS NULL)
  OR ("documentRef" IS NOT NULL AND "counterparty" IS NOT NULL AND "costAmount" IS NOT NULL AND "costAmount" >= 0 AND "documentCurrency" IS NOT NULL)
 );
CREATE UNIQUE INDEX "InventoryMovement_document_key" ON "InventoryMovement"("restaurantId","resourceId","kind","documentRef","counterparty");
