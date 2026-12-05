import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/auth";
import {
  attachErrorResponseSource,
  withApiErrorHandling,
} from "@/lib/errors";
import {
  getPaymentProvider,
  resolvePaymentConfiguration,
} from "@/lib/payments/provider-registry";
import { PaymentProviderError } from "@/lib/payments/provider";
import { prisma } from "@/lib/prisma";
import { hasRecentAdminVerification, requireAdminCrossTenantAccess } from "@/lib/tenant";

const requestSchema = z.object({
  restaurantId: z.string().cuid().optional(),
});

async function handlePost(request: Request) {
  try {
    const session = await auth();
    if (
      !session?.user?.id ||
      session.user.isActive === false ||
      session.user.role !== "SUPER_ADMIN"
    ) {
      return NextResponse.json(
        { success: false, message: "دسترسی غیرمجاز است." },
        { status: 401 },
      );
    }
    if (!await hasRecentAdminVerification(session.user)) {
      return NextResponse.json({ success: false, message: "برای تست درگاه، هویت ادمین را با Passkey دوباره تأیید کنید." }, { status: 403 });
    }
    const payload: unknown = await request.json().catch(() => ({}));
    const parsed = requestSchema.safeParse(payload);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "درخواست تست معتبر نیست." },
        { status: 400 },
      );
    }
    await requireAdminCrossTenantAccess(
      parsed.data.restaurantId
        ? `Test payment gateway configuration for restaurant ${parsed.data.restaurantId}`
        : "Test the platform payment gateway configuration",
    );

    const configuration = await resolvePaymentConfiguration(
      parsed.data.restaurantId,
    );
    const provider = getPaymentProvider("ZARINPAL", {
      merchantId: configuration.merchantId,
      mode: configuration.mode,
    });
    await provider.createPayment({
      amount: 10_000,
      callbackUrl: configuration.callbackUrl,
      description: "آزمایش اتصال درگاه پرداخت سرویلا",
      metadata: { purpose: "connection_test" },
    });
    await prisma.auditLog.create({
      data: {
        action: "settings.payment_connection_tested",
        actorUserId: session.user.id,
        entityId: parsed.data.restaurantId ?? "platform",
        entityType: "PaymentGateway",
        metadata: {
          mode: configuration.mode,
          provider: "ZARINPAL",
          success: true,
        },
        restaurantId: parsed.data.restaurantId,
      },
    });

    return NextResponse.json({
      success: true,
      message:
        configuration.gatewaySource === "custom"
          ? "اتصال درگاه اختصاصی رستوران با موفقیت برقرار شد."
          : "اتصال درگاه پلتفرم با موفقیت برقرار شد.",
    });
  } catch (error) {
    const providerMessages: Record<string, string> = {
      ZARINPAL_CONNECTION_ERROR: "ارتباط با زرین‌پال برقرار نشد.",
      ZARINPAL_HTTP_ERROR: "زرین‌پال درخواست آزمایشی را نپذیرفت.",
      ZARINPAL_NOT_CONFIGURED: "Merchant ID زرین‌پال تنظیم نشده است.",
      ZARINPAL_REQUEST_REJECTED:
        "اطلاعات درگاه توسط زرین‌پال تأیید نشد.",
    };
    const message =
      error instanceof PaymentProviderError
        ? providerMessages[error.code] ?? "آزمایش اتصال به زرین‌پال ناموفق بود."
        : "آزمایش اتصال به زرین‌پال ناموفق بود.";
    return attachErrorResponseSource(NextResponse.json(
      { success: false, message },
      { status: 400 },
    ), error);
  }
}

export const POST = withApiErrorHandling(handlePost, { module: "payment" });
