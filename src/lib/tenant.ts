import { notFound, redirect } from "next/navigation";
import type { RestaurantUserRole } from "@prisma/client";

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";

export const RESTAURANT_OWNER_ROLES = ["RESTAURANT_OWNER"] as const satisfies readonly RestaurantUserRole[];
export const RESTAURANT_STAFF_ROLES = [
  "RESTAURANT_OWNER",
  "STAFF",
  "KITCHEN_STAFF",
] as const satisfies readonly RestaurantUserRole[];
export const KITCHEN_ACCESS_ROLES = [
  "RESTAURANT_OWNER",
  "STAFF",
  "KITCHEN_STAFF",
] as const satisfies readonly RestaurantUserRole[];

export type RestaurantAccess = {
  user: {
    id: string;
    email?: string | null;
    name?: string | null;
    role: "USER" | "SUPER_ADMIN";
  };
  restaurant: {
    id: string;
    slug: string;
    name: string;
  };
  role: RestaurantUserRole | "SUPER_ADMIN";
  isSuperAdmin: boolean;
};

export async function requireUser() {
  const session = await auth();
  if (!session?.user?.id || session.user.isActive === false) redirect("/sign-in");
  return session.user;
}

export async function requireSuperAdmin() {
  const user = await requireUser();
  if (user.role !== "SUPER_ADMIN") notFound();
  return user;
}

export async function requireAdminCrossTenantAccess(
  reason: string,
  restaurantId?: string,
) {
  const user = await requireSuperAdmin();
  const normalizedReason = reason.trim();
  if (!normalizedReason) {
    throw new Error("Admin cross-tenant access requires an explicit reason.");
  }

  await prisma.auditLog.create({
    data: {
      action: "tenant.admin_override",
      actorUserId: user.id,
      entityId: restaurantId ?? "platform",
      entityType: "TenantScope",
      metadata: {
        reason: normalizedReason,
        scope: restaurantId ? "restaurant" : "all_restaurants",
      },
      ...(restaurantId ? { restaurantId } : {}),
    },
  });

  return user;
}

export async function requireRestaurantAccess(
  slug: string,
  allowedRoles: readonly RestaurantUserRole[] = RESTAURANT_STAFF_ROLES,
): Promise<RestaurantAccess> {
  const user = await requireUser();

  const restaurant = await prisma.restaurant.findUnique({
    where: { slug },
    select: { id: true, slug: true, name: true, status: true },
  });

  if (!restaurant) notFound();
  if (restaurant.status !== "ACTIVE") notFound();

  if (user.role === "SUPER_ADMIN") {
    return {
      user,
      restaurant,
      role: "SUPER_ADMIN",
      isSuperAdmin: true,
    };
  }

  const restaurantUser = await prisma.restaurantUser.findFirst({
    where: {
      userId: user.id,
      restaurantId: restaurant.id,
      isActive: true,
      role: { in: [...allowedRoles] },
    },
    select: {
      role: true,
    },
  });

  if (!restaurantUser) notFound();
  if (restaurantUser.role !== "RESTAURANT_OWNER") await assertRestaurantPlanFeature(prisma, restaurant.id, "staff");

  return {
    user,
    restaurant,
    role: restaurantUser.role,
    isSuperAdmin: false,
  };
}

export async function validateRestaurantAccess(
  restaurantId: string,
  allowedRoles: readonly RestaurantUserRole[] = RESTAURANT_STAFF_ROLES,
): Promise<RestaurantAccess> {
  const user = await requireUser();

  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    select: { id: true, slug: true, name: true, status: true },
  });

  if (!restaurant) throw new Error("Unauthorized: restaurant not found.");
  if (restaurant.status !== "ACTIVE") {
    throw new Error("Unauthorized: restaurant is not active.");
  }

  if (user.role === "SUPER_ADMIN") {
    return {
      user,
      restaurant,
      role: "SUPER_ADMIN",
      isSuperAdmin: true,
    };
  }

  const restaurantUser = await prisma.restaurantUser.findFirst({
    where: {
      userId: user.id,
      restaurantId,
      isActive: true,
      role: { in: [...allowedRoles] },
    },
    select: { role: true },
  });

  if (!restaurantUser) {
    throw new Error("Unauthorized: you do not have access to this restaurant.");
  }
  if (restaurantUser.role !== "RESTAURANT_OWNER") await assertRestaurantPlanFeature(prisma, restaurant.id, "staff");

  return {
    user,
    restaurant,
    role: restaurantUser.role,
    isSuperAdmin: false,
  };
}

export async function requireRestaurantOwner(slug: string) {
  return requireRestaurantAccess(slug, RESTAURANT_OWNER_ROLES);
}

export async function requireKitchenAccess(slug: string) {
  return requireRestaurantAccess(slug, KITCHEN_ACCESS_ROLES);
}
