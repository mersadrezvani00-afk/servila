import { NextResponse } from "next/server";
import { z } from "zod";

import {
  AppError,
  attachErrorResponseSource,
  withApiErrorHandling,
} from "@/lib/errors";
import { PaymentProviderError } from "@/lib/payments/provider";
import { customerPaymentErrorMessage, customerPaymentMessages } from "@/lib/payments/customer-messages";
import { startOrderPayment } from "@/lib/payments/service";
import { prisma } from "@/lib/prisma";
import { restaurantDomainScopeHeader } from "@/lib/restaurant-domain";

const initialPaymentSchema = z.object({
  orderId: z.string().cuid(),
  restaurantSlug: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i),
  tableSessionId: z.union([z.literal(""), z.string().cuid()]).optional(),
}).strict();
const inputSchema = z.union([initialPaymentSchema, z.object({
  paymentId: z.string().cuid(),
  accessToken: z.string().min(1).max(128),
}).strict()]);

async function handlePost(request: Request) {
  try {
    const parsed = inputSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "اطلاعات پرداخت سفارش معتبر نیست. صفحهٔ پیگیری سفارش را دوباره باز کنید." },
        { status: 400 },
      );
    }

    const domainScope = request.headers.get(restaurantDomainScopeHeader);
    if (domainScope) {
      const ownsPayment = "orderId" in parsed.data ? parsed.data.restaurantSlug === domainScope : await prisma.payment.findFirst({
        where: { id: parsed.data.paymentId, restaurant: { slug: domainScope } }, select: { id: true },
      });
      if (!ownsPayment) return NextResponse.json({ success: false, message: "سفارش متعلق به این منو نیست." }, { status: 404 });
    }
    const result = await startOrderPayment(parsed.data);
    return NextResponse.json({
      success: true,
      message: customerPaymentMessages.redirecting,
      data: { paymentUrl: result.paymentUrl },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return attachErrorResponseSource(NextResponse.json(
        {
          success: false,
          error: "UPGRADE_REQUIRED",
          feature: "payments",
          message: error.code === "SUB_403" ? "پرداخت آنلاین برای این رستوران فعال نیست. روش تسویه را با صندوق بررسی کنید." : customerPaymentMessages.startFailed,
        },
        { status: error.status },
      ), error);
    }

    const known = error instanceof PaymentProviderError;
    const status =
      known &&
      ["ORDER_ALREADY_PAID", "ORDER_PAYMENT_METHOD_CASH", "ORDER_PAYMENT_EXPIRED", "ORDER_PAYMENT_CURRENCY_UNVERIFIED", "PAYMENT_RETRY_NOT_ALLOWED", "PAYMENT_INITIALIZATION_IN_PROGRESS"].includes(error.code)
        ? 409
        : known && error.code === "ORDER_PAYMENT_UNAVAILABLE"
          ? 403
          : 500;
    return attachErrorResponseSource(NextResponse.json(
      {
        success: false,
        message: customerPaymentErrorMessage(known ? error.code : undefined),
        ...(known ? { errorCode: error.code } : {}),
      },
      { status },
    ), error);
  }
}

export const POST = withApiErrorHandling(handlePost, { module: "payment" });
