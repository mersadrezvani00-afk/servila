import type { PrismaClient } from "@prisma/client";
import { unstable_noStore as noStore } from "next/cache";

import { createHttpAppError } from "@/lib/errors";

type PrismaTransaction = Omit<
  PrismaClient,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

export type PlanFeature =
  | "staff"
  | "analytics"
  | "menuSettings"
  | "multiLanguage"
  | "orders"
  | "ordering"
  | "qr"
  | "tableManagement"
  | "payments";

type PlanFeatureKey =
  | "allowStaffAccounts"
  | "allowAnalytics"
  | "allowMenuManagement"
  | "allowMultiLanguage"
  | "allowOrdering"
  | "allowQRCode"
  | "allowTableManagement"
  | "allowPayments";

const FEATURE_CONFIG = {
  staff: { label: "کارکنان و مجوزها", planKey: "allowStaffAccounts", upgradeDescription: "مدیریت حساب و دسترسی کارکنان در پلن فعلی شما فعال نیست." },
  analytics: {
    label: "تحلیل عملکرد",
    planKey: "allowAnalytics",
    upgradeDescription:
      "گزارش فروش، سفارش‌ها و عملکرد آیتم‌های منو در پلن فعلی شما فعال نیست.",
  },
  menuSettings: {
    label: "مدیریت منو",
    planKey: "allowMenuManagement",
    upgradeDescription:
      "مدیریت دسته‌بندی‌ها و آیتم‌های منو در پلن فعلی شما فعال نیست.",
  },
  multiLanguage: {
    label: "منوی چندزبانه",
    planKey: "allowMultiLanguage",
    upgradeDescription: "انتشار منو به زبان دوم در پلن فعلی شما فعال نیست.",
  },
  orders: {
    label: "مدیریت سفارش‌ها",
    planKey: "allowOrdering",
    upgradeDescription:
      "مشاهده و مدیریت سفارش‌ها در پلن فعلی شما فعال نیست.",
  },
  ordering: {
    label: "سفارش‌گیری آنلاین",
    planKey: "allowOrdering",
    upgradeDescription:
      "ثبت سفارش مشتریان در پلن فعلی شما فعال نیست.",
  },
  qr: {
    label: "QR Code",
    planKey: "allowQRCode",
    upgradeDescription:
      "ساخت و چاپ QR در پلن فعلی شما فعال نیست.",
  },
  tableManagement: {
    label: "مدیریت میزها",
    planKey: "allowTableManagement",
    upgradeDescription:
      "ساخت، ویرایش و مدیریت میزها در پلن فعلی شما فعال نیست.",
  },
  payments: {
    label: "پرداخت آنلاین",
    planKey: "allowPayments",
    upgradeDescription:
      "پرداخت آنلاین و بازیابی پرداخت‌ها در پلن فعلی شما فعال نیست.",
  },
} as const satisfies Record<
  PlanFeature,
  {
    label: string;
    planKey: PlanFeatureKey;
    upgradeDescription: string;
  }
>;

const ACTIVE_PLAN_STATUSES = ["TRIALING", "ACTIVE", "PAST_DUE"] as const;

export const PLAN_FEATURE_DISABLED_CODE = "SUB_403";

export const PLAN_UPGRADE_REQUIRED_MESSAGE =
  "This feature is not available on the current subscription plan. Please upgrade your plan.";

export type PlanFeatureState = {
  enabled: boolean;
  feature: PlanFeature;
  message?: string;
  planId?: string;
  planName?: string;
  reason?: "NO_ACTIVE_SUBSCRIPTION" | "FEATURE_DISABLED";
};

export async function getRestaurantPlanFeatureState(
  prismaClient: PrismaClient | PrismaTransaction,
  restaurantId: string,
  feature: PlanFeature,
): Promise<PlanFeatureState> {
  noStore();

  const subscription = await prismaClient.subscription.findFirst({
    where: {
      restaurantId,
      status: { in: [...ACTIVE_PLAN_STATUSES] },
    },
    orderBy: { createdAt: "desc" },
    select: {
      plan: {
        select: {
          allowOrdering: true,
          allowStaffAccounts: true,
          allowAnalytics: true,
          allowMenuManagement: true,
          allowMultiLanguage: true,
          allowPayments: true,
          allowQRCode: true,
          allowTableManagement: true,
          id: true,
          name: true,
        },
      },
    },
  });

  if (!subscription?.plan) {
    return {
      enabled: false,
      feature,
      message: PLAN_UPGRADE_REQUIRED_MESSAGE,
      reason: "NO_ACTIVE_SUBSCRIPTION",
    };
  }

  const config = FEATURE_CONFIG[feature];
  const enabled = subscription.plan[config.planKey] === true;

  return {
    enabled,
    feature,
    message: enabled
      ? undefined
      : "این قابلیت در پلن فعلی شما فعال نیست",
    planId: subscription.plan.id,
    planName: subscription.plan.name,
    reason: enabled ? undefined : "FEATURE_DISABLED",
  };
}

export function getPlanFeatureLabel(feature: PlanFeature) {
  return FEATURE_CONFIG[feature].label;
}

export function getPlanFeatureUpgradeDescription(feature: PlanFeature) {
  return FEATURE_CONFIG[feature].upgradeDescription;
}

export async function assertRestaurantPlanFeature(
  prismaClient: PrismaClient | PrismaTransaction,
  restaurantId: string,
  feature: PlanFeature,
) {
  const state = await getRestaurantPlanFeatureState(
    prismaClient,
    restaurantId,
    feature,
  );

  if (state.enabled) return state;

  throw createHttpAppError({
    code: PLAN_FEATURE_DISABLED_CODE,
    context: { restaurantId },
    message: state.message || PLAN_UPGRADE_REQUIRED_MESSAGE,
    module: "subscription",
    status: 403,
  });
}
