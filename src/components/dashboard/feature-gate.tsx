import type { ReactNode } from "react";

import { UpgradeCard } from "@/components/dashboard/upgrade-card";
import { getRestaurantPlanFeatureState, type PlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";

type FeatureGateProps = {
  children: ReactNode;
  feature: PlanFeature;
  restaurantId: string;
  restaurantSlug: string;
};

export async function FeatureGate({
  children,
  feature,
  restaurantId,
  restaurantSlug,
}: FeatureGateProps) {
  const state = await getRestaurantPlanFeatureState(prisma, restaurantId, feature);

  if (!state.enabled) {
    return (
      <UpgradeCard
        feature={feature}
        href={`/dashboard/${restaurantSlug}/billing`}
      />
    );
  }

  return <>{children}</>;
}
