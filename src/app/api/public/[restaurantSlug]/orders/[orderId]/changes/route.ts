import { NextResponse } from "next/server";
import { z } from "zod";
import { customerError } from "@/lib/customer-auth";
import { submitTrackedQuantityChange } from "@/lib/customer-orders";
import { withApiErrorHandling } from "@/lib/errors";
import { quantityChangeInput } from "@/lib/order-change-options";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";

export const POST = withApiErrorHandling<{ params: Promise<{ restaurantSlug: string; orderId: string }> }>(async (request, context) => {
  const { restaurantSlug, orderId } = await context.params;
  z.cuid().parse(orderId);
  const ip = clientIpFromHeaders(request.headers);
  const rate = await checkRateLimit({ scope: "order-quantity-change", identifier: `${restaurantSlug}:${ip === "unknown" ? orderId : ip}`, limit: 10, windowMs: 60_000 });
  if (!rate.allowed) throw customerError("کمی صبر کنید و دوباره تلاش کنید.", 429);
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") throw customerError("درخواست اصلاح معتبر نیست.");
  const input = z.object({ token: z.string().max(100), change: quantityChangeInput }).strict().safeParse(await request.json().catch(() => null));
  if (!input.success) throw customerError("تعدادهای پیشنهادی معتبر نیستند.");
  const result = await submitTrackedQuantityChange(restaurantSlug, orderId, input.data.token, input.data.change);
  return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" } });
}, { module: "order", trackHealth: false });
