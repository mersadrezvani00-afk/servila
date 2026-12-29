import "server-only";
import { createHmac, randomInt } from "node:crypto";
import { prisma } from "../prisma";
import { claimSecurityAttempt } from "./security-throttle";

type Identity = { id: string; email: string; sessionVersion: number };
function digest(identity: Identity, code: string, at: Date) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw Error("Missing auth configuration");
  return createHmac("sha256", secret)
    .update(
      JSON.stringify(["profile-email", identity.id, identity.email, identity.sessionVersion, at.toISOString(), code]),
    )
    .digest("hex");
}

const eligible = { isActive: true, emailVerified: null, role: "USER", passwordHash: { not: null } } as const;
export async function sendProfileCode(identity: Identity, send: (to: string, code: string) => Promise<void>) {
  if (
    !(await claimSecurityAttempt({ scope: "profile-email-send", identifier: identity.id, limit: 3, windowMs: 3600000 }))
  )
    return false;
  const now = new Date(),
    code = randomInt(0, 100000000).toString().padStart(8, "0");
  const resetTokenHash = digest(identity, code, now);
  const claim = await prisma.user.updateMany({
    where: {
      ...identity,
      ...eligible,
      OR: [{ resetRequestedAt: null }, { resetRequestedAt: { lt: new Date(now.getTime() - 60000) } }],
    },
    data: { resetTokenHash, resetRequestedAt: now, resetExpiresAt: new Date(now.getTime() + 600000) },
  });
  if (!claim.count) return false;
  try {
    await send(identity.email, code);
    return true;
  } catch {
    await prisma.user.updateMany({
      where: { id: identity.id, resetTokenHash },
      data: { resetTokenHash: null, resetExpiresAt: null, resetRequestedAt: null },
    });
    return false;
  }
}
export async function confirmProfileEmail(identity: Identity, code: string) {
  if (
    !/^\d{8}$/.test(code) ||
    !(await claimSecurityAttempt({
      scope: "profile-email-confirm",
      identifier: identity.id,
      limit: 5,
      windowMs: 600000,
    }))
  )
    return false;
  const row = await prisma.user.findFirst({ where: { ...identity, ...eligible }, select: { resetRequestedAt: true } });
  if (!row?.resetRequestedAt) return false;
  const now = new Date();
  const updated = await prisma.user.updateMany({
    where: {
      ...identity,
      ...eligible,
      resetTokenHash: digest(identity, code, row.resetRequestedAt),
      resetExpiresAt: { gt: now },
    },
    data: { emailVerified: now, resetTokenHash: null, resetRequestedAt: null, resetExpiresAt: null },
  });
  return updated.count === 1;
}
