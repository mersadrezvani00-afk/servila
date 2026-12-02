"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { loyaltySettingsSchema } from "@/lib/customer-account-options";
import { getSMSGlobalState } from "@/lib/sms/global-state";
import { requireRestaurantOwner, requireAdminCrossTenantAccess } from "@/lib/tenant";
import { unexpectedActionError, type ActionResult } from "@/lib/action-result";
import { AppError } from "@/lib/errors";
import { customerError } from "@/lib/customer-auth";

export async function saveCustomerAccountSettings(form: FormData): Promise<ActionResult> {
  const input = z.object({ slug: z.string().min(1).max(80), enabled: z.boolean(), template: z.string().trim().regex(/^\d*$/).max(30) }).safeParse({ slug: form.get("restaurantSlug"), enabled: form.get("customerAccountEnabled") === "on", template: form.get("customerLoginTemplateId") || "" });
  const settings = loyaltySettingsSchema.safeParse({
    enabled: form.get("loyaltyEnabled") === "on",
    accrualMode: form.get("accrualMode") || "SPEND",
    minVisitSpend: Number(form.get("minVisitSpend") || 0),
    rewardKind: form.get("rewardKind") || "FIXED",
    rewardMenuItemId: String(form.get("rewardMenuItemId") || "").trim(),
    rewardPercent: Number(form.get("rewardPercent") || 10),
    rewardMaxDiscount: Number(form.get("rewardMaxDiscount") || 0),
    ...Object.fromEntries(["pointsUnit", "rewardPoints", "rewardAmount", "minSpend", "rewardDays", "regularOrders", "loyalOrders", "vipOrders", "birthdayAmount"].map((key) => [key, Number(form.get(key))])),
    messageTemplateId: String(form.get("messageTemplateId") || "").trim(),
  });
  if (!input.success || !settings.success) return { success: false, message: "مقادیر تنظیمات را بررسی کنید." };
  if (!(settings.data.regularOrders < settings.data.loyalOrders && settings.data.loyalOrders < settings.data.vipOrders)) return { success: false, message: "حد سفارش سطح‌ها باید به ترتیب افزایشی باشد." };
  const access = await requireRestaurantOwner(input.data.slug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("Update customer account settings", access.restaurant.id);
  try {
    if (input.data.enabled) {
      const sms = await getSMSGlobalState(access.restaurant.id);
      const config = await prisma.restaurantSmsSetting.findUnique({ where: { restaurantId: access.restaurant.id }, select: { adminDisabled: true } });
      if (!sms.fullyEnabled || config?.adminDisabled) return { success: false, message: sms.reason || "پیامک رستوران در دسترس نیست." };
      if (!input.data.template) return { success: false, message: "شناسهٔ پترن کد ورود را وارد کنید." };
    }
    await prisma.$transaction(async (tx) => {
      if (settings.data.rewardKind === "FREE_ITEM" && !await tx.menuItem.findFirst({ where: { id: settings.data.rewardMenuItemId, restaurantId: access.restaurant.id, isAvailable: true, priceInCents: { gt: 0 }, category: { restaurantId: access.restaurant.id, isActive: true } }, select: { id: true } })) throw customerError("آیتم هدیه باید موجود و متعلق به منوی همین رستوران باشد.");
      await tx.restaurant.update({ where: { id: access.restaurant.id }, data: { customerAccountEnabled: input.data.enabled, customerLoginTemplateId: input.data.template || null, loyaltySettings: settings.data } });
      await tx.auditLog.create({ data: { action: "restaurant.customer_settings_updated", entityType: "Restaurant", entityId: access.restaurant.id, restaurantId: access.restaurant.id, actorUserId: access.user.id, metadata: { enabled: input.data.enabled } } });
    });
    revalidatePath(`/dashboard/${input.data.slug}/settings`);
    revalidatePath(`/dashboard/${input.data.slug}/customers`);
    revalidatePath(`/m/${input.data.slug}`, "layout");
    return { success: true, message: "تنظیمات حساب مشتری و باشگاه ذخیره شد." };
  } catch (error) {
    if (error instanceof AppError && error.code.startsWith("CUS_")) return { success: false, message: error.message, errorCode: error.code };
    return unexpectedActionError("customer-account-settings", error);
  }
}
