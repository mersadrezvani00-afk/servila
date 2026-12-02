import { NextResponse } from "next/server";
import { z } from "zod";
import { withApiErrorHandling } from "@/lib/errors/api-error-handler";
import { accountRestaurant, requireCustomerSession, customerError } from "@/lib/customer-auth";
import { prepareCustomerReorder } from "@/lib/customer-orders";
export const POST = withApiErrorHandling<{ params: Promise<{ restaurantSlug: string; orderId: string }> }>(async (request, context) => {
  const origin = request.headers.get("origin"), host = request.headers.get("x-forwarded-host") || request.headers.get("host") || new URL(request.url).host;
  if (!origin || new URL(origin).host !== host) throw customerError("درخواست معتبر نیست.", 403);
  const { restaurantSlug, orderId } = await context.params; z.string().cuid().parse(orderId);
  const restaurant = await accountRestaurant(restaurantSlug), customer = await requireCustomerSession(restaurant.id);
  return NextResponse.json(await prepareCustomerReorder(restaurant.slug, customer.id, orderId), { headers: { "Cache-Control": "private, no-store" } });
}, { module: "order", trackHealth: false });
