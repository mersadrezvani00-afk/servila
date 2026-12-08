ALTER TABLE "Restaurant" ADD COLUMN "reservationSettings" JSONB;
CREATE TYPE "ReservationStatus" AS ENUM ('HELD', 'CONFIRMED', 'CANCELLED', 'EXPIRED', 'CHECKED_IN');
CREATE TABLE "ReservationEvent" (
  "id" TEXT PRIMARY KEY, "restaurantId" TEXT NOT NULL REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL, "startsAt" TIMESTAMP(3) NOT NULL, "endsAt" TIMESTAMP(3) NOT NULL, "closesAt" TIMESTAMP(3) NOT NULL,
  "capacity" INTEGER NOT NULL, "maxPerBooking" INTEGER NOT NULL, "published" BOOLEAN NOT NULL DEFAULT false,
  CHECK ("startsAt" < "endsAt" AND "closesAt" <= "startsAt" AND "maxPerBooking" BETWEEN 1 AND "capacity")
);
CREATE TABLE "Reservation" (
  "id" TEXT PRIMARY KEY, "restaurantId" TEXT NOT NULL REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "tableId" TEXT REFERENCES "restaurant_tables"("id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  "eventId" TEXT REFERENCES "ReservationEvent"("id") ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED,
  "guestName" TEXT NOT NULL, "guestPhone" TEXT NOT NULL, "partySize" INTEGER NOT NULL, "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL, "blocksUntil" TIMESTAMP(3) NOT NULL, "holdUntil" TIMESTAMP(3), "cancelUntil" TIMESTAMP(3) NOT NULL,
  "deposit" INTEGER NOT NULL DEFAULT 0, "currency" TEXT NOT NULL, "status" "ReservationStatus" NOT NULL DEFAULT 'CONFIRMED',
  "paymentReview" BOOLEAN NOT NULL DEFAULT false, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (num_nonnulls("tableId", "eventId") = 1 AND "partySize" > 0 AND "deposit" >= 0 AND "startsAt" < "endsAt" AND "endsAt" <= "blocksUntil")
);
CREATE INDEX "ReservationEvent_restaurantId_startsAt_idx" ON "ReservationEvent"("restaurantId", "startsAt");
CREATE INDEX "Reservation_restaurantId_startsAt_idx" ON "Reservation"("restaurantId", "startsAt");
CREATE INDEX "Reservation_tableId_startsAt_idx" ON "Reservation"("tableId", "startsAt");
CREATE INDEX "Reservation_eventId_status_idx" ON "Reservation"("eventId", "status");
ALTER TABLE "Payment" ADD COLUMN "reservationId" TEXT REFERENCES "Reservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "Payment_reservationId_key" ON "Payment"("reservationId");
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_reservation_scope" CHECK ("reservationId" IS NULL OR ("orderId" IS NULL AND "subscriptionId" IS NULL AND "posBillPartId" IS NULL));
