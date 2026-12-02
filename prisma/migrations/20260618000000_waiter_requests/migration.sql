-- CreateEnum
CREATE TYPE "WaiterRequestType" AS ENUM ('CALL_WAITER', 'ADD_ORDER_HELP', 'ISSUE', 'PAYMENT_REQUEST');

-- CreateEnum
CREATE TYPE "WaiterRequestStatus" AS ENUM ('NEW', 'SEEN', 'IN_PROGRESS', 'DONE');

-- CreateTable
CREATE TABLE "waiter_requests" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    "type" "WaiterRequestType" NOT NULL,
    "message" TEXT,
    "status" "WaiterRequestStatus" NOT NULL DEFAULT 'NEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "waiter_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "waiter_requests_restaurantId_idx" ON "waiter_requests"("restaurantId");

-- CreateIndex
CREATE INDEX "waiter_requests_tableId_idx" ON "waiter_requests"("tableId");

-- CreateIndex
CREATE INDEX "waiter_requests_status_idx" ON "waiter_requests"("status");

-- CreateIndex
CREATE INDEX "waiter_requests_createdAt_idx" ON "waiter_requests"("createdAt");

-- CreateIndex
CREATE INDEX "waiter_requests_restaurantId_status_createdAt_idx" ON "waiter_requests"("restaurantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "waiter_requests_restaurantId_tableId_status_createdAt_idx" ON "waiter_requests"("restaurantId", "tableId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "waiter_requests" ADD CONSTRAINT "waiter_requests_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waiter_requests" ADD CONSTRAINT "waiter_requests_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "restaurant_tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;
