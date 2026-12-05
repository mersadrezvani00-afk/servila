"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  actionError,
  actionSuccess,
  unexpectedActionError,
  type ActionResult,
} from "@/lib/action-result";
import { prisma } from "@/lib/prisma";
import {
  decryptPaymentSetting,
  encryptPaymentSetting,
} from "@/lib/payments/settings-crypto";
import { resolveZarinpalMode } from "@/lib/payments/provider-registry";
import { requireRecentAdminVerification } from "@/lib/tenant";

const platformSettingsSchema = z.object({
  callbackUrl: z
    .string()
    .trim()
    .url("آدرس بازگشت معتبر نیست.")
    .refine(
      (value) => value.startsWith("https://") || value.startsWith("http://"),
      "آدرس بازگشت باید با http یا https شروع شود.",
    ),
  enabled: z.boolean(),
  merchantId: z.string().trim().max(200).optional(),
  mode: z.enum(["sandbox", "production"]),
});

const restaurantSettingsSchema = z.object({
  apiKey: z.string().trim().max(500).optional(),
  customGatewayEnabled: z.boolean(),
  merchantId: z.string().trim().max(200).optional(),
  restaurantId: z.string().cuid(),
});

async function hasPendingPayments(restaurantId?: string) {
  return (
    (await prisma.payment.count({
      where: {
        ...(restaurantId ? { restaurantId } : {}),
        provider: "ZARINPAL",
        status: "PENDING",
      },
    })) > 0
  );
}

export async function savePlatformPaymentSettings(
  input: z.input<typeof platformSettingsSchema>,
): Promise<ActionResult> {
  const actor = await requireRecentAdminVerification("/admin/settings/payment");
  try {
    const parsed = platformSettingsSchema.safeParse(input);
    if (!parsed.success) {
      return actionError(
        parsed.error.issues[0]?.message ?? "اطلاعات درگاه معتبر نیست.",
        "INVALID_PAYMENT_SETTINGS",
      );
    }

    const current = await prisma.platformSetting.findUnique({
      where: { key: "platform" },
      select: { paymentMerchantId: true, zarinpalMode: true },
    });
    const currentMerchantId = decryptPaymentSetting(
      current?.paymentMerchantId,
    );
    const nextMerchantId = parsed.data.merchantId || currentMerchantId;
    const currentMode = resolveZarinpalMode(current?.zarinpalMode);

    if (
      parsed.data.mode !== currentMode &&
      (await hasPendingPayments())
    ) {
      return actionError(
        "تا زمان تعیین تکلیف پرداخت‌های در انتظار، حالت درگاه قابل تغییر نیست.",
        "PENDING_PAYMENTS_EXIST",
      );
    }

    if (
      parsed.data.merchantId &&
      parsed.data.merchantId !== currentMerchantId &&
      (await hasPendingPayments())
    ) {
      return actionError(
        "تا زمان تعیین تکلیف پرداخت‌های در انتظار، Merchant ID قابل تغییر نیست.",
        "PENDING_PAYMENTS_EXIST",
      );
    }

    await prisma.$transaction([
      prisma.platformSetting.upsert({
        where: { key: "platform" },
        create: {
          enablePayments: parsed.data.enabled,
          key: "platform",
          paymentCallbackUrl: parsed.data.callbackUrl,
          paymentMerchantId: encryptPaymentSetting(nextMerchantId ?? ""),
          zarinpalMode:
            parsed.data.mode === "sandbox" ? "SANDBOX" : "PRODUCTION",
        },
        update: {
          enablePayments: parsed.data.enabled,
          paymentCallbackUrl: parsed.data.callbackUrl,
          zarinpalMode:
            parsed.data.mode === "sandbox" ? "SANDBOX" : "PRODUCTION",
          ...(parsed.data.merchantId
            ? {
                paymentMerchantId: encryptPaymentSetting(
                  parsed.data.merchantId,
                ),
              }
            : {}),
        },
      }),
      prisma.auditLog.create({
        data: {
          action: "settings.payment_platform_updated",
          actorUserId: actor.id,
          entityId: "platform",
          entityType: "PlatformSetting",
          metadata: {
            callbackUrl: parsed.data.callbackUrl,
            enabled: parsed.data.enabled,
            merchantIdChanged: Boolean(parsed.data.merchantId),
            mode: parsed.data.mode,
          },
        },
      }),
    ]);

    revalidatePath("/admin/settings");
    revalidatePath("/admin/settings/payment");
    revalidatePath("/dashboard");
    return actionSuccess("تنظیمات درگاه پلتفرم ذخیره شد.");
  } catch (error) {
    return unexpectedActionError("save-platform-payment-settings", error);
  }
}

export async function saveRestaurantPaymentSettings(
  input: z.input<typeof restaurantSettingsSchema>,
): Promise<ActionResult> {
  const actor = await requireRecentAdminVerification("/admin/settings/payment");
  try {
    const parsed = restaurantSettingsSchema.safeParse(input);
    if (!parsed.success) {
      return actionError(
        parsed.error.issues[0]?.message ?? "تنظیمات رستوران معتبر نیست.",
        "INVALID_RESTAURANT_PAYMENT_SETTINGS",
      );
    }

    const [restaurant, current] = await Promise.all([
      prisma.restaurant.findUnique({
        where: { id: parsed.data.restaurantId },
        select: { id: true, name: true, slug: true },
      }),
      prisma.restaurantPaymentSetting.findUnique({
        where: { restaurantId: parsed.data.restaurantId },
        select: { customApiKey: true, customMerchantId: true },
      }),
    ]);
    if (!restaurant) {
      return actionError("رستوران پیدا نشد.", "RESTAURANT_NOT_FOUND");
    }

    const currentMerchantId = decryptPaymentSetting(
      current?.customMerchantId,
    );
    const currentApiKey = decryptPaymentSetting(current?.customApiKey);
    if (
      parsed.data.merchantId &&
      parsed.data.merchantId !== currentMerchantId &&
      (await hasPendingPayments(restaurant.id))
    ) {
      return actionError(
        "این رستوران پرداخت در انتظار دارد؛ Merchant ID فعلاً قابل تغییر نیست.",
        "PENDING_PAYMENTS_EXIST",
      );
    }

    const effectiveMerchantId =
      parsed.data.merchantId || currentMerchantId || "";
    const effectiveApiKey = parsed.data.apiKey || currentApiKey || "";
    await prisma.$transaction([
      prisma.restaurantPaymentSetting.upsert({
        where: { restaurantId: restaurant.id },
        create: {
          customApiKey: encryptPaymentSetting(effectiveApiKey),
          customGatewayEnabled: parsed.data.customGatewayEnabled,
          customMerchantId: encryptPaymentSetting(effectiveMerchantId),
          restaurantId: restaurant.id,
        },
        update: {
          customGatewayEnabled: parsed.data.customGatewayEnabled,
          ...(parsed.data.merchantId
            ? {
                customMerchantId: encryptPaymentSetting(
                  parsed.data.merchantId,
                ),
              }
            : {}),
          ...(parsed.data.apiKey
            ? { customApiKey: encryptPaymentSetting(parsed.data.apiKey) }
            : {}),
        },
      }),
      prisma.auditLog.create({
        data: {
          action: "settings.payment_restaurant_updated",
          actorUserId: actor.id,
          entityId: restaurant.id,
          entityType: "RestaurantPaymentSetting",
          metadata: {
            apiKeyChanged: Boolean(parsed.data.apiKey),
            customGatewayEnabled: parsed.data.customGatewayEnabled,
            merchantIdChanged: Boolean(parsed.data.merchantId),
          },
          restaurantId: restaurant.id,
        },
      }),
    ]);

    revalidatePath("/admin/settings/payment");
    revalidatePath(`/dashboard/${restaurant.slug}/settings`);
    return actionSuccess(
      parsed.data.customGatewayEnabled && !effectiveMerchantId
        ? "تنظیمات ذخیره شد؛ تا ثبت Merchant ID از درگاه پلتفرم استفاده می‌شود."
        : "تنظیمات درگاه اختصاصی رستوران ذخیره شد.",
    );
  } catch (error) {
    return unexpectedActionError("save-restaurant-payment-settings", error);
  }
}
