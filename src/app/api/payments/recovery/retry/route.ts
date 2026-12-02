import { NextResponse } from "next/server";
import { z } from "zod";

import {
  AppError,
  attachErrorResponseSource,
  withApiErrorHandling,
} from "@/lib/errors";
import { PaymentProviderError } from "@/lib/payments/provider";
import { retryRestaurantPayment } from "@/lib/payments/recovery";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner } from "@/lib/tenant";

const retrySchema = z.object({
  paymentId: z.string().cuid(),
  restaurantSlug: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i),
});

async function handlePost(request: Request) {
  try {
    const parsed = retrySchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "اطلاعات بازیابی پرداخت معتبر نیست." },
        { status: 400 },
      );
    }
    const access = await requireRestaurantOwner(parsed.data.restaurantSlug);
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "payments");
    const result = await retryRestaurantPayment({
      paymentId: parsed.data.paymentId,
      restaurantId: access.restaurant.id,
      restaurantSlug: access.restaurant.slug,
      userId: access.user.id,
    });

    return NextResponse.json({
      success: true,
      message: "درخواست پرداخت مجدداً ایجاد شد.",
      data: {
        paymentUrl: result.paymentUrl,
        traceId: result.traceId,
      },
    });
  } catch (error) {
    if (error instanceof AppError && error.code === "SUB_403") {
      return attachErrorResponseSource(
        NextResponse.json(
          { error: "UPGRADE_REQUIRED", feature: "payments" },
          { status: 403 },
        ),
        error,
      );
    }
    const known = error instanceof PaymentProviderError;
    const status =
      known &&
      [
        "PAYMENT_RETRY_NOT_ALLOWED",
        "PAYMENT_RETRY_IN_PROGRESS",
        "PAYMENT_RETRY_STALE",
        "PAYMENT_TYPE_INVALID",
      ].includes(error.code)
        ? 409
        : known && error.code === "PAYMENT_NOT_FOUND"
          ? 404
          : 500;
    return attachErrorResponseSource(
      NextResponse.json(
        {
          success: false,
          message: known
            ? error.message
            : "بازیابی پرداخت انجام نشد. دوباره تلاش کنید.",
          ...(known ? { errorCode: error.code } : {}),
        },
        { status },
      ),
      error,
    );
  }
}

export const POST = withApiErrorHandling(handlePost, { module: "payment" });
