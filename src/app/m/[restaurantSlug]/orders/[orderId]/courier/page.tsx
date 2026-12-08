import { notFound } from "next/navigation";
import { readPublicCourierPosition } from "@/lib/courier-tracking";
import { LivePosition } from "./live-position";

export const dynamic = "force-dynamic";
export const metadata = { title: "رهگیری پیک", referrer: "no-referrer", robots: { index: false, follow: false } };

export default async function CourierPositionPage({ params, searchParams }: {
  params: Promise<{ restaurantSlug: string; orderId: string }>; searchParams: Promise<{ proof?: string }>;
}) {
  const [{ restaurantSlug, orderId }, { proof }] = await Promise.all([params, searchParams]);
  const trip = typeof proof === "string" ? await readPublicCourierPosition(restaurantSlug, orderId, proof) : null;
  if (!trip) notFound();
  return <LivePosition initial={trip} endpoint={`/api/public/${encodeURIComponent(restaurantSlug)}/orders/${orderId}/courier?proof=${encodeURIComponent(proof!)}`} />;
}
