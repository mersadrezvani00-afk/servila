import { planEntitlementWhere } from "@/lib/subscriptions";
import "server-only";

import { unstable_noStore as noStore } from "next/cache";

import { prisma } from "@/lib/prisma";
import { getRestaurantSmsRuntimeConfig } from "@/lib/sms/restaurant-config";

export type SmsGlobalStateReason =
  | "این قابلیت در پلن شما فعال نیست"
  | "اطلاعات حساب پیامک رستوران کامل نیست"
  | "پیامک در تنظیمات رستوران فعال نشده است";

export type SmsGlobalState = {
  fullyEnabled: boolean;
  planEnabled: boolean;
  providerConfigured: boolean;
  /** @deprecated Use providerConfigured. Kept for API compatibility. */
  platformEnabled: boolean;
  reason?: SmsGlobalStateReason;
  restaurantEnabled: boolean;
};

export async function getSMSGlobalState(
  restaurantId: string,
): Promise<SmsGlobalState> {
  noStore();
  const now = new Date();
  const [runtime, restaurant] = await Promise.all([
    getRestaurantSmsRuntimeConfig(restaurantId),
    prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        smsSetting: {
          select: { enabled: true },
        },
        subscriptions: {
          where: {
            ...planEntitlementWhere(now),
          },
          orderBy: { currentPeriodEnd: "desc" },
          take: 1,
          select: {
            plan: {
              select: { smsEnabled: true },
            },
          },
        },
      },
    }),
  ]);

  const providerConfigured = runtime.configured;
  const planEnabled =
    restaurant?.subscriptions[0]?.plan.smsEnabled === true;
  const restaurantEnabled = restaurant?.smsSetting?.enabled === true;
  const fullyEnabled =
    providerConfigured && planEnabled && restaurantEnabled;

  let reason: SmsGlobalStateReason | undefined;
  if (!planEnabled) {
    reason = "این قابلیت در پلن شما فعال نیست";
  } else if (!providerConfigured) {
    reason = "اطلاعات حساب پیامک رستوران کامل نیست";
  } else if (!restaurantEnabled) {
    reason = "پیامک در تنظیمات رستوران فعال نشده است";
  }

  return {
    fullyEnabled,
    planEnabled,
    providerConfigured,
    platformEnabled: providerConfigured,
    ...(reason ? { reason } : {}),
    restaurantEnabled,
  };
}
