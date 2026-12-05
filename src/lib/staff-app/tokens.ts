import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { StaffApiError } from "./errors";

export const STAFF_TOKEN_SECONDS = 8 * 60 * 60;
const audience = "mizino-companion-v1";
const schema = z.object({
  sub: z.string().cuid(), rid: z.string().cuid(), stamp: z.string().length(64),
  jti: z.string().uuid(), iat: z.number().int(), exp: z.number().int(),
  aud: z.literal(audience),
}).strict();
export type StaffToken = z.infer<typeof schema>;

function signingKey() {
  const secret = process.env.STAFF_APP_TOKEN_SECRET || process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new StaffApiError(503, "کلید امن ورود اپ روی سرور تنظیم نشده است.", "AUTH_NOT_CONFIGURED");
  return createHmac("sha256", secret).update(audience).digest();
}
export function credentialStamp(passwordHash: string, sessionVersion = 0) {
  const key = sessionVersion === 0 ? passwordHash : `${sessionVersion}:${passwordHash}`;
  return createHash("sha256").update(key).digest("hex");
}
function mac(value: string) { return createHmac("sha256", signingKey()).update(value).digest(); }

export function issueStaffToken(userId: string, restaurantId: string, passwordHash: string, now = Date.now(), sessionVersion = 0) {
  const iat = Math.floor(now / 1000);
  const claims: StaffToken = { sub: userId, rid: restaurantId, stamp: credentialStamp(passwordHash, sessionVersion),
    jti: randomUUID(), aud: audience, iat, exp: iat + STAFF_TOKEN_SECONDS };
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const input = `${header}.${payload}`;
  return { accessToken: `${input}.${mac(input).toString("base64url")}`, expiresAt: new Date(claims.exp * 1000).toISOString(), claims };
}

export function verifyStaffToken(token: string, now = Date.now()): StaffToken {
  const invalid = () => new StaffApiError(401, "نشست ورود معتبر نیست؛ دوباره وارد شوید.", "SESSION_EXPIRED");
  if (token.length > 2000 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw invalid();
  const [header, payload, signature] = token.split(".");
  const expected = mac(`${header}.${payload}`);
  const received = Buffer.from(signature, "base64url");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw invalid();
  try {
    const algorithm = JSON.parse(Buffer.from(header, "base64url").toString());
    if (algorithm.alg !== "HS256" || algorithm.typ !== "JWT") throw invalid();
    const claims = schema.parse(JSON.parse(Buffer.from(payload, "base64url").toString()));
    const seconds = Math.floor(now / 1000);
    if (claims.exp <= seconds || claims.iat > seconds + 30 || claims.exp - claims.iat !== STAFF_TOKEN_SECONDS) throw invalid();
    return claims;
  } catch { throw invalid(); }
}
