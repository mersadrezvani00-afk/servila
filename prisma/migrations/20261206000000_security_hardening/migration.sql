BEGIN;

-- CreateEnum
CREATE TYPE "AdminAuthProofKind" AS ENUM ('ENROLL', 'AUTHENTICATE', 'LOGIN_TICKET', 'STEP_UP');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "AdminRestaurantWorkspace" ADD COLUMN     "adminSessionId" TEXT;

-- CreateTable
CREATE TABLE "AdminPasskey" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "publicKey" BYTEA NOT NULL,
    "counter" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminPasskey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminPasskeyEnrollment" (
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "sessionVersion" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminPasskeyEnrollment_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AdminAuthProof" (
    "tokenHash" TEXT NOT NULL,
    "kind" "AdminAuthProofKind" NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionVersion" INTEGER NOT NULL,
    "challenge" TEXT,
    "enrollmentHash" TEXT,
    "adminSessionId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminAuthProof_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "AdminLoginSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionVersion" INTEGER NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminLoginSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistrationChallenge" (
    "tokenHash" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "restaurantName" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistrationChallenge_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "SecurityThrottle" (
    "key" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SecurityThrottle_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "AdminPasskey_userId_idx" ON "AdminPasskey"("userId");

-- CreateIndex
CREATE INDEX "AdminAuthProof_expiresAt_idx" ON "AdminAuthProof"("expiresAt");

-- CreateIndex
CREATE INDEX "AdminAuthProof_userId_idx" ON "AdminAuthProof"("userId");

-- CreateIndex
CREATE INDEX "AdminLoginSession_userId_idx" ON "AdminLoginSession"("userId");

-- CreateIndex
CREATE INDEX "AdminLoginSession_expiresAt_idx" ON "AdminLoginSession"("expiresAt");

-- CreateIndex
CREATE INDEX "RegistrationChallenge_expiresAt_idx" ON "RegistrationChallenge"("expiresAt");

-- CreateIndex
CREATE INDEX "SecurityThrottle_expiresAt_idx" ON "SecurityThrottle"("expiresAt");

-- CreateIndex
CREATE INDEX "AdminRestaurantWorkspace_adminSessionId_idx" ON "AdminRestaurantWorkspace"("adminSessionId");

-- AddForeignKey
ALTER TABLE "AdminRestaurantWorkspace" ADD CONSTRAINT "AdminRestaurantWorkspace_adminSessionId_fkey" FOREIGN KEY ("adminSessionId") REFERENCES "AdminLoginSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminPasskey" ADD CONSTRAINT "AdminPasskey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminPasskeyEnrollment" ADD CONSTRAINT "AdminPasskeyEnrollment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminAuthProof" ADD CONSTRAINT "AdminAuthProof_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminLoginSession" ADD CONSTRAINT "AdminLoginSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
