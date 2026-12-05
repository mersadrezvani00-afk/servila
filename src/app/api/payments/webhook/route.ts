import { NextResponse } from "next/server";

import {
  attachErrorResponseSource,
  withApiErrorHandling,
} from "@/lib/errors";
import { PaymentProviderError } from "@/lib/payments/provider";
import { customerPaymentErrorMessage } from "@/lib/payments/customer-messages";
import { verifyPaymentReturn } from "@/lib/payments/payment-links";
import { claimSecurityAttempt } from "@/lib/auth/security-throttle";
import {
  paymentResultUrl,
  verifyAndFinalizePayment,
} from "@/lib/payments/service";
import { prisma } from "@/lib/prisma";

function normalizeAuthority(value: string | null) {
  const authority = value?.trim() ?? "";
  return authority.length >= 10 && authority.length <= 100 && !authority.startsWith("init:")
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
    select: { id: true, gatewayReturnProofRequired: true },
  });

  if (!payment) {
    return NextResponse.json(
      { success: false, message: customerPaymentErrorMessage("PAYMENT_NOT_FOUND") },
      { status: 404 },
    );
  }

  const returnExpiry = verifyPaymentReturn(payment.id, url.searchParams.get("returnProof"));
  const outcome = () => returnExpiry
    ? NextResponse.redirect(paymentResultUrl(payment.id, returnExpiry))
    : NextResponse.json({ message: "نتیجهٔ پرداخت را از پیگیری سفارش یا صورتحساب بررسی کنید." });
  if (status !== "OK") return outcome();
  if (!returnExpiry && payment.gatewayReturnProofRequired) return outcome();

  const scope = returnExpiry ? "payment-return" : "payment-return-legacy";
  if (!await claimSecurityAttempt({ scope, identifier: payment.id, limit: 5, windowMs: 300_000 })) return outcome();

  try {
    try {
      await verifyAndFinalizePayment(authority, { confirmedOnly: true });
    } catch (error) {
      const retryable =
        error instanceof PaymentProviderError &&
        ["ZARINPAL_CONNECTION_ERROR", "ZARINPAL_HTTP_ERROR"].includes(
          error.code,
        );
      if (!retryable) throw error;
      await verifyAndFinalizePayment(authority, { confirmedOnly: true });
    }
    return outcome();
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
      outcome(),
      error,
    );
  }
}

export const GET = withApiErrorHandling(handleGet, { module: "payment" });
export const POST = GET;
