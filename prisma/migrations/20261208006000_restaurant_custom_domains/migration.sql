CREATE TYPE "RestaurantDomainStatus" AS ENUM ('PENDING_DNS', 'PENDING_TLS', 'ACTIVE');

CREATE TABLE "RestaurantCustomDomain" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "verificationCode" TEXT NOT NULL,
    "status" "RestaurantDomainStatus" NOT NULL DEFAULT 'PENDING_DNS',
    "dnsVerifiedAt" TIMESTAMP(3),
    "tlsVerifiedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RestaurantCustomDomain_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RestaurantCustomDomain_active_verification_check" CHECK ("status" <> 'ACTIVE' OR ("dnsVerifiedAt" IS NOT NULL AND "tlsVerifiedAt" IS NOT NULL))
);

CREATE UNIQUE INDEX "RestaurantCustomDomain_restaurantId_key" ON "RestaurantCustomDomain"("restaurantId");
CREATE INDEX "RestaurantCustomDomain_hostname_status_idx" ON "RestaurantCustomDomain"("hostname", "status");
CREATE UNIQUE INDEX "RestaurantCustomDomain_verified_hostname_key" ON "RestaurantCustomDomain"("hostname") WHERE "status" IN ('PENDING_TLS', 'ACTIVE');
ALTER TABLE "RestaurantCustomDomain" ADD CONSTRAINT "RestaurantCustomDomain_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
