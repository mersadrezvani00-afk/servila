CREATE TYPE "OrderMessageSender" AS ENUM ('GUEST', 'STAFF');

CREATE TABLE "OrderMessage" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "orderId" TEXT NOT NULL,
  "restaurantId" TEXT NOT NULL,
  "sender" "OrderMessageSender" NOT NULL,
  "requestId" UUID NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "staffReadAt" TIMESTAMP(3),
  CONSTRAINT "OrderMessage_body_length_check" CHECK (char_length(btrim("body")) BETWEEN 1 AND 600),
  CONSTRAINT "OrderMessage_orderId_restaurantId_fkey" FOREIGN KEY ("orderId", "restaurantId") REFERENCES "orders"("id", "restaurantId") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "OrderMessage_orderId_sender_requestId_key" ON "OrderMessage"("orderId", "sender", "requestId");
CREATE INDEX "OrderMessage_orderId_createdAt_idx" ON "OrderMessage"("orderId", "createdAt");
CREATE INDEX "OrderMessage_orderId_sender_staffReadAt_idx" ON "OrderMessage"("orderId", "sender", "staffReadAt");
