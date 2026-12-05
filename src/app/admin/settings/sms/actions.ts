"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  actionError,
  actionSuccess,
  unexpectedActionError,
} from "@/lib/action-result";
import { prisma } from "@/lib/prisma";
import { encryptSmsSetting } from "@/lib/sms/settings-crypto";
import { requireRecentAdminVerification } from "@/lib/tenant";

const smsProviderSettingsSchema = z
  .object({
    baseNumber: z.string().trim().max(50).optional(),
    enabled: z.boolean(),
    isSandbox: z.boolean(),
    password: z.string().trim().max(250).optional(),
    username: z.string().trim().max(250).optional(),
    restaurantCreatedEnabled: z.boolean(),
    restaurantCreatedPatternId: z.string().trim().max(30).optional(),
    subscriptionPurchasedEnabled: z.boolean(),
    subscriptionPurchasedPatternId: z.string().trim().max(30).optional(),
    subscriptionRenewedEnabled: z.boolean(),
    subscriptionRenewedPatternId: z.string().trim().max(30).optional(),
    newsEnabled: z.boolean(),
    newsPatternId: z.string().trim().max(30).optional(),
  })
  .superRefine((value, context) => {
    const events = [
      ["restaurantCreatedEnabled", "restaurantCreatedPatternId"],
      ["subscriptionPurchasedEnabled", "subscriptionPurchasedPatternId"],
      ["subscriptionRenewedEnabled", "subscriptionRenewedPatternId"],
      ["newsEnabled", "newsPatternId"],
    ] as const;
    for (const [enabled, patternId] of events) {
      if (value[enabled] && !/^\d+$/.test(value[patternId] ?? "")) {
        context.addIssue({
          code: "custom",
          message: "Pattern ID is required for enabled platform SMS events.",
          path: [patternId],
        });
      }
    }
  });

function checked(value: FormDataEntryValue | null) {
  return value === "on" || value === "true" || value === "1";
}

export async function savePlatformSmsSettings(formData: FormData) {
  await requireRecentAdminVerification("/admin/settings/sms");
  try {
    const parsed = smsProviderSettingsSchema.safeParse({
      baseNumber: formData.get("baseNumber")?.toString(),
      enabled: checked(formData.get("enabled")),
      isSandbox: checked(formData.get("isSandbox")),
      password: formData.get("password")?.toString(),
      username: formData.get("username")?.toString(),
      restaurantCreatedEnabled: checked(
        formData.get("restaurantCreatedEnabled"),
      ),
      restaurantCreatedPatternId: formData
        .get("restaurantCreatedPatternId")
        ?.toString(),
      subscriptionPurchasedEnabled: checked(
        formData.get("subscriptionPurchasedEnabled"),
      ),
      subscriptionPurchasedPatternId: formData
        .get("subscriptionPurchasedPatternId")
        ?.toString(),
      subscriptionRenewedEnabled: checked(
        formData.get("subscriptionRenewedEnabled"),
      ),
      subscriptionRenewedPatternId: formData
        .get("subscriptionRenewedPatternId")
        ?.toString(),
      newsEnabled: checked(formData.get("newsEnabled")),
      newsPatternId: formData.get("newsPatternId")?.toString(),
    });
    if (!parsed.success) {
      return actionError("اطلاعات تنظیمات پیامک معتبر نیست.", "SMS_CONFIG_INVALID");
    }

    const current = await prisma.platformSmsConfig.findUnique({
      where: { key: "platform" },
    });
    const username = parsed.data.username
      ? encryptSmsSetting(parsed.data.username)
      : current?.username ?? null;
    const password = parsed.data.password
      ? encryptSmsSetting(parsed.data.password)
      : current?.password ?? null;

    if (
      parsed.data.enabled &&
      (!username || !password || !parsed.data.baseNumber)
    ) {
      return actionError(
        "برای فعال‌سازی سرویس، نام کاربری، رمز عبور و شماره ارسال‌کننده الزامی است.",
        "SMS_CREDENTIALS_REQUIRED",
      );
    }

    await prisma.platformSmsConfig.upsert({
      where: { key: "platform" },
      create: {
        baseNumber: parsed.data.baseNumber || null,
        enabled: parsed.data.enabled,
        isSandbox: parsed.data.isSandbox,
        password,
        provider: "MELLIPAYAMAK",
        restaurantCreatedEnabled: parsed.data.restaurantCreatedEnabled,
        restaurantCreatedPatternId:
          parsed.data.restaurantCreatedPatternId || null,
        subscriptionPurchasedEnabled:
          parsed.data.subscriptionPurchasedEnabled,
        subscriptionPurchasedPatternId:
          parsed.data.subscriptionPurchasedPatternId || null,
        subscriptionRenewedEnabled:
          parsed.data.subscriptionRenewedEnabled,
        subscriptionRenewedPatternId:
          parsed.data.subscriptionRenewedPatternId || null,
        newsEnabled: parsed.data.newsEnabled,
        newsPatternId: parsed.data.newsPatternId || null,
        username,
      },
      update: {
        baseNumber: parsed.data.baseNumber || null,
        enabled: parsed.data.enabled,
        isSandbox: parsed.data.isSandbox,
        password,
        provider: "MELLIPAYAMAK",
        restaurantCreatedEnabled: parsed.data.restaurantCreatedEnabled,
        restaurantCreatedPatternId:
          parsed.data.restaurantCreatedPatternId || null,
        subscriptionPurchasedEnabled:
          parsed.data.subscriptionPurchasedEnabled,
        subscriptionPurchasedPatternId:
          parsed.data.subscriptionPurchasedPatternId || null,
        subscriptionRenewedEnabled:
          parsed.data.subscriptionRenewedEnabled,
        subscriptionRenewedPatternId:
          parsed.data.subscriptionRenewedPatternId || null,
        newsEnabled: parsed.data.newsEnabled,
        newsPatternId: parsed.data.newsPatternId || null,
        username,
      },
    });
    revalidatePath("/admin/settings");
    revalidatePath("/admin/settings/sms");
    revalidatePath("/admin/sms");
    revalidatePath("/dashboard", "layout");
    revalidatePath("/m", "layout");
    return actionSuccess("تنظیمات مرکزی پیامک ذخیره شد.");
  } catch (error) {
    return unexpectedActionError("save-platform-sms-settings", error);
  }
}
