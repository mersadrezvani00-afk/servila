import Link from "next/link";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { formatOrderMoney } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { restaurantOperations } from "@/lib/restaurant-operation-options";
import { requireRestaurantOwner } from "@/lib/tenant";
import { PolygonForm } from "./polygon-form";

export default async function DeliveryMapSettingsPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurant } = await requireRestaurantOwner((await params).restaurantSlug);
  const row = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { operationsSettings: true, updatedAt: true, currency: true } });
  const zones = restaurantOperations(row.operationsSettings).deliveryZones;
  const version = row.updatedAt.toISOString();
  return <FeatureGate feature="orders" restaurantId={restaurant.id} restaurantSlug={restaurant.slug}>
    <div className="max-w-3xl space-y-5">
      <Link href={`/dashboard/${restaurant.slug}/operations`} className="text-primary underline">ساعات و تنظیمات ارسال</Link>
      <h1 className="text-2xl font-bold">مرز محدوده‌های ارسال</h1>
      <p className="text-sm leading-7 text-muted-foreground">با فعال‌شدن ناحیهٔ نقشه، مشتری نقطهٔ تحویل را انتخاب می‌کند. اولویت بالاتر در ناحیه‌های مشترک اعمال می‌شود. هزینه و حداقل سفارش را در تنظیمات ارسال تغییر دهید.</p>
      {zones.length ? zones.map(zone => <section key={`${zone.id}:${version}`} className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="text-lg font-semibold">{zone.name} {zone.enabled ? "" : "· غیرفعال"}</h2>
        <p className="text-sm">هزینهٔ ارسال · {formatOrderMoney(zone.feeInCents, { currency: row.currency })}</p>
        <PolygonForm slug={restaurant.slug} zoneId={zone.id} version={version} initial={zone.polygon ?? []} priority={zone.priority ?? 0} />
      </section>) : <p>در تنظیمات ارسال دست‌کم یک محدوده بسازید.</p>}
    </div>
  </FeatureGate>;
}
