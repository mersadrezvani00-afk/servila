"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  actionError,
  actionSuccess,
  unexpectedActionError,
} from "@/lib/action-result";
import { AdminSmsService } from "@/lib/sms/notification-service";
import { requireSuperAdmin } from "@/lib/tenant";

const adminSendSchema = z.object({
  eventType: z.enum(["ADMIN_MESSAGE", "BILLING_ALERT"]),
  params: z.string().trim().max(1000),
  restaurantId: z.string().cuid(),
  templateId: z.string().trim().regex(/^\d+$/),
});

export async function sendAdminSmsToRestaurant(formData: FormData) {
  try {
    await requireSuperAdmin();
    const parsed = adminSendSchema.safeParse({
      eventType: formData.get("eventType")?.toString(),
      params: formData.get("params")?.toString(),
      restaurantId: formData.get("restaurantId")?.toString(),
      templateId: formData.get("templateId")?.toString(),
    });
    if (!parsed.success) {
      return actionError(
        "گیرنده، شناسه الگو و پارامترها را بررسی کنید.",
        "SMS_SEND_INVALID",
      );
    }
    const result = await new AdminSmsService().sendToRestaurantOwner({
      eventType: parsed.data.eventType,
      params: parsed.data.params
        .split(/\r?\n|;/)
        .map((value) => value.trim())
        .filter(Boolean),
      restaurantId: parsed.data.restaurantId,
      templateId: parsed.data.templateId,
    });
    revalidatePath("/admin/sms");
    return result.success
      ? actionSuccess(`پیامک ارسال شد. Trace ID: ${result.traceId}`)
      : actionError(
          result.errorCode === "SMS_RESTAURANT_PHONE_MISSING"
            ? "شماره تماس برای این رستوران ثبت نشده است."
            : "ارسال پیامک انجام نشد.",
          result.errorCode,
        );
  } catch (error) {
    return unexpectedActionError("send-admin-sms-to-restaurant", error);
  }
}
