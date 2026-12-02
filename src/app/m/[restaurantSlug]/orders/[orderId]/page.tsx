import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { readTrackedOrder } from "@/lib/customer-orders";
import { OrderTracking } from "@/components/public-menu/order-tracking";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "پیگیری خصوصی سفارش", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default async function TrackOrderPage({ params, searchParams }: { params: Promise<{ restaurantSlug: string; orderId: string }>; searchParams: Promise<{ token?: string }> }) {
  const { restaurantSlug, orderId } = await params, { token = "" } = await searchParams;
  if (token.length > 100 || !/^c[a-z0-9]{20,32}$/.test(orderId)) notFound();
  let order; try { order = await readTrackedOrder(restaurantSlug, orderId, token); } catch { notFound(); }
  return <OrderTracking initial={order} token={token} />;
}
