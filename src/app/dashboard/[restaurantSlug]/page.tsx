import { redirect } from "next/navigation";

import { RESTAURANT_STAFF_ROLES, requireRestaurantAccess } from "@/lib/tenant";

export default async function RestaurantDashboardIndex({
  params,
}: {
  params: Promise<{ restaurantSlug: string }>;
}) {
  const { restaurantSlug } = await params;
  const access = await requireRestaurantAccess(restaurantSlug, RESTAURANT_STAFF_ROLES);

  if (access.role === "STAFF" || access.role === "KITCHEN_STAFF") {
    redirect(`/kitchen/${restaurantSlug}`);
  }

  redirect(`/dashboard/${restaurantSlug}/overview`);
}
