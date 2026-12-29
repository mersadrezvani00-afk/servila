import type { PaymentStatus, Prisma, SubscriptionStatus } from "@prisma/client";

const ACTIVE_SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  "TRIALING",
  "ACTIVE",
];

export function planEntitlementWhere(now = new Date()): Prisma.SubscriptionWhereInput {
  return {
    currentPeriodStart: { lte: now },
    currentPeriodEnd: { gt: now },
    OR: [
      { status: "ACTIVE" },
      { status: "TRIALING", OR: [{ trialEndsAt: null }, { trialEndsAt: { gt: now } }] },
    ],
  };
}

export function isSubscriptionActive(subscription: {
  currentPeriodStart?: Date | string;
  trialEndsAt?: Date | string | null;
  currentPeriodEnd: Date | string;
  status: SubscriptionStatus;
}) {
  const now = Date.now();
  return (
    (!subscription.currentPeriodStart || new Date(subscription.currentPeriodStart).getTime() <= now) &&
    (subscription.status !== "TRIALING" || !subscription.trialEndsAt || new Date(subscription.trialEndsAt).getTime() > now) &&
    ACTIVE_SUBSCRIPTION_STATUSES.includes(subscription.status) &&
    new Date(subscription.currentPeriodEnd).getTime() > now
  );
}

export function effectiveEnd(row:{status:SubscriptionStatus;currentPeriodEnd:Date;trialEndsAt:Date|null}){
  return row.status==="TRIALING" && row.trialEndsAt && row.trialEndsAt<row.currentPeriodEnd ? row.trialEndsAt : row.currentPeriodEnd;
}

export function selectionIds(selection:Prisma.JsonValue|undefined,key:"items"|"tables"){
 const ids=selection && typeof selection==="object" && !Array.isArray(selection)?selection[key]:null;
 return Array.isArray(ids)?ids.filter((id):id is string=>typeof id==="string"):null;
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
  currentPeriodStart?: Date | string;
  trialEndsAt?: Date | string | null;
  currentPeriodEnd: Date | string;
  paymentStatus?: PaymentStatus;
  status: SubscriptionStatus;
}): SubscriptionDisplayStatus {
  if (isSubscriptionActive(input)) return "active";
  if (input.paymentStatus === "PENDING") return "pending";
  if (
    input.paymentStatus === "FAILED" ||
    input.paymentStatus === "CANCELED" ||
    input.paymentStatus === "EXPIRED"
  ) {
    return "failed";
  }
  return "expired";
}
