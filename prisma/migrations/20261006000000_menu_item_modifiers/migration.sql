-- Additive only: existing items and orders keep their original price and behaviour.
ALTER TABLE "MenuItem" ADD COLUMN "modifierGroups" JSONB;
ALTER TABLE "OrderItem" ADD COLUMN "modifiersSnapshot" JSONB;
