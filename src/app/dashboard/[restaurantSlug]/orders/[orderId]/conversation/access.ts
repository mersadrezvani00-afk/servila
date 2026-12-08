import "server-only";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess, requireRestaurantAccess } from "@/lib/tenant";

export async function requireConversationAccess(slug: string) {
  const access = await requireRestaurantAccess(slug, ["RESTAURANT_OWNER", "STAFF"]);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("Access private order conversation", access.restaurant.id);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
  return access;
}
