"use server";

import { z } from "zod";

import type { ActionResult } from "@/lib/action-result";
import { customerPaymentErrorMessage, customerPaymentMessages } from "@/lib/payments/customer-messages";
import { PaymentProviderError } from "@/lib/payments/provider";
import { verifyAndFinalizePayment } from "@/lib/payments/service";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { unverifiedOrderPaymentWhere } from "@/lib/restaurant-followup";
import { requireAdminCrossTenantAccess, requireRestaurantOwner } from "@/lib/tenant";

const verificationInput = z.object({
  paymentId: z.string().cuid(),
  restaurantSlug: z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i),
});

export async function verifyRestaurantOrderPayment(form: FormData): Promise<ActionResult> {
  const parsed = verificationInput.safeParse({ paymentId: form.get("paymentId"), restaurantSlug: form.get("restaurantSlug") });
  if (!parsed.success) return { success: false, message: "اطلاعات پرداخت معتبر نیست." };
  const access = await requireRestaurantOwner(parsed.data.restaurantSlug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("Verify restaurant order payment", access.restaurant.id);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "payments");

  const payment = await prisma.payment.findFirst({
    where: { ...unverifiedOrderPaymentWhere(access.restaurant.id), id: parsed.data.paymentId },
    select: { providerPaymentId: true },
  });
  if (!payment?.providerPaymentId) return { success: true, message: "این پرداخت دیگر در فهرست بررسی نیست. فهرست به‌روز شد." };

  try {
    const result = await verifyAndFinalizePayment(payment.providerPaymentId);
    return {
      success: true,
      message: result.success ? customerPaymentMessages.verified : "درگاه دریافت وجه را تأیید نکرد. وضعیت پرداخت به‌روز شد.",
    };
  } catch (error) {
    const code = error instanceof PaymentProviderError ? error.code : undefined;
    return { success: false, message: customerPaymentErrorMessage(code, "نتیجهٔ پرداخت دریافت نشد. چند لحظهٔ دیگر دوباره بررسی کنید.") };
  }
}
