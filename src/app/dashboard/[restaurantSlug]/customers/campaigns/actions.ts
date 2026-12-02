"use server";

import { after } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner, requireAdminCrossTenantAccess } from "@/lib/tenant";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { CAMPAIGN_KINDS, CAMPAIGN_EVENT_KEYS, customerCampaignSettings, customerCampaignSettingsSchema } from "@/lib/customer-campaign-options";
import { runCustomerCampaigns } from "@/lib/customer-campaigns";
import { getSMSGlobalState } from "@/lib/sms/global-state";
import { AppError } from "@/lib/errors";
import { unexpectedActionError, type ActionResult } from "@/lib/action-result";
import { campaignSettingsRecord, customerGroupOffersSchema, GROUP_OFFER_KEYS } from "@/lib/customer-group-offer-options";
import { saveCustomerGroupOffers } from "@/lib/customer-group-offers";

async function owner(form: FormData) {
  const slug = z.string().min(1).max(80).parse(form.get("restaurantSlug"));
  const access = await requireRestaurantOwner(slug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("Manage customer campaigns", access.restaurant.id);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
  return access;
}

export async function saveCustomerCampaigns(form: FormData): Promise<ActionResult> {
  try {
    const access = await owner(form);
    const previous = customerCampaignSettings((await prisma.customerCampaignSetting.findUnique({ where: { restaurantId: access.restaurant.id }, select: { settings: true } }))?.settings);
    // Old tabs without the new event fields must not silently erase their settings.
    const event = (key: typeof CAMPAIGN_EVENT_KEYS[keyof typeof CAMPAIGN_EVENT_KEYS]) => form.has(`${key}.message`) ? ({ enabled: form.get(`${key}.enabled`) === "on", templateId: form.get(`${key}.templateId`), message: form.get(`${key}.message`), couponId: form.get(`${key}.couponId`) }) : previous[key];
    const parsed = customerCampaignSettingsSchema.safeParse({ dormantDays: Number(form.get("dormantDays")), dailyLimit: Number(form.get("dailyLimit")), monthlyLimit: Number(form.get("monthlyLimit")), customerCooldownDays: Number(form.get("customerCooldownDays")), sendTime: form.get("sendTime"), birthdayLeadDays: Number(form.get("birthdayLeadDays")), rewardExpiryLeadDays: Number(form.get("rewardExpiryLeadDays") ?? previous.rewardExpiryLeadDays), ...Object.fromEntries(Object.values(CAMPAIGN_EVENT_KEYS).map((key) => [key, event(key)])) });
    if (!parsed.success) return { success: false, message: "مقادیر، پترن و متغیرهای پیام را بررسی کنید. ساعت مجاز ۰۹:۰۰ تا ۲۰:۵۹ است." };
    const enabled = form.get("enabled") === "on";
    const settings = parsed.data;
    const [restaurant, sms] = await Promise.all([
      prisma.restaurant.findUniqueOrThrow({ where: { id: access.restaurant.id }, select: { customerAccountEnabled: true, currency: true, smsSetting: { select: { adminDisabled: true } } } }),
      getSMSGlobalState(access.restaurant.id),
    ]);
    if (!sms.planEnabled) return { success: false, message: "این قابلیت در پلن فعلی شما فعال نیست." };
    if (enabled && (!restaurant.customerAccountEnabled || !sms.fullyEnabled || restaurant.smsSetting?.adminDisabled)) return { success: false, message: "ابتدا عضویت مشتری و حساب پیامک رستوران را فعال کنید و محدودیت مدیر را بررسی کنید." };
    if (enabled && !Object.values(CAMPAIGN_EVENT_KEYS).some((key) => settings[key].enabled)) return { success: false, message: "حداقل یک کمپین را فعال کنید." };
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`otp-restaurant:${access.restaurant.id}`}))::text`;
      for (const key of Object.values(CAMPAIGN_EVENT_KEYS)) {
        if (!settings[key].couponId) continue;
        const coupon = await tx.customerCoupon.findFirst({ where: { id: settings[key].couponId, restaurantId: access.restaurant.id, currency: restaurant.currency, isActive: true, expiresAt: { gt: new Date() } }, select: { id: true } });
        if (!coupon) throw new Error("INVALID_CAMPAIGN_COUPON");
      }
      // Read under the shared lock so a concurrent in-app offer edit cannot be
      // lost. SMS settings never control or erase the separate groupOffers key.
      const stored = await tx.customerCampaignSetting.findUnique({ where: { restaurantId: access.restaurant.id }, select: { settings: true } });
      const merged = { ...campaignSettingsRecord(stored?.settings), ...settings };
      await tx.customerCampaignSetting.upsert({ where: { restaurantId: access.restaurant.id }, create: { restaurantId: access.restaurant.id, enabled, settings: merged }, update: { enabled, settings: merged } });
      const disabledKinds = CAMPAIGN_KINDS.filter((kind) => !settings[CAMPAIGN_EVENT_KEYS[kind]].enabled);
      if (!enabled || disabledKinds.length) await tx.customerCampaignDelivery.updateMany({ where: { restaurantId: access.restaurant.id, status: "PENDING", ...(!enabled ? {} : { kind: { in: disabledKinds } }) }, data: { status: "SKIPPED", reasonCode: "DISABLED", finishedAt: new Date() } });
      await tx.auditLog.create({ data: { restaurantId: access.restaurant.id, actorUserId: access.user.id, action: "customer.campaign_settings_updated", entityType: "CustomerCampaignSetting", entityId: access.restaurant.id, metadata: { enabled, birthday: settings.birthday.enabled, reengagement: settings.reengagement.enabled, rewardReady: settings.rewardReady.enabled, rewardExpiring: settings.rewardExpiring.enabled, dailyLimit: settings.dailyLimit, monthlyLimit: settings.monthlyLimit } } });
    });
    // The report is no-store. ActionForm refreshes it after the action resolves;
    // do not replace the active form tree inside its pending submission.
    return { success: true, message: "تنظیمات کمپین ذخیره شد. ارسال خودکار نیازمند اجرای زمان‌بند روی هاست است." };
  } catch (error) {
    if (error instanceof AppError) return { success: false, message: error.message };
    if (error instanceof Error && error.message === "INVALID_CAMPAIGN_COUPON") return { success: false, message: "کد تخفیف انتخاب‌شده در این رستوران فعال و معتبر نیست." };
    return unexpectedActionError("customer-campaign-settings", error);
  }
}

export async function saveGroupOffers(form: FormData): Promise<ActionResult> {
  try {
    const access = await owner(form);
    const parsed = customerGroupOffersSchema.safeParse(Object.fromEntries(GROUP_OFFER_KEYS.map((key) => [key, {
      enabled: form.get(`${key}.enabled`) === "on", title: form.get(`${key}.title`),
      message: form.get(`${key}.message`), couponId: form.get(`${key}.couponId`),
    }])));
    if (!parsed.success) return { success: false, message: "عنوان و کد تخفیف پیشنهادهای فعال را کامل کنید؛ توضیح حداکثر ۲۴۰ نویسه است." };
    await saveCustomerGroupOffers({ restaurantId: access.restaurant.id, actorUserId: access.user.id, settings: parsed.data });
    return { success: true, message: "پیشنهادهای گروهی ذخیره شد؛ بدون ارسال پیامک در حساب مشتری واجد شرایط نمایش داده می‌شود." };
  } catch (error) { return error instanceof AppError ? { success: false, message: error.message } : unexpectedActionError("customer-group-offers", error); }
}

export async function runDueCustomerCampaigns(form: FormData): Promise<ActionResult> {
  try {
    const access = await owner(form);
    if (form.get("confirm") !== "on") return { success: false, message: "تأیید ارسال پیامک الزامی است." };
    const setting = await prisma.customerCampaignSetting.findUnique({ where: { restaurantId: access.restaurant.id }, select: { enabled: true } });
    if (!setting?.enabled) return { success: false, message: "ابتدا تنظیمات را ذخیره و کمپین را فعال کنید." };
    await prisma.auditLog.create({ data: { restaurantId: access.restaurant.id, actorUserId: access.user.id, action: "customer.campaign_run_requested", entityType: "CustomerCampaignSetting", entityId: access.restaurant.id } });
    after(async () => { await runCustomerCampaigns({ scope: { type: "restaurant", restaurantId: access.restaurant.id } }); });
    return { success: true, message: "بررسی برنامهٔ امروز ثبت شد؛ حداکثر ۵ پیام واجد شرایط ارسال می‌شود. برای دیدن نتیجه صفحه را تازه کنید." };
  } catch (error) { return error instanceof AppError ? { success: false, message: error.message } : unexpectedActionError("customer-campaign-run", error); }
}
