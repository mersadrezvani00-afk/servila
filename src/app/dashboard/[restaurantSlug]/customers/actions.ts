"use server";

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner, requireAdminCrossTenantAccess } from "@/lib/tenant";
import { customerLoyaltySettings } from "@/lib/customer-account-options";
import { customerProfileSchema } from "@/lib/customer-profile-options";
import { updateOwnerCustomerProfile } from "@/lib/customer-profiles";
import { unexpectedActionError, type ActionResult } from "@/lib/action-result";
import { getSMSGlobalState } from "@/lib/sms/global-state";
import { sendSMS } from "@/lib/sms/sms-router";
import { assertCustomerSmsQuota, customerError } from "@/lib/customer-auth";
import { AppError } from "@/lib/errors";
import { reportAppError } from "@/lib/errors";

async function owner(form: FormData) {
  const slug = z.string().min(1).max(80).parse(form.get("restaurantSlug"));
  const access = await requireRestaurantOwner(slug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("Manage restaurant customers", access.restaurant.id);
  return access;
}

export async function saveCustomerProfile(form: FormData): Promise<ActionResult> {
  const access = await owner(form);
  const parsed = customerProfileSchema.safeParse({ ...Object.fromEntries(form.entries()), isActive: form.get("isActive") === "on" });
  if (!parsed.success) return { success: false, message: parsed.error.issues[0]?.message || "اطلاعات مشتری را بررسی کنید." };
  try {
    const updated = await updateOwnerCustomerProfile({ restaurantId: access.restaurant.id, actorUserId: access.user.id, profile: parsed.data });
    if (!updated) return { success: false, message: "مشتری پیدا نشد." };
    // Both reports are no-store; ActionForm refreshes after the action resolves.
    // Replacing its active server tree here can strand the form in pending state.
    return { success: true, message: "اطلاعات مشتری ذخیره شد." };
  } catch (error) { return unexpectedActionError("customer-profile", error); }
}

export async function createCustomerCoupon(form: FormData): Promise<ActionResult> {
  const access = await owner(form);
  const parsed = z.object({ code: z.string().trim().min(2).max(40).regex(/^[a-zA-Z0-9_-]+$/), title: z.string().trim().min(1).max(100), kind: z.enum(["FIXED", "PERCENT"]), value: z.coerce.number().int().min(1).max(1_000_000_000), minSpend: z.coerce.number().int().min(0).max(1_000_000_000), maxDiscount: z.coerce.number().int().min(0).max(1_000_000_000), expires: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) return { success: false, message: "اطلاعات تخفیف معتبر نیست." };
  const input = parsed.data;
  const expiresAt = new Date(`${input.expires}T23:59:59+03:30`);
  if (!Number.isFinite(expiresAt.valueOf()) || expiresAt <= new Date() || (input.kind === "PERCENT" && (input.value > 100 || !input.maxDiscount))) return { success: false, message: "تاریخ آینده و برای تخفیف درصدی، درصد تا ۱۰۰ و سقف تخفیف مشخص کنید." };
  try {
    const restaurant = await prisma.restaurant.findUniqueOrThrow({ where: { id: access.restaurant.id }, select: { currency: true } });
    await prisma.customerCoupon.create({ data: { restaurantId: access.restaurant.id, code: input.code.toUpperCase(), title: input.title, kind: input.kind, value: input.value, minSpendInCents: input.minSpend, maxDiscountInCents: input.maxDiscount || null, currency: restaurant.currency, expiresAt } });
    revalidatePath(`/dashboard/${access.restaurant.slug}/customers`);
    return { success: true, message: "کد تخفیف ایجاد شد. هر مشتری یک بار می‌تواند آن را دریافت کند." };
  } catch { return { success: false, message: "ایجاد کد انجام نشد؛ کد تکراری نباشد." }; }
}

export async function toggleCustomerCoupon(form: FormData): Promise<ActionResult> {
  const access = await owner(form);
  const id = z.string().cuid().safeParse(form.get("id"));
  if (!id.success) return { success: false, message: "کد معتبر نیست." };
  await prisma.customerCoupon.updateMany({ where: { id: id.data, restaurantId: access.restaurant.id }, data: { isActive: form.get("enabled") === "true" } });
  revalidatePath(`/dashboard/${access.restaurant.slug}/customers`);
  return { success: true, message: "وضعیت تخفیف تغییر کرد." };
}

export async function sendCustomerClubMessage(form: FormData): Promise<ActionResult> {
  const access = await owner(form);
  const parsed = z.object({ id: z.string().cuid(), message: z.string().trim().min(1).max(160) }).safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) return { success: false, message: "متن پیام معتبر نیست." };
  const [restaurant, customer, sms] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({ where: { id: access.restaurant.id }, select: { loyaltySettings: true, currency: true, smsSetting: { select: { adminDisabled: true } } } }),
    prisma.customerAccount.findFirst({ where: { id: parsed.data.id, restaurantId: access.restaurant.id, isActive: true, marketingConsent: true }, select: { id: true, phone: true } }),
    getSMSGlobalState(access.restaurant.id),
  ]);
  const settings = customerLoyaltySettings(restaurant.loyaltySettings, restaurant.currency);
  if (!customer) return { success: false, message: "مشتری رضایت دریافت پیام تبلیغاتی نداده یا حساب فعال نیست." };
  if (!sms.fullyEnabled || restaurant.smsSetting?.adminDisabled || !settings.messageTemplateId) return { success: false, message: "پیامک یا پترن پیشنهاد باشگاه تنظیم نشده است." };
  const traceId = randomUUID();
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`otp-restaurant:${access.restaurant.id}`}))::text`;
      const now = new Date();
      const since = new Date(now.valueOf() - 86_400_000);
      const [sent, reserved, campaign] = await Promise.all([
        tx.smsDeliveryLog.findFirst({ where: { restaurantId: access.restaurant.id, eventType: "LOYALTY_MESSAGE", entityId: customer.id, status: "SENT", createdAt: { gte: since } }, select: { id: true } }),
        tx.auditLog.findFirst({ where: { restaurantId: access.restaurant.id, entityId: customer.id, action: "customer.club_message_queued", createdAt: { gte: since } }, select: { id: true } }),
        tx.customerCampaignDelivery.findFirst({ where: { restaurantId: access.restaurant.id, customerId: customer.id, status: { in: ["PENDING", "SENDING", "SENT", "UNKNOWN"] }, createdAt: { gte: since } }, select: { id: true } }),
      ]);
      if (sent || reserved || campaign) throw customerError("برای این مشتری در ۲۴ ساعت گذشته درخواست پیام باشگاه ثبت شده است.");
      await assertCustomerSmsQuota(tx, access.restaurant.id, now);
      await tx.auditLog.create({ data: { restaurantId: access.restaurant.id, actorUserId: access.user.id, entityId: customer.id, entityType: "CustomerAccount", action: "customer.club_message_queued", metadata: { traceId } } });
    });
  } catch (error) { return error instanceof AppError ? { success: false, message: error.message } : unexpectedActionError("customer-message", error); }
  after(async () => {
    try {
      // Recheck consent after scheduling; an opt-out always takes precedence.
      const recipient = await prisma.customerAccount.findFirst({ where: { id: customer.id, restaurantId: access.restaurant.id, marketingConsent: true, isActive: true } });
      if (!recipient) return;
      const [currentSms, currentConfig] = await Promise.all([getSMSGlobalState(access.restaurant.id), prisma.restaurantSmsSetting.findUnique({ where: { restaurantId: access.restaurant.id }, select: { adminDisabled: true } })]);
      if (!currentSms.fullyEnabled || currentConfig?.adminDisabled) return;
      const result = await sendSMS({ target: "customer", restaurantId: access.restaurant.id }, { to: customer.phone, templateId: settings.messageTemplateId, params: [parsed.data.message] });
      await prisma.smsDeliveryLog.create({ data: { restaurantId: access.restaurant.id, entityId: customer.id, eventType: "LOYALTY_MESSAGE", targetType: "CUSTOMER", platformProvider: false, phoneNumber: customer.phone, templateId: settings.messageTemplateId, traceId, providerMessageId: result.messageId, status: "SENT" } });
    } catch {
      reportAppError(customerError("ارسال پیام باشگاه انجام نشد.", 503, "CUS_503"), { traceId, context: { restaurantId: access.restaurant.id }, module: "auth" });
      await prisma.smsDeliveryLog.create({ data: { restaurantId: access.restaurant.id, entityId: customer.id, eventType: "LOYALTY_MESSAGE", targetType: "CUSTOMER", platformProvider: false, phoneNumber: customer.phone, templateId: settings.messageTemplateId, traceId, errorMessage: "LOYALTY_SMS_FAILED", status: "FAILED" } });
    }
  });
  return { success: true, message: "پیام برای ارسال ثبت شد؛ نتیجه در گزارش پیامک قابل مشاهده است." };
}
