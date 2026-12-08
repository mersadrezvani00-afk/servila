import "server-only";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "./prisma";
import { publicMenuEnabled, publicMenuGate } from "./public-menu-access";
import { isRestaurantImage } from "./public-content-input";

export const directoryVenueTypes = {
  restaurant: "رستوران", cafe: "کافه", fastfood: "فست‌فود", bakery: "نانوایی و قنادی", drinks: "بستنی و نوشیدنی", other: "سایر",
};
export type VenueType = keyof typeof directoryVenueTypes;
const venue = z.enum(Object.keys(directoryVenueTypes) as [VenueType, ...VenueType[]]);
const fields = z.object({ city: z.string().trim().min(2).max(80), venueType: venue, imageUrl: z.string().max(200), isPublished: z.boolean() });

export function saveDirectoryListing(restaurantId: string, input: unknown) {
  const parsed = fields.safeParse(input);
  if (!parsed.success || !isRestaurantImage(parsed.data.imageUrl, restaurantId)) return null;
  return prisma.restaurantDirectoryListing.upsert({
    where: { restaurantId },
    create: { restaurantId, ...parsed.data },
    update: parsed.data,
  });
}

const normalizedTerm = (value: string) => value.trim().toLowerCase()
  .replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[\s\u200c\u200d]+/g, "").slice(0, 100);

export async function publicRestaurantDirectory(search: string, type: VenueType | "", page: number) {
  const platform = await prisma.platformSetting.findUnique({ where: { key: "platform" }, select: publicMenuGate });
  if (!publicMenuEnabled(platform)) return [];
  const term = normalizedTerm(search);
  return prisma.$queryRaw<{ name: string; slug: string; city: string; venueType: VenueType; imageUrl: string; hasAbout: boolean }[]>`
    SELECT r.name, r.slug, listing.city, listing."venueType", listing."imageUrl", coalesce(about."isPublished", false) AS "hasAbout"
    FROM "RestaurantDirectoryListing" listing
    JOIN "Restaurant" r ON r.id = listing."restaurantId" AND r.status = 'ACTIVE'
    LEFT JOIN "RestaurantPublicPage" about ON about."restaurantId" = r.id
    WHERE listing."isPublished"
      ${type ? Prisma.sql`AND listing."venueType" = ${type}` : Prisma.empty}
      ${term ? Prisma.sql`AND (strpos(regexp_replace(translate(lower(r.name), 'يىك', 'ییک'), '[[:space:]‌‍]+', '', 'g'), ${term}) > 0
                   OR strpos(regexp_replace(translate(lower(listing.city), 'يىك', 'ییک'), '[[:space:]‌‍]+', '', 'g'), ${term}) > 0)` : Prisma.empty}
    ORDER BY r.name, r.id
    LIMIT 25 OFFSET ${(page - 1) * 24}
  `;
}
