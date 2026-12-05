import "dotenv/config";

import { PrismaClient } from "@prisma/client";

import { hashOpaqueToken, newOpaqueToken } from "../src/lib/auth/security-token";

const prisma = new PrismaClient();

async function main() {
  const [emailInput, mode, ...rest] = process.argv.slice(2);
  if (!emailInput || (mode !== undefined && mode !== "--recover") || rest.length) {
    throw new Error("Usage: node --import tsx scripts/issue-admin-passkey.ts ADMIN_EMAIL [--recover]");
  }

  const email = emailInput.trim().toLowerCase();
  const token = newOpaqueToken();
  const expiresAt = new Date(Date.now() + 60 * 60_000);
  await prisma.$transaction(async (tx) => {
    const [admin] = await tx.$queryRaw<{ id: string; sessionVersion: number }[]>`SELECT "id", "sessionVersion" FROM "User"
      WHERE "email" = ${email} AND "role" = 'SUPER_ADMIN' AND "isActive" FOR UPDATE`;
    if (!admin) throw new Error("No active platform admin matches this email.");

    let sessionVersion = admin.sessionVersion;
    if (mode === "--recover") {
      const updated = await tx.user.update({ where: { id: admin.id }, data: { sessionVersion: { increment: 1 } }, select: { sessionVersion: true } });
      sessionVersion = updated.sessionVersion;
      await tx.adminLoginSession.deleteMany({ where: { userId: admin.id } });
      await tx.adminPasskey.deleteMany({ where: { userId: admin.id } });
    }

    const code = { tokenHash: hashOpaqueToken(token), expiresAt, sessionVersion };
    await tx.adminPasskeyEnrollment.upsert({ where: { userId: admin.id }, update: code, create: { ...code, userId: admin.id } });
    await tx.auditLog.create({ data: {
      action: mode === "--recover" ? "auth.admin_passkey_recovery" : "auth.admin_passkey_enrollment_issued",
      entityType: "User", entityId: admin.id, metadata: { source: "server_terminal" },
    } });
  });

  console.log("One-time enrollment code (valid for one hour):");
  console.log(token);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Could not issue an enrollment code.");
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
