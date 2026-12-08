ALTER TABLE "OrderFeedback"
  ADD COLUMN "comment" TEXT,
  ADD COLUMN "allowPublication" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "publishedAt" TIMESTAMP(3),
  ADD CONSTRAINT "OrderFeedback_comment_length_check"
    CHECK ("comment" IS NULL OR char_length(btrim("comment")) BETWEEN 1 AND 400),
  ADD CONSTRAINT "OrderFeedback_publication_check"
    CHECK (("comment" IS NOT NULL OR NOT "allowPublication") AND ("publishedAt" IS NULL OR "allowPublication"));

CREATE INDEX "OrderFeedback_restaurantId_publishedAt_idx" ON "OrderFeedback"("restaurantId", "publishedAt");
