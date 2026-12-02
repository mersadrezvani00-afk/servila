ALTER TABLE "restaurant_tables" ADD COLUMN "publicToken" TEXT;

UPDATE "restaurant_tables"
SET "publicToken" = gen_random_uuid()::text
WHERE "publicToken" IS NULL;

ALTER TABLE "restaurant_tables" ALTER COLUMN "publicToken" SET NOT NULL;

CREATE UNIQUE INDEX "restaurant_tables_publicToken_key"
ON "restaurant_tables"("publicToken");
