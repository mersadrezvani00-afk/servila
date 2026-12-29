import type { Prisma, PrismaClient } from "@prisma/client";

type PrismaTransaction = Omit<
  PrismaClient,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

type PlanForDefaultSubscription = {
  id: string;
  interval: "MONTHLY" | "YEARLY";
  slug: string;
  signupTrialDays: number;
};

function periodEnd(start: Date, interval: PlanForDefaultSubscription["interval"]) {
  const end = new Date(start);
  if (interval === "YEARLY") {
    end.setFullYear(end.getFullYear() + 1);
  } else {
    end.setMonth(end.getMonth() + 1);
  }
  return end;
}

export async function resolveDefaultSubscriptionPlan(
  prismaClient: PrismaClient | PrismaTransaction,
) {
  const settings = await prismaClient.platformSetting.findUnique({
    where: { key: "platform" },
    select: {
      defaultPlanId: true,
      defaultPlanSlug: true,
    },
  });

  const configuredPlan = settings?.defaultPlanId
    ? await prismaClient.subscriptionPlan.findFirst({
        where: {
          id: settings.defaultPlanId,
          isActive: true,
        },
        select: {
          id: true,
          interval: true,
          slug: true,
          priceInCents: true, signupTrialDays: true,
        },
      })
    : null;

  if (configuredPlan) return configuredPlan;

  const configuredSlug = settings?.defaultPlanSlug?.trim();
  const slug = configuredSlug || "starter";
  const fallbackPlan = await prismaClient.subscriptionPlan.findFirst({
    where: {
      slug,
      isActive: true,
    },
    select: {
      id: true,
      interval: true,
      slug: true,
      priceInCents: true, signupTrialDays: true,
    },
  });

  if (fallbackPlan) return fallbackPlan;

  if (slug !== "starter") {
    const starterPlan = await prismaClient.subscriptionPlan.findFirst({
      where: {
        slug: "starter",
        isActive: true,
      },
      select: {
        id: true,
        interval: true,
        slug: true,
        priceInCents: true, signupTrialDays: true,
      },
    });
    if (starterPlan) return starterPlan;
  }

  return null;
}

export async function createDefaultRestaurantSubscription(
  prismaClient: PrismaClient | PrismaTransaction,
  restaurantId: string,
  source: "signup" | "admin" = "admin",
) {
  const plan = await resolveDefaultSubscriptionPlan(prismaClient);
  if (!plan) throw new Error("Default subscription plan is not configured.");
  const now = new Date();
  const trialEndsAt = source === "signup" && plan.signupTrialDays > 0
    ? new Date(now.getTime() + plan.signupTrialDays * 86_400_000)
    : null;

  return prismaClient.subscription.create({
    data: {
      currentPeriodEnd: trialEndsAt ?? (plan.priceInCents===0 ? new Date("9999-01-01T00:00:00Z") : periodEnd(now, plan.interval)),
      currentPeriodStart: now,
      planId: plan.id,
      restaurantId,
      status: trialEndsAt ? "TRIALING" : "ACTIVE",
      trialEndsAt,
    },
    select: {
      id: true,
      planId: true,
    },
  });
}

export function defaultPlanPayload(plan: Pick<PlanForDefaultSubscription, "id" | "slug"> | null) {
  return {
    defaultPlanId: plan?.id ?? null,
    defaultPlanSlug: plan?.slug ?? null,
  } satisfies Pick<Prisma.PlatformSettingUncheckedUpdateInput, "defaultPlanId" | "defaultPlanSlug">;
}
