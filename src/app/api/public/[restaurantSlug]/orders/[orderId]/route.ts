import { NextResponse } from "next/server";
import { z } from "zod";
import { withApiErrorHandling } from "@/lib/errors/api-error-handler";
import { readTrackedOrder, submitTrackedOrderFeedback } from "@/lib/customer-orders";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { customerError } from "@/lib/customer-auth";
import { orderFeedbackInput } from "@/lib/order-feedback";

type OrderContext = { params: Promise<{ restaurantSlug: string; orderId: string }> };
const privateHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };

export const dynamic = "force-dynamic";
export const GET = withApiErrorHandling<OrderContext>(async (request, context) => {
  const { restaurantSlug, orderId } = await context.params; z.string().cuid().parse(orderId);
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (token.length > 100) throw customerError("سفارش در دسترس نیست.", 404);
  const ip = clientIpFromHeaders(request.headers);
  const rate = await checkRateLimit({ scope: "order-tracking", identifier: `${restaurantSlug}:${ip === "unknown" ? `order:${orderId}` : ip}`, limit: 60, windowMs: 60000 });
  if (!rate.allowed) throw customerError("کمی صبر کنید و دوباره تلاش کنید.", 429);
  return NextResponse.json(await readTrackedOrder(restaurantSlug, orderId, token), { headers: privateHeaders });
}, { module: "order", trackHealth: false });

export const POST = withApiErrorHandling<OrderContext>(async (request, context) => {
  const { restaurantSlug, orderId } = await context.params;
  z.string().cuid().parse(orderId);
  const ip = clientIpFromHeaders(request.headers);
  const rate = await checkRateLimit({ scope: "order-feedback", identifier: `${restaurantSlug}:${ip === "unknown" ? `order:${orderId}` : ip}`, limit: 15, windowMs: 60_000 });
  if (!rate.allowed) throw customerError("کمی صبر کنید و دوباره تلاش کنید.", 429);
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    throw customerError("درخواست بازخورد معتبر نیست.");
  }
  const input = orderFeedbackInput.safeParse(await request.json().catch(() => null));
  if (!input.success) throw customerError("یک امتیاز از ۱ تا ۵ یا نظری تا ۴۰۰ نویسه وارد کنید.");
  return NextResponse.json(await submitTrackedOrderFeedback(restaurantSlug, orderId, input.data), { headers: privateHeaders });
}, { module: "order", trackHealth: false });
