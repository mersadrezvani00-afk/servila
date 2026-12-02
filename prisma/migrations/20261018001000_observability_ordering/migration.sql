ALTER TABLE "OperationalObservation" ADD COLUMN "sequence" BIGSERIAL NOT NULL;
CREATE UNIQUE INDEX "OperationalObservation_sequence_key" ON "OperationalObservation"("sequence");
ALTER TABLE "OperationalAlert" ADD COLUMN "lastSequence" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "resolvedSequence" BIGINT NOT NULL DEFAULT 0;
