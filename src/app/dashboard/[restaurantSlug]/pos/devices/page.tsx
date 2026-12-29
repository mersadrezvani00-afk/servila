import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { readDeviceStatus } from "@/lib/device-status";
import { DeviceBoard } from "./board";

export default async function Devices({
  params,
  searchParams,
}: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams: Promise<{ order?: string }>;
}) {
  const { restaurantSlug: slug } = await params;
  const access = await requireStaffFeatureAccess(slug, "payments");
  if (access.isSuperAdmin) notFound();
  const restaurantId = access.restaurant.id;
  await assertRestaurantPlanFeature(prisma, restaurantId, "orders");
  const orderId = (await searchParams).order;
  const [initial, categories] = await Promise.all([
    readDeviceStatus(restaurantId, orderId),
    prisma.category.findMany({ where: { restaurantId }, select: { id: true, name: true } }),
  ]);
  if (orderId && !initial.order) notFound();
  return (
    <DeviceBoard
      key={restaurantId + ":" + (orderId ?? "")}
      initial={initial}
      slug={slug}
      categories={categories}
      owner={access.role === "RESTAURANT_OWNER"}
    />
  );
}
