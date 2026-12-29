import type { MetadataRoute } from "next";
import { publicOrigin } from "@/lib/public-links";
import { publicRestaurantDirectory } from "@/lib/restaurant-directory";
import { buildPublicOrderPath } from "@/lib/public-order";
import { publicRestaurantPagePath } from "@/lib/restaurant-public-page";
export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = publicOrigin();
  if (!origin) return [];
  const paths = new Set(["/", "/guide", "/pricing", "/privacy", "/terms", "/restaurants", "/app"]);
  for (let page = 1; page <= 500; page++) {
    const listings = await publicRestaurantDirectory("", "", page);
    for (const row of listings.slice(0, 24)) {
      paths.add(buildPublicOrderPath(row.slug));
      if (row.hasAbout) paths.add(publicRestaurantPagePath(row.slug));
    }
    if (listings.length <= 24) break;
  }
  return Array.from(paths, (path) => ({ url: origin + path }));
}
