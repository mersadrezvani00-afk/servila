import { createHmac, timingSafeEqual } from "node:crypto";
const TTL = 30 * 86400000;
export function trackingToken(restaurantId: string, orderId: string, createdAt: Date, secret: string) {
  if (secret.length < 32) throw new Error("Tracking secret is not configured");
  const expires = Math.floor((createdAt.valueOf() + TTL) / 1000);
  const signature = createHmac("sha256", secret).update(`mizino:order-tracking:v1:${restaurantId}:${orderId}:${expires}`).digest("hex");
  return `${expires}.${signature}`;
}
export function verifyTrackingToken(token: string, restaurantId: string, orderId: string, secret: string, now = new Date()) {
  const match = /^(\d{10})\.([a-f0-9]{64})$/.exec(token);
  if (!match || secret.length < 32 || Number(match[1]) * 1000 <= now.valueOf() || Number(match[1]) * 1000 > now.valueOf() + TTL + 60000) return false;
  const expected = createHmac("sha256", secret).update(`mizino:order-tracking:v1:${restaurantId}:${orderId}:${match[1]}`).digest();
  return timingSafeEqual(expected, Buffer.from(match[2], "hex"));
}
