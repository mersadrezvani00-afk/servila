import { planEntitlementWhere } from "@/lib/subscriptions";
import "server-only";

import { prisma } from "@/lib/prisma";
import { getSMSGlobalState } from "@/lib/sms/global-state";

function monthStart(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export type RestaurantSmsAccess = {
  allowedByPlan: boolean;
  effectiveEnabled: boolean;
  monthlyLimit: number | null;
  monthlyUsage: number;
  providerConfigured: boolean;
  /** @deprecated Use providerConfigured. */
  platformEnabled: boolean;
  reason:
    | "MONTHLY_LIMIT_REACHED"
    | "PLAN_DISABLED"
    | "PLATFORM_DISABLED"
    | "RESTAURANT_DISABLED"
    | null;
  restaurantEnabled: boolean;
};

export async function resolveRestaurantSmsAccess(
  restaurantId: string,
): Promise<RestaurantSmsAccess> {
  const now = new Date();
  const [globalState, restaurant] = await Promise.all([
    getSMSGlobalState(restaurantId),
    prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        subscriptions: {
          where: {
            ...planEntitlementWhere(now),
          },
          orderBy: { currentPeriodEnd: "desc" },
          take: 1,
          select: {
            plan: {
              select: {
                smsLimitPerMonth: true,
              },
            },
          },
        },
      },
    }),
  ]);

  const plan = restaurant?.subscriptions[0]?.plan;
  const allowedByPlan = globalState.planEnabled;
  const monthlyLimit = plan?.smsLimitPerMonth ?? null;
  const monthlyUsage =
    allowedByPlan && monthlyLimit !== null
      ? await prisma.smsDeliveryLog.count({
          where: {
            createdAt: { gte: monthStart(now) },
            eventType: {
              in: [
                "ORDER_CREATED",
                "PAYMENT_SUCCESS",
                "ORDER_READY",
                "WAITER_CALL",
                "CUSTOMER_LOGIN",
                "LOYALTY_MESSAGE",
              ],
            },
            restaurantId,
            status: "SENT",
          },
        })
      : 0;
  const providerConfigured = globalState.providerConfigured;
  const restaurantEnabled = globalState.restaurantEnabled;

  let reason: RestaurantSmsAccess["reason"] = null;
  if (!allowedByPlan) reason = "PLAN_DISABLED";
  else if (!providerConfigured) reason = "PLATFORM_DISABLED";
  else if (!restaurantEnabled) reason = "RESTAURANT_DISABLED";
  else if (monthlyLimit !== null && monthlyUsage >= monthlyLimit) {
    reason = "MONTHLY_LIMIT_REACHED";
  }

  return {
    allowedByPlan,
    effectiveEnabled: reason === null,
    monthlyLimit,
    monthlyUsage,
    providerConfigured,
    platformEnabled: providerConfigured,
    reason,
    restaurantEnabled,
  };
}
