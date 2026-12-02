import { FeatureGate } from "@/components/dashboard/feature-gate";
import { requireKitchenAccess } from "@/lib/tenant";
import { getManagementOrders, type ManagementOrderFilters } from "./order-data";
import { OrdersManagement } from "./orders-management";

export default async function RestaurantOrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams: Promise<ManagementOrderFilters>;
}) {
  const { restaurantSlug } = await params;
  const filters = await searchParams;
  const access = await requireKitchenAccess(restaurantSlug);

  return (
    <FeatureGate
      feature="orders"
      restaurantId={access.restaurant.id}
      restaurantSlug={restaurantSlug}
    >
      <RestaurantOrdersContent
        filters={filters}
        restaurantSlug={restaurantSlug}
      />
    </FeatureGate>
  );
}

async function RestaurantOrdersContent({
  filters,
  restaurantSlug,
}: {
  filters: ManagementOrderFilters;
  restaurantSlug: string;
}) {
  const data = await getManagementOrders(restaurantSlug, filters);

  return <OrdersManagement {...JSON.parse(JSON.stringify(data))} />;
}
