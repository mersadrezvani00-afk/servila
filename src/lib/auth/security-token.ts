import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const opaqueTokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function newOpaqueToken() {
  return randomBytes(32).toString("base64url");
}

export function hashOpaqueToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function matchingDigests(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
