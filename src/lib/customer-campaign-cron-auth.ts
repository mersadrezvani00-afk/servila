import { createHash, timingSafeEqual } from "node:crypto";

export function validCustomerCampaignCronSecret(authorization: string | null, secret: string | undefined) {
  const expected = secret?.trim();
  if (!expected || expected.length < 32 || !authorization?.startsWith("Bearer ") || authorization.length > 2048) return false;
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(authorization.slice(7)), hash(expected));
}
