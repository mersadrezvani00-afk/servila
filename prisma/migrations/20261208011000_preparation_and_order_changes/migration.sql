ALTER TABLE "MenuItem" ADD COLUMN "preparationMinutes" INTEGER CHECK ("preparationMinutes" BETWEEN 1 AND 180);
ALTER TABLE "OrderItem" ADD COLUMN "preparationMinutes" INTEGER CHECK ("preparationMinutes" BETWEEN 1 AND 180);

CREATE TYPE "OrderChangeStatus" AS ENUM ('REQUESTED', 'APPLIED', 'DECLINED', 'REFUND_REVIEW');

CREATE TABLE "OrderChangeRequest" (
  "id" UUID NOT NULL PRIMARY KEY,
  "orderId" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "status" "OrderChangeStatus" NOT NULL DEFAULT 'REQUESTED',
  "quantities" JSONB NOT NULL,
  "orderVersion" TIMESTAMP(3) NOT NULL,
  "proposedSubtotal" INTEGER NOT NULL CHECK ("proposedSubtotal" > 0),
  "staffNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  "decidedById" TEXT,
  CONSTRAINT "OrderChangeRequest_orderId_restaurantId_fkey" FOREIGN KEY ("orderId", "restaurantId") REFERENCES "orders"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "OrderChangeRequest_orderId_createdAt_idx" ON "OrderChangeRequest"("orderId", "createdAt");
CREATE UNIQUE INDEX "OrderChangeRequest_one_pending_per_order" ON "OrderChangeRequest"("orderId") WHERE "status" = 'REQUESTED';
