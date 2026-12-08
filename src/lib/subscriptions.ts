import type { PaymentStatus, Prisma, SubscriptionStatus } from "@prisma/client";

const ACTIVE_SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  "TRIALING",
  "ACTIVE",
];

export function planEntitlementWhere(now = new Date()): Prisma.SubscriptionWhereInput {
  return {
    OR: [
      { status: { in: ["ACTIVE", "PAST_DUE"] } },
      { status: "TRIALING", trialEndsAt: null },
      { status: "TRIALING", trialEndsAt: { gt: now }, currentPeriodEnd: { gt: now } },
    ],
  };
}

export function isSubscriptionActive(subscription: {
  currentPeriodEnd: Date | string;
  status: SubscriptionStatus;
}) {
  return (
    ACTIVE_SUBSCRIPTION_STATUSES.includes(subscription.status) &&
    new Date(subscription.currentPeriodEnd).getTime() > Date.now()
  );
}

export function getRemainingDays(endDate: Date | string) {
  const milliseconds = new Date(endDate).getTime() - Date.now();
  return Math.max(0, Math.ceil(milliseconds / 86_400_000));
}

export type SubscriptionDisplayStatus =
  | "active"
  | "expired"
  | "pending"
  | "failed";

export function getSubscriptionDisplayStatus(input: {
  currentPeriodEnd: Date | string;
  paymentStatus?: PaymentStatus;
  status: SubscriptionStatus;
}): SubscriptionDisplayStatus {
  if (input.paymentStatus === "PENDING") return "pending";
  if (
    input.paymentStatus === "FAILED" ||
    input.paymentStatus === "CANCELED" ||
    input.paymentStatus === "EXPIRED"
  ) {
    return "failed";
  }
  if (isSubscriptionActive(input)) return "active";
  return "expired";
}
