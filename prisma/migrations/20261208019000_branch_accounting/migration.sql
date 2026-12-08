CREATE TABLE "AccountingBook" (
  "id" TEXT PRIMARY KEY,
  "ownerId" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "currency" TEXT NOT NULL,
  "timezone" TEXT NOT NULL,
  "accounts" JSONB NOT NULL
);

CREATE TABLE "AccountingBranch" (
  "restaurantId" TEXT PRIMARY KEY REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "bookId" TEXT NOT NULL REFERENCES "AccountingBook"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AccountingBranch_bookId_idx" ON "AccountingBranch"("bookId");

CREATE TABLE "AccountingJournal" (
  "id" TEXT PRIMARY KEY,
  "bookId" TEXT NOT NULL REFERENCES "AccountingBook"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "restaurantId" TEXT NOT NULL,
  "dateKey" VARCHAR(10) NOT NULL,
  "sourceKey" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceId" TEXT,
  "debit" TEXT NOT NULL,
  "credit" TEXT NOT NULL,
  "amount" BIGINT NOT NULL CHECK ("amount" > 0),
  "memo" TEXT NOT NULL,
  "correctionOf" TEXT,
  "actorUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccountingJournal_distinct_accounts" CHECK ("debit" <> "credit")
);
CREATE UNIQUE INDEX "AccountingJournal_bookId_sourceKey_key" ON "AccountingJournal"("bookId", "sourceKey");
CREATE INDEX "AccountingJournal_bookId_dateKey_restaurantId_idx" ON "AccountingJournal"("bookId", "dateKey", "restaurantId");

CREATE TABLE "AccountingPeriod" (
  "bookId" TEXT NOT NULL REFERENCES "AccountingBook"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "month" VARCHAR(7) NOT NULL,
  "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actorUserId" TEXT NOT NULL,
  PRIMARY KEY ("bookId", "month")
);

CREATE TABLE "AccountingReconciliation" (
  "id" UUID PRIMARY KEY,
  "bookId" TEXT NOT NULL REFERENCES "AccountingBook"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "restaurantId" TEXT NOT NULL,
  "month" VARCHAR(7) NOT NULL,
  "expectedNet" BIGINT NOT NULL,
  "statementNet" BIGINT NOT NULL,
  "reference" TEXT NOT NULL,
  "actorUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AccountingReconciliation_bookId_month_restaurantId_idx" ON "AccountingReconciliation"("bookId", "month", "restaurantId");
