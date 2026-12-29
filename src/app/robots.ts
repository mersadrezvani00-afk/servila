import type { MetadataRoute } from "next";
import { publicOrigin } from "@/lib/public-links";
export const dynamic = "force-dynamic";
export default function robots(): MetadataRoute.Robots {
  const origin = publicOrigin();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/admin",
        "/dashboard",
        "/payments",
        "/reset-password",
        "/forgot-password",
        "/orders/",
        "/receipt/",
        "/m/*/*?*",
      ],
    },
    sitemap: origin ? origin + "/sitemap.xml" : undefined,
  };
}
