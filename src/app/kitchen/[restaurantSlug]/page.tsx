import { getKitchenOrders } from "@/app/dashboard/[restaurantSlug]/orders/order-data";
import { KitchenDisplay } from "@/app/dashboard/[restaurantSlug]/orders/kitchen-display";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { LeaveRestaurantWorkspaceButton } from "@/components/dashboard/leave-restaurant-workspace-button";
import { requireKitchenAccess } from "@/lib/tenant";

export default async function KitchenDashboardPage({
  params,
}: {
  params: Promise<{ restaurantSlug: string }>;
}) {
  const { restaurantSlug } = await params;
  const access = await requireKitchenAccess(restaurantSlug);

  return (
    <main
      className="internal-panel-scope min-h-screen bg-background p-4 font-sans text-foreground md:p-6"
      dir="rtl"
    >
      {access.isSuperAdmin ? <LeaveRestaurantWorkspaceButton className="mb-4 w-fit" /> : null}
      <FeatureGate
        feature="orders"
        restaurantId={access.restaurant.id}
        restaurantSlug={restaurantSlug}
      >
        <KitchenDashboardContent restaurantSlug={restaurantSlug} />
      </FeatureGate>
    </main>
  );
}

async function KitchenDashboardContent({
  restaurantSlug,
}: {
  restaurantSlug: string;
}) {
  const data = await getKitchenOrders(restaurantSlug);

  return <KitchenDisplay key={data.restaurant.id} initialData={JSON.parse(JSON.stringify(data))} />;
}
