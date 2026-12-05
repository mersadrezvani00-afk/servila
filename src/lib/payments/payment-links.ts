import { createHmac } from "node:crypto";

import { matchingDigests } from "@/lib/auth/security-token";

const resultLifetimeSeconds = 30 * 60;
const returnLifetimeSeconds = 60 * 60;

function linkSignature(purpose: "result" | "return", paymentId: string, expiry: number) {
  const secret = process.env.PAYMENT_LINK_SECRET?.trim() || process.env.AUTH_SECRET?.trim() || process.env.PAYMENT_SETTINGS_ENCRYPTION_KEY?.trim();
  if (!secret || secret.length < 32) throw new Error("A strong payment link signing key is required.");
  return createHmac("sha256", secret).update(JSON.stringify(["servila-payment-link-v1", purpose, paymentId, expiry])).digest("base64url");
}

function signedLink(purpose: "result" | "return", paymentId: string, expiry: number) {
  return `${expiry}.${linkSignature(purpose, paymentId, expiry)}`;
}

function linkExpiry(purpose: "result" | "return", paymentId: string, token: string | null | undefined, lifetime: number, now: Date) {
  const match = /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(token ?? "");
  if (!match) return null;
  const expiry = Number(match[1]);
  const seconds = Math.floor(now.getTime() / 1000);
  if (expiry <= seconds || expiry > seconds + lifetime) return null;
  return matchingDigests(linkSignature(purpose, paymentId, expiry), match[2]) ? expiry : null;
}

export function paymentResultAccessToken(paymentId: string, now = new Date(), latestExpiry = Number.POSITIVE_INFINITY) {
  const expiry = Math.min(Math.floor(now.getTime() / 1000) + resultLifetimeSeconds, latestExpiry);
  return signedLink("result", paymentId, expiry);
}

export function verifyPaymentResultAccess(paymentId: string, token: string | null | undefined, now = new Date()) {
  return linkExpiry("result", paymentId, token, resultLifetimeSeconds, now) !== null;
}

export function paymentGatewayCallbackUrl(base: string, paymentId: string, now = new Date()) {
  const callback = new URL(base);
  const expiry = Math.floor(now.getTime() / 1000) + returnLifetimeSeconds;
  callback.searchParams.set("returnProof", signedLink("return", paymentId, expiry));
  return callback.toString();
}

export function verifyPaymentReturn(paymentId: string, proof: string | null, now = new Date()) {
  return linkExpiry("return", paymentId, proof, returnLifetimeSeconds, now);
}
