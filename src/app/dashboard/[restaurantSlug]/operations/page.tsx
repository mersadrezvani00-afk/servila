import { FeatureGate } from "@/components/dashboard/feature-gate";
import Link from "next/link";
import { requireRestaurantOwner, requireAdminCrossTenantAccess } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { restaurantOperations } from "@/lib/restaurant-operation-options";
import { OperationsEditor } from "./operations-editor";
import { slotReservations, takeawayWindow } from "@/lib/takeaway-slots";
import { TakeawaySlotEditor } from "./takeaway-slot-editor";
export const dynamic = "force-dynamic";
export default async function OperationsPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params, access = await requireRestaurantOwner(restaurantSlug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("View restaurant operations settings", access.restaurant.id);
  return <FeatureGate feature="orders" restaurantId={access.restaurant.id} restaurantSlug={restaurantSlug}><Content id={access.restaurant.id} slug={restaurantSlug} /></FeatureGate>;
}
async function Content({ id, slug }: { id: string; slug: string }) {
  const now = new Date();
  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id },
    select: {
      operationsSettings: true, timezone: true, currency: true, updatedAt: true, takeawayEnabled: true,
      menuItems: { select: { id: true, name: true }, orderBy: { name: "asc" } },
      takeawaySlots: {
        where: { endsAt: { gt: now } }, orderBy: { startsAt: "asc" },
        include: { _count: { select: { orders: { where: slotReservations(now) } } } },
      },
    },
  });
  const slots = restaurant.takeawaySlots.map(slot => ({
    ...takeawayWindow(slot), id: slot.id, capacity: slot.capacity, active: slot.active, reserved: slot._count.orders,
    kitchenReleaseAt: slot.kitchenReleaseAt.toISOString(),
  }));
  return <div className="space-y-6" dir="rtl">
    <header><h1 className="text-2xl font-bold">ساعات و تنظیمات ارسال</h1><p className="mt-2 text-sm text-muted-foreground">ساعات پذیرش، تعطیلی، بازه‌های بیرون‌بر و محدوده‌های ارسال.</p></header>
    <Link className="inline-flex min-h-11 items-center text-primary underline" href={`/dashboard/${slug}/operations/delivery-map`}>ویرایش محدوده‌ها روی نقشه</Link>
    <TakeawaySlotEditor slug={slug} timeZone={restaurant.timezone} enabled={restaurant.takeawayEnabled} slots={slots} />
    <OperationsEditor key={restaurant.updatedAt.toISOString()} slug={slug} version={restaurant.updatedAt.toISOString()} initial={restaurantOperations(restaurant.operationsSettings)} items={restaurant.menuItems} currency={restaurant.currency} timeZone={restaurant.timezone} />
  </div>;
}
