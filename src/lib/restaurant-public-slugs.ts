import "server-only";

import { prisma } from "./prisma";
import { createUniqueSlug } from "./slug";

export function createUniqueRestaurantSlug(value: string, currentId?: string) {
  return createUniqueSlug(value, async slug => {
    const reserved = await prisma.restaurantPublicSlug.findUnique({ where: { slug }, select: { restaurantId: true } });
    return reserved !== null && reserved.restaurantId !== currentId;
  }, "restaurant");
}
