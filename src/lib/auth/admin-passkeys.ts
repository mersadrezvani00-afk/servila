import "server-only";

import type { AdminAuthProof, AdminAuthProofKind } from "@prisma/client";
import { cookies } from "next/headers";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "servila-webauthn-server";

import { prisma } from "@/lib/prisma";
import { hashOpaqueToken, matchingDigests, newOpaqueToken, opaqueTokenPattern } from "./security-token";

const challengeCookie = "mizino-admin-passkey";
const verificationCookie = "mizino-admin-verification";
const challengeLifetimeMs = 5 * 60_000;
const adminSessionLifetimeMs = 8 * 60 * 60_000;
export const adminVerificationLifetimeMs = 5 * 60_000;

export type PasskeyOptions =
  | { type: "register"; options: PublicKeyCredentialCreationOptionsJSON }
  | { type: "authenticate"; options: PublicKeyCredentialRequestOptionsJSON };

type AdminContext = { id: string; sessionVersion: number; adminSessionId?: string };

function relyingParty() {
  const configured = process.env.AUTH_URL ?? process.env.NEXTAUTH_URL ?? process.env.APP_URL;
  if (!configured) throw new Error("AUTH_URL is required for admin passkeys.");
  const url = new URL(configured);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "localhost")) {
    throw new Error("Admin passkeys require an HTTPS origin.");
  }
  return { origin: url.origin, rpID: url.hostname, secure: url.protocol === "https:" };
}

export function currentAdminSession(id: string | undefined, userId: string, sessionVersion: number) {
  if (!id) return null;
  return prisma.adminLoginSession.findUnique({
    where: { id, userId, sessionVersion, expiresAt: { gt: new Date() }, user: { role: "SUPER_ADMIN", isActive: true, sessionVersion } },
    select: { id: true, verifiedAt: true, verificationProofHash: true },
  });
}

export async function adminHasVerification(id: string | undefined, userId: string, sessionVersion: number) {
  const token = (await cookies()).get(verificationCookie)?.value;
  if (!token || !opaqueTokenPattern.test(token)) return false;
  const session = await currentAdminSession(id, userId, sessionVersion);
  return Boolean(session?.verificationProofHash && session.verifiedAt.getTime() > Date.now() - adminVerificationLifetimeMs &&
    matchingDigests(session.verificationProofHash, hashOpaqueToken(token)));
}

export async function prepareAdminPasskey(
  user: AdminContext & { email: string },
  input: { enrollmentCode?: string; stepUp?: boolean },
): Promise<PasskeyOptions | null> {
  const rp = relyingParty();
  const credentials = await prisma.adminPasskey.findMany({ where: { userId: user.id }, select: { id: true } });
  let kind: AdminAuthProofKind = input.stepUp ? "STEP_UP" : "AUTHENTICATE";
  let enrollmentHash: string | undefined;

  if (input.stepUp) {
    if (!await currentAdminSession(user.adminSessionId, user.id, user.sessionVersion)) return null;
  } else if (input.enrollmentCode) {
    if (!opaqueTokenPattern.test(input.enrollmentCode)) return null;
    const enrollment = await prisma.adminPasskeyEnrollment.findUnique({
      where: { userId: user.id, sessionVersion: user.sessionVersion, expiresAt: { gt: new Date() } },
      select: { tokenHash: true },
    });
    if (!enrollment || !matchingDigests(enrollment.tokenHash, hashOpaqueToken(input.enrollmentCode))) return null;
    enrollmentHash = enrollment.tokenHash;
    kind = "ENROLL";
  }

  if (kind !== "ENROLL" && !credentials.length) return null;

  const ceremony: PasskeyOptions = kind === "ENROLL"
    ? {
        type: "register",
        options: await generateRegistrationOptions({
          rpName: "Servila", rpID: rp.rpID, userName: user.email, userID: new TextEncoder().encode(user.id),
          attestationType: "none", excludeCredentials: credentials,
          authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
        }),
      }
    : {
        type: "authenticate",
        options: await generateAuthenticationOptions({ rpID: rp.rpID, allowCredentials: credentials, userVerification: "required" }),
      };

  const jar = await cookies();
  const existing = jar.get(challengeCookie)?.value;
  const token = newOpaqueToken();
  const expiresAt = new Date(Date.now() + challengeLifetimeMs);
  await prisma.$transaction(async (tx) => {
    if (existing && opaqueTokenPattern.test(existing)) {
      await tx.adminAuthProof.deleteMany({ where: { tokenHash: hashOpaqueToken(existing), userId: user.id } });
    }
    await tx.adminAuthProof.create({ data: {
      tokenHash: hashOpaqueToken(token), kind, challenge: ceremony.options.challenge, userId: user.id,
      sessionVersion: user.sessionVersion, enrollmentHash, adminSessionId: input.stepUp ? user.adminSessionId : undefined, expiresAt,
    } });
  });
  jar.set(challengeCookie, token, { expires: expiresAt, secure: rp.secure, httpOnly: true, path: "/", sameSite: "strict" });
  return ceremony;
}

export async function finishAdminPasskey(response: RegistrationResponseJSON | AuthenticationResponseJSON, stepUp?: AdminContext) {
  const jar = await cookies();
  const token = jar.get(challengeCookie)?.value;
  if (!token || !opaqueTokenPattern.test(token)) return null;
  const proof = await prisma.adminAuthProof.findUnique({ where: { tokenHash: hashOpaqueToken(token), expiresAt: { gt: new Date() } } });
  if (!proof?.challenge || proof.kind === "LOGIN_TICKET") return null;
  if (stepUp ? proof.kind !== "STEP_UP" || proof.userId !== stepUp.id || proof.adminSessionId !== stepUp.adminSessionId || proof.sessionVersion !== stepUp.sessionVersion : proof.kind === "STEP_UP") return null;

  const consumed = await prisma.adminAuthProof.deleteMany({ where: { tokenHash: proof.tokenHash, expiresAt: { gt: new Date() } } });
  jar.delete(challengeCookie);
  if (!consumed.count) return null;

  const rp = relyingParty();
  const expected = { expectedChallenge: proof.challenge, expectedOrigin: rp.origin, expectedRPID: rp.rpID, requireUserVerification: true };
  const ticket = stepUp ? null : newOpaqueToken();
  const browserProof = newOpaqueToken();
  const verificationProofHash = hashOpaqueToken(browserProof);
  const verified = proof.kind === "ENROLL"
    ? await verifyRegistrationResponse({ ...expected, response: response as RegistrationResponseJSON }).catch(() => null)
    : await verifyAdminAssertion(proof, response as AuthenticationResponseJSON, expected);
  if (!verified?.verified) return null;

  const saved = await prisma.$transaction(async (tx) => {
    const current = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "User"
      WHERE "id" = ${proof.userId} AND "role" = 'SUPER_ADMIN' AND "isActive"
        AND "sessionVersion" = ${proof.sessionVersion} FOR UPDATE`;
    if (!current.length) return false;

    if ("registrationInfo" in verified && verified.registrationInfo) {
      if (!proof.enrollmentHash) return false;
      const enrollment = await tx.adminPasskeyEnrollment.deleteMany({ where: {
        userId: proof.userId, tokenHash: proof.enrollmentHash, sessionVersion: proof.sessionVersion, expiresAt: { gt: new Date() },
      } });
      if (!enrollment.count) return false;
      const { id, publicKey, counter } = verified.registrationInfo.credential;
      await tx.adminPasskey.create({ data: { id, publicKey: new Uint8Array(publicKey), counter: BigInt(counter), userId: proof.userId } });
      await tx.auditLog.create({ data: { action: "auth.admin_passkey_registered", actorUserId: proof.userId, entityType: "User", entityId: proof.userId } });
    } else if ("oldCounter" in verified) {
      const updated = await tx.adminPasskey.updateMany({
        where: { id: response.id, userId: proof.userId, counter: verified.oldCounter },
        data: { counter: BigInt(verified.authenticationInfo.newCounter) },
      });
      if (!updated.count) return false;
    } else return false;

    const now = new Date();
    if (ticket) {
      await tx.adminAuthProof.create({ data: {
        tokenHash: hashOpaqueToken(ticket), kind: "LOGIN_TICKET", userId: proof.userId,
        challenge: verificationProofHash, sessionVersion: proof.sessionVersion, expiresAt: new Date(now.getTime() + 30_000),
      } });
      return true;
    }

    const refreshed = await tx.adminLoginSession.updateMany({
      where: { id: stepUp?.adminSessionId ?? "", userId: proof.userId, sessionVersion: proof.sessionVersion, expiresAt: { gt: now } },
      data: { verifiedAt: now, verificationProofHash },
    });
    return refreshed.count === 1;
  });
  if (!saved) return null;
  jar.set(verificationCookie, browserProof, {
    maxAge: adminVerificationLifetimeMs / 1000, secure: rp.secure, httpOnly: true, path: "/", sameSite: "strict",
  });
  return { ticket };
}

async function verifyAdminAssertion(
  proof: AdminAuthProof,
  response: AuthenticationResponseJSON,
  expected: Pick<Parameters<typeof verifyAuthenticationResponse>[0], "expectedChallenge" | "expectedOrigin" | "expectedRPID" | "requireUserVerification">,
) {
  if (typeof response?.id !== "string" || response.id.length > 2048) return null;
  const credential = await prisma.adminPasskey.findUnique({
    where: { id: response.id, userId: proof.userId },
    select: { id: true, publicKey: true, counter: true },
  });
  if (!credential) return null;
  const verification = await verifyAuthenticationResponse({
    ...expected, response, credential: { ...credential, publicKey: new Uint8Array(credential.publicKey), counter: Number(credential.counter) },
  }).catch(() => null);
  return verification ? { ...verification, oldCounter: credential.counter } : null;
}

export async function consumeAdminLoginTicket(value: unknown) {
  if (typeof value !== "string" || !opaqueTokenPattern.test(value)) return null;
  const tokenHash = hashOpaqueToken(value);
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const proof = await tx.adminAuthProof.findUnique({ where: { tokenHash, kind: "LOGIN_TICKET", expiresAt: { gt: now } } });
    if (!proof?.challenge) return null;
    const consumed = await tx.adminAuthProof.deleteMany({ where: { tokenHash, expiresAt: { gt: now } } });
    if (!consumed.count) return null;
    const user = await tx.user.findUnique({
      where: { id: proof.userId, isActive: true, role: "SUPER_ADMIN", sessionVersion: proof.sessionVersion },
      select: { id: true, name: true, email: true, isActive: true, image: true, role: true, sessionVersion: true },
    });
    if (!user) return null;
    const session = await tx.adminLoginSession.create({ data: {
      userId: user.id, sessionVersion: user.sessionVersion, verifiedAt: now, verificationProofHash: proof.challenge,
      expiresAt: new Date(now.getTime() + adminSessionLifetimeMs),
    } });
    await tx.auditLog.create({ data: { action: "auth.admin_passkey_signed_in", actorUserId: user.id, entityType: "AdminLoginSession", entityId: session.id } });
    return { ...user, adminSessionId: session.id };
  });
}
