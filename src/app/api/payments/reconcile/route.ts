import { NextResponse } from "next/server";
import { z } from "zod";

import {
  attachErrorResponseSource,
  withApiErrorHandling,
} from "@/lib/errors";
import { PaymentProviderError } from "@/lib/payments/provider";
import { customerPaymentErrorMessage, customerPaymentMessages, customerPaymentStatusMessage } from "@/lib/payments/customer-messages";
import { reconcilePaymentById } from "@/lib/payments/service";

const inputSchema = z.object({
  accessToken: z.string().min(20).max(200),
  paymentId: z.string().cuid(),
});

async function handlePost(request: Request) {
  try {
    const parsed = inputSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "اطلاعات پرداخت معتبر نیست. نتیجهٔ پرداخت را دوباره باز کنید." },
        { status: 400 },
      );
    }

    const result = await reconcilePaymentById(
      parsed.data.paymentId,
      parsed.data.accessToken,
    );
    const success = result.status === "SUCCEEDED";
    return NextResponse.json({
      success,
      message: customerPaymentStatusMessage(result.status),
      data: result,
    });
  } catch (error) {
    const pending =
      error instanceof PaymentProviderError &&
      ["ZARINPAL_CONNECTION_ERROR", "ZARINPAL_HTTP_ERROR"].includes(
        error.code,
      );
    return attachErrorResponseSource(NextResponse.json(
      {
        success: false,
        message: pending ? customerPaymentMessages.pending : customerPaymentErrorMessage(error instanceof PaymentProviderError ? error.code : undefined, customerPaymentMessages.verifyFailed),
      },
      { status: pending ? 202 : 400 },
    ), error);
  }
}

export const POST = withApiErrorHandling(handlePost, { module: "payment" });
