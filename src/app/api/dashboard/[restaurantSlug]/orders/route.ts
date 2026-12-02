import { NextResponse } from "next/server";

import { getKitchenOrders } from "@/app/dashboard/[restaurantSlug]/orders/order-data";
import { AppError, attachErrorResponseSource, withApiErrorHandling } from "@/lib/errors";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { requireKitchenAccess } from "@/lib/tenant";

async function handleGet(
  _request: Request,
  { params }: { params: Promise<{ restaurantSlug: string }> },
) {
  try {
    const { restaurantSlug } = await params;
    const access = await requireKitchenAccess(restaurantSlug);
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
    const data = await getKitchenOrders(restaurantSlug);

    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof AppError && error.code === "SUB_403") {
      return attachErrorResponseSource(
        NextResponse.json(
          { error: "UPGRADE_REQUIRED", feature: "orders" },
          { status: 403 },
        ),
        error,
      );
    }
    return NextResponse.json({ message: "Unauthorized" }, { status: 403 });
  }
}

export const GET = withApiErrorHandling(handleGet, { module: "order" });
