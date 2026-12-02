import { RESTAURANT_STAFF_ROLES, requireRestaurantAccess } from "@/lib/tenant";

type LayoutParams = Promise<{ restaurantSlug: string }>;

export default async function RestaurantDashboardLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: LayoutParams;
}) {
  const { restaurantSlug } = await params;
  await requireRestaurantAccess(restaurantSlug, RESTAURANT_STAFF_ROLES);

  return <div className="restaurant-dashboard-content min-w-0">{children}</div>;
}
