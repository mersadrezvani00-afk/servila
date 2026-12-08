import { NextResponse } from "next/server";
import { z } from "zod";
import { customerError } from "@/lib/customer-auth";
import { submitTrackedOrderMessage } from "@/lib/customer-orders";
import { withApiErrorHandling } from "@/lib/errors";
import { orderMessageInput } from "@/lib/order-conversation";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";

export const POST = withApiErrorHandling<{ params: Promise<{ restaurantSlug: string; orderId: string }> }>(async (request, context) => {
  const { restaurantSlug, orderId } = await context.params;
  z.cuid().parse(orderId);
  const ip = clientIpFromHeaders(request.headers);
  const rate = await checkRateLimit({ scope: "order-conversation", identifier: `${restaurantSlug}:${ip === "unknown" ? orderId : ip}`, limit: 12, windowMs: 60_000 });
  if (!rate.allowed) throw customerError("کمی صبر کنید و دوباره تلاش کنید.", 429);
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    throw customerError("درخواست پیام معتبر نیست.");
  }
  const input = z.object({ token: z.string().max(100), message: orderMessageInput }).strict().safeParse(await request.json().catch(() => null));
  if (!input.success) throw customerError("پیام باید بین ۱ و ۶۰۰ نویسه باشد.");
  const message = await submitTrackedOrderMessage(restaurantSlug, orderId, input.data.token, input.data.message);
  return NextResponse.json({ message }, { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" } });
}, { module: "order", trackHealth: false });
