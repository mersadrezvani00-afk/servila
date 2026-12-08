import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { StaffIdentity } from "./auth";
import { StaffApiError } from "./errors";

const lifetime = 4 * 60 * 60_000;
const claimsSchema = z.object({ userId: z.cuid(), restaurantId: z.cuid(), shiftId: z.cuid(), currency: z.string().min(1).max(12), issuedAt: z.number().int(), validUntil: z.number().int() }).strict();
function signature(payload: string) {
  const key = process.env.STAFF_APP_TOKEN_SECRET || process.env.AUTH_SECRET;
  if (!key || key.length < 32) throw new StaffApiError(503, "کلید امن صندوق آفلاین در دسترس نیست.");
  return createHmac("sha256", key).update(`servila-offline-cash:${payload}`).digest();
}

export function issueOfflineCashGrant(identity: StaffIdentity, shiftId: string, currency: string, now = Date.now()) {
  const validUntil = now + lifetime;
  const claims = { userId: identity.access.user.id, restaurantId: identity.access.restaurant.id, shiftId, currency, issuedAt: now, validUntil };
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return { grant: `${payload}.${signature(payload).toString("base64url")}`, validUntil: new Date(validUntil).toISOString() };
}

export function verifyOfflineCashGrant(identity: StaffIdentity, token: string, at: Date) {
  const invalid = () => new StaffApiError(409, "زمان یا مجوز ثبت آفلاین خارج از بازهٔ صندوق است.", "OFFLINE_GRANT_EXPIRED");
  const [payload, digest, extra] = token.split(".");
  if (!payload || !digest || extra !== undefined || token.length > 1024) throw invalid();
  const expected = signature(payload), received = Buffer.from(digest, "base64url");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw invalid();
  try {
    const claims = claimsSchema.parse(JSON.parse(Buffer.from(payload, "base64url").toString()));
    if (claims.userId !== identity.access.user.id || claims.restaurantId !== identity.access.restaurant.id || +at < claims.issuedAt - 60_000 ||
      +at > claims.validUntil || +at > Date.now() + 60_000) throw invalid();
    return claims;
  } catch { throw invalid(); }
}
