CREATE TYPE "TableSessionStatus" AS ENUM ('ACTIVE', 'CLOSED');

ALTER TYPE "TableStatus" RENAME TO "TableStatus_old";
CREATE TYPE "TableStatus" AS ENUM ('ACTIVE', 'DISABLED');
ALTER TABLE "restaurant_tables" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "restaurant_tables"
  ALTER COLUMN "status" TYPE "TableStatus"
  USING (
    CASE
      WHEN "status"::text = 'INACTIVE' THEN 'DISABLED'
      ELSE "status"::text
    END
  )::"TableStatus";
ALTER TABLE "restaurant_tables" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';
DROP TYPE "TableStatus_old";

CREATE TABLE "table_sessions" (
  "id" TEXT NOT NULL,
  "status" "TableSessionStatus" NOT NULL DEFAULT 'ACTIVE',
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endedAt" TIMESTAMP(3),
  "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "restaurantId" TEXT NOT NULL,
  "tableId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "table_sessions_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "table_sessions"
  ADD CONSTRAINT "table_sessions_restaurantId_fkey"
  FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "table_sessions"
  ADD CONSTRAINT "table_sessions_tableId_fkey"
  FOREIGN KEY ("tableId") REFERENCES "restaurant_tables"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "table_sessions_restaurantId_status_createdAt_idx" ON "table_sessions"("restaurantId", "status", "createdAt");
CREATE INDEX "table_sessions_restaurantId_tableId_status_idx" ON "table_sessions"("restaurantId", "tableId", "status");
CREATE INDEX "table_sessions_tableId_idx" ON "table_sessions"("tableId");
CREATE INDEX "table_sessions_status_idx" ON "table_sessions"("status");
CREATE INDEX "table_sessions_createdAt_idx" ON "table_sessions"("createdAt");
CREATE UNIQUE INDEX "table_sessions_one_active_per_table_idx" ON "table_sessions"("tableId") WHERE "status" = 'ACTIVE';

ALTER TABLE "orders" ADD COLUMN "tableSessionId" TEXT;
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_tableSessionId_fkey"
  FOREIGN KEY ("tableSessionId") REFERENCES "table_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "orders_restaurantId_tableSessionId_idx" ON "orders"("restaurantId", "tableSessionId");
CREATE INDEX "restaurant_tables_restaurantId_idx" ON "restaurant_tables"("restaurantId");
CREATE INDEX "restaurant_tables_code_idx" ON "restaurant_tables"("code");
