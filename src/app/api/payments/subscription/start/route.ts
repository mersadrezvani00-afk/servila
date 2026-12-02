import { NextResponse } from "next/server";
import { z } from "zod";

import {
  attachErrorResponseSource,
  withApiErrorHandling,
} from "@/lib/errors";
import { PaymentProviderError } from "@/lib/payments/provider";
import { customerPaymentErrorMessage, customerPaymentMessages } from "@/lib/payments/customer-messages";
import { startSubscriptionPayment } from "@/lib/payments/service";
import { requireRestaurantOwner } from "@/lib/tenant";

const inputSchema = z.object({
  planId: z.string().cuid(),
  restaurantSlug: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i),
});

async function handlePost(request: Request) {
  try {
    const parsed = inputSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "پلن انتخاب‌شده معتبر نیست." },
        { status: 400 },
      );
    }

    const access = await requireRestaurantOwner(parsed.data.restaurantSlug);
    const result = await startSubscriptionPayment({
      planId: parsed.data.planId,
      restaurantId: access.restaurant.id,
    });
    return NextResponse.json({
      success: true,
      message: customerPaymentMessages.redirecting,
      data: { paymentUrl: result.paymentUrl },
    });
  } catch (error) {
    const known = error instanceof PaymentProviderError;
    const message = customerPaymentErrorMessage(known ? error.code : undefined, "پرداخت اشتراک شروع نشد. از صورتحساب دوباره تلاش کنید.");
    return attachErrorResponseSource(NextResponse.json(
      {
        success: false,
        message,
        ...(known ? { errorCode: error.code } : {}),
      },
      { status: known ? 400 : 500 },
    ), error);
  }
}

export const POST = withApiErrorHandling(handlePost, {
  module: "subscription",
});
