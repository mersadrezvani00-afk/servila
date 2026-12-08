import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { listCourierTrips } from "@/lib/courier-tracking";
import { requireRestaurantAccess } from "@/lib/tenant";
import { advanceCourierTrip } from "./actions";
import { PositionSharing } from "./position-sharing";

export default async function MyTripsPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const access = await requireRestaurantAccess((await params).restaurantSlug, ["RESTAURANT_OWNER", "STAFF"]);
  return <FeatureGate feature="orders" restaurantId={access.restaurant.id} restaurantSlug={access.restaurant.slug}>
    <Trips restaurantId={access.restaurant.id} slug={access.restaurant.slug} userId={access.user.id} />
  </FeatureGate>;
}

async function Trips({ restaurantId, slug, userId }: { restaurantId: string; slug: string; userId: string }) {
  const orders = await listCourierTrips(restaurantId, userId);
  return <div className="max-w-3xl space-y-5">
    <h1 className="text-2xl font-bold">سفرهای من</h1>
    {orders.length ? orders.map(order => {
      const { point } = order;
      const ready = order.status === "READY" || order.status === "COMPLETED";
      const traveling = order.deliveryStatus === "OUT_FOR_DELIVERY";
      return <section key={order.id} className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="text-lg font-bold">سفارش {order.orderNumber.toLocaleString("fa-IR")}</h2>
        <p>{traveling ? "در مسیر تحویل" : ready ? "آمادهٔ دریافت از رستوران" : "منتظر آماده‌شدن سفارش"}</p>
        {order.customerName ? <p className="text-sm">{order.customerName}</p> : null}
        {order.deliveryAddress ? <p className="text-sm break-words">{order.deliveryAddress}</p> : null}
        {order.customerPhone ? <a className="block text-sm text-primary underline" href={`tel:${order.customerPhone.replace(/[^+0-9]/g, "")}`}>تماس با مشتری</a> : null}
        {point ? <Link className="inline-flex min-h-11 items-center text-sm text-primary underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=17/${point.lat}/${point.lng}`}>نقطهٔ تحویل روی نقشه</Link> : null}
        {traveling ? <PositionSharing slug={slug} orderId={order.id} /> : null}
        {ready ? <ActionForm action={advanceCourierTrip.bind(null, slug, order.id, traveling ? "DELIVERED" : "OUT_FOR_DELIVERY")}>
          <Button type="submit">{traveling ? "تحویل به مشتری انجام شد" : "سفارش را از رستوران گرفتم"}</Button>
        </ActionForm> : null}
      </section>;
    }) : <p className="text-sm text-muted-foreground">سفر بازی به حساب شما تخصیص داده نشده است.</p>}
  </div>;
}
