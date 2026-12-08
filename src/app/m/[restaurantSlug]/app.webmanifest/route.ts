import type { MetadataRoute } from "next";

import { prisma } from "@/lib/prisma";
import { publicMenuEnabled, publicMenuGate, publicRestaurantWhere } from "@/lib/public-menu-access";
import { buildPublicOrderPath } from "@/lib/public-order";

export async function GET(_request: Request, { params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const [platform, restaurant] = await Promise.all([
    prisma.platformSetting.findUnique({ where: { key: "platform" }, select: publicMenuGate }),
    prisma.restaurant.findFirst({ where: publicRestaurantWhere(restaurantSlug), select: { id: true, name: true, slug: true } }),
  ]);
  const headers = { "Cache-Control": "no-store" };
  if (!restaurant || !publicMenuEnabled(platform)) return new Response(null, { status: 404, headers });

  const manifest: MetadataRoute.Manifest = {
    id: `/m/menu-app/${encodeURIComponent(restaurant.id)}`,
    name: restaurant.name,
    short_name: restaurant.name,
    start_url: buildPublicOrderPath(restaurant.slug),
    scope: `/m/${encodeURIComponent(restaurant.slug)}/`,
    display: "standalone",
    lang: "fa-IR",
    dir: "rtl",
    theme_color: "#1f2126",
    background_color: "#1f2126",
    icons: [
      { src: "/app-icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/app-icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/app-icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return Response.json(manifest, { headers: { ...headers, "Content-Type": "application/manifest+json" } });
}
