import { NextResponse } from "next/server";

import {
  attachErrorResponseSource,
  withApiErrorHandling,
} from "@/lib/errors";
import { PaymentProviderError } from "@/lib/payments/provider";
import { customerPaymentErrorMessage } from "@/lib/payments/customer-messages";
import {
  cancelPaymentByAuthority,
  paymentResultUrl,
  verifyAndFinalizePayment,
} from "@/lib/payments/service";
import { prisma } from "@/lib/prisma";

function normalizeAuthority(value: string | null) {
  const authority = value?.trim() ?? "";
  return authority.length >= 10 && authority.length <= 100
    ? authority
    : null;
}

async function handleGet(request: Request) {
  const url = new URL(request.url);
  const authority = normalizeAuthority(
    url.searchParams.get("Authority") ?? url.searchParams.get("authority"),
  );
  const status = (
    url.searchParams.get("Status") ??
    url.searchParams.get("status") ??
    ""
  ).toUpperCase();

  if (!authority) {
    return NextResponse.json(
      { success: false, message: "لینک بازگشت از درگاه کامل نیست. وضعیت پرداخت را از پیگیری سفارش یا صورتحساب بررسی کنید." },
      { status: 400 },
    );
  }

  const payment = await prisma.payment.findUnique({
    where: {
      provider_providerPaymentId: {
        provider: "ZARINPAL",
        providerPaymentId: authority,
      },
    },
    select: { id: true },
  });

  if (!payment) {
    return NextResponse.json(
      { success: false, message: customerPaymentErrorMessage("PAYMENT_NOT_FOUND") },
      { status: 404 },
    );
  }

  if (status !== "OK") {
    await cancelPaymentByAuthority(authority);
    return NextResponse.redirect(paymentResultUrl(payment.id));
  }

  try {
    let result;
    try {
      result = await verifyAndFinalizePayment(authority);
    } catch (error) {
      const retryable =
        error instanceof PaymentProviderError &&
        ["ZARINPAL_CONNECTION_ERROR", "ZARINPAL_HTTP_ERROR"].includes(
          error.code,
        );
      if (!retryable) throw error;
      result = await verifyAndFinalizePayment(authority);
    }
    return NextResponse.redirect(paymentResultUrl(result.paymentId));
  } catch (error) {
    console.error("[payment-webhook]", error);
    if (
      error instanceof PaymentProviderError &&
      error.code === "PAYMENT_NOT_FOUND"
    ) {
      return attachErrorResponseSource(NextResponse.json(
        { success: false, message: customerPaymentErrorMessage(error.code) },
        { status: 404 },
      ), error);
    }
    return attachErrorResponseSource(
      NextResponse.redirect(paymentResultUrl(payment.id)),
      error,
    );
  }
}

export const GET = withApiErrorHandling(handleGet, { module: "payment" });
export const POST = GET;
