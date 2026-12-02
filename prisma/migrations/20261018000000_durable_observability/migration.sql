CREATE TABLE "OperationalObservation" (
  "id" TEXT NOT NULL, "kind" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL,
  "module" TEXT NOT NULL, "provider" TEXT, "code" TEXT, "traceId" TEXT,
  "restaurantId" TEXT, "payload" JSONB NOT NULL,
  CONSTRAINT "OperationalObservation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OperationalObservation_kind_check" CHECK ("kind" IN ('ERROR','SIGNAL'))
);
CREATE INDEX "OperationalObservation_kind_createdAt_idx" ON "OperationalObservation"("kind","createdAt");
CREATE INDEX "OperationalObservation_restaurantId_createdAt_idx" ON "OperationalObservation"("restaurantId","createdAt");
CREATE INDEX "OperationalObservation_traceId_code_idx" ON "OperationalObservation"("traceId","code");
CREATE TABLE "OperationalAlert" (
  "id" TEXT NOT NULL, "payload" JSONB NOT NULL, "firstSeenAt" TIMESTAMP(3) NOT NULL,
  "lastSeenAt" TIMESTAMP(3) NOT NULL, "resolvedThrough" TIMESTAMP(3), "resolvedAt" TIMESTAMP(3),
  "resolvedBy" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OperationalAlert_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OperationalAlert_lastSeenAt_idx" ON "OperationalAlert"("lastSeenAt");
CREATE TABLE "OperationalHeartbeat" (
  "name" TEXT NOT NULL, "runId" TEXT NOT NULL, "status" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL, "finishedAt" TIMESTAMP(3), "lastSucceededAt" TIMESTAMP(3), "summary" JSONB,
  CONSTRAINT "OperationalHeartbeat_pkey" PRIMARY KEY ("name")
);
