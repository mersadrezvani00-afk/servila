import type { Prisma } from "@prisma/client";

export const publicMenuGate = { enablePublicMenus: true, maintenanceMode: true } as const;

export function publicMenuEnabled(platform: { enablePublicMenus: boolean; maintenanceMode: boolean } | null) {
  return !platform?.maintenanceMode && platform?.enablePublicMenus !== false;
}

export function publicRestaurantWhere(slug: string): Prisma.RestaurantWhereInput {
  return { status: "ACTIVE", OR: [{ slug }, { publicSlugs: { some: { slug } } }] };
}
