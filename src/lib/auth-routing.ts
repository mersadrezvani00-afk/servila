import type { RestaurantUserRole, UserRole } from "@prisma/client";

import { prisma } from "@/lib/prisma";

export type DefaultRestaurantAccess = {
  restaurantId: string;
  restaurantSlug: string;
  restaurantName: string;
  restaurantRole: RestaurantUserRole;
};

export async function getDefaultRestaurantAccess(
  userId: string,
  preferredSlug?: string | null,
): Promise<DefaultRestaurantAccess | null> {
  const assignments = await prisma.restaurantUser.findMany({
    where: {
      userId,
      isActive: true,
      restaurant: { status: "ACTIVE" },
    },
    orderBy: { createdAt: "asc" },
    select: {
      role: true,
      restaurant: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
    },
  });

  const assignment =
    assignments.find(({ restaurant }) => restaurant.slug === preferredSlug) ??
    assignments[0];

  if (!assignment) return null;

  return {
    restaurantId: assignment.restaurant.id,
    restaurantSlug: assignment.restaurant.slug,
    restaurantName: assignment.restaurant.name,
    restaurantRole: assignment.role,
  };
}

export async function getUserLandingPath(
  userId: string,
  role: UserRole,
  preferredSlug?: string | null,
) {
  if (role === "SUPER_ADMIN") return "/admin";

  const access = await getDefaultRestaurantAccess(userId, preferredSlug);
  if (!access) return "/dashboard";

  if (access.restaurantRole === "KITCHEN_STAFF") return `/kitchen/${access.restaurantSlug}`;
  return `/dashboard/${access.restaurantSlug}`;
}
