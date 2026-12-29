import Link from "next/link";
import {DeviceOverview} from "./devices/overview";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { prisma } from "@/lib/prisma";
import { assertStaffPermission } from "@/lib/staff-permissions";
import { staffPermissions } from "@/lib/staff-permission-options";
import { requireKitchenAccess } from "@/lib/tenant";
import { redirect } from "next/navigation";

import { RestaurantPosContent } from "./pos-content";

export default async function RestaurantPosPage({
  params,
}: {
  params: Promise<{ restaurantSlug: string }>;
}) {
  const { restaurantSlug } = await params;
  const access = await requireKitchenAccess(restaurantSlug);
  const membership = await prisma.restaurantUser.findFirst({ where: { restaurantId: access.restaurant.id, userId: access.user.id, isActive: true }, select: { permissions: true } });
  const rights = staffPermissions(access.role, membership?.permissions);
  if (!rights.pos && rights.payments) {
    await assertStaffPermission(access, "payments");
    redirect(`/dashboard/${restaurantSlug}/pos/bills`);
  }
  await assertStaffPermission(access, "pos");

  return (
    <FeatureGate
      feature="orders"
      restaurantId={access.restaurant.id}
      restaurantSlug={restaurantSlug}
    >
      {access.role==="RESTAURANT_OWNER" && <Link className="inline-block py-2 text-sm text-primary underline" href={"/dashboard/"+restaurantSlug+"/pos/import"}>ورود سفارش بیرون‌بر از فایل</Link>}
      {!access.isSuperAdmin && rights.payments && access.role !== "KITCHEN_STAFF" && <DeviceOverview key={access.restaurant.id} slug={restaurantSlug}/>}
      <RestaurantPosContent
        canHandlePayments={rights.payments && access.role !== "KITCHEN_STAFF"}
        restaurantId={access.restaurant.id}
        restaurantSlug={restaurantSlug}
      />
    </FeatureGate>
  );
}
