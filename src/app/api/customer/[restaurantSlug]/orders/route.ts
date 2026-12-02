import { NextResponse } from "next/server";
import { withApiErrorHandling } from "@/lib/errors/api-error-handler";
import { accountRestaurant, requireCustomerSession } from "@/lib/customer-auth";
import { customerOrderHistory } from "@/lib/customer-orders";
export const dynamic = "force-dynamic";
export const GET = withApiErrorHandling<{ params: Promise<{ restaurantSlug: string }> }>(async (request, context) => {
  const restaurant = await accountRestaurant((await context.params).restaurantSlug), customer = await requireCustomerSession(restaurant.id);
  return NextResponse.json(await customerOrderHistory(restaurant, customer.id, Number(new URL(request.url).searchParams.get("page") || 1)), { headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}, { module: "order", trackHealth: false });
