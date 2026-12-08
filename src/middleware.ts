import { NextResponse, type NextRequest } from "next/server";

import { prisma } from "@/lib/prisma";
import { buildPublicOrderPath } from "@/lib/public-order";
import { platformRestaurantDomains, restaurantDomainProofBody, restaurantDomainProofPath, restaurantDomainScopeHeader, restaurantDomainTarget, restaurantHostnameFromHeader } from "@/lib/restaurant-domain";

const unpublished = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function middleware(request: NextRequest) {
  const host = restaurantHostnameFromHeader(request.headers.get("host") ?? "");
  const { pathname, search } = request.nextUrl;
  const requestHeaders = new Headers(request.headers);
  const providedScope = requestHeaders.has(restaurantDomainScopeHeader);
  requestHeaders.delete(restaurantDomainScopeHeader);
  const standardRouting = () => providedScope ? NextResponse.next({ request: { headers: requestHeaders } }) : NextResponse.next();
  const ingress = restaurantDomainTarget();
  const platformHosts = platformRestaurantDomains();
  if (!host || host === ingress || platformHosts.includes(host)) return standardRouting();

  const domain = await prisma.restaurantCustomDomain.findFirst({
    where: { hostname: host, status: { in: ["PENDING_TLS", "ACTIVE"] } },
    select: { id: true, status: true, restaurant: { select: { id: true, status: true, slug: true, publicSlugs: { select: { slug: true } } } } },
  });
  if (!domain) return ingress || platformHosts.length || pathname === restaurantDomainProofPath ? unpublished() : standardRouting();
  if (domain.restaurant.status !== "ACTIVE") return unpublished();
  const secure = request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  if (pathname === restaurantDomainProofPath) {
    return secure && request.method === "GET" ? new NextResponse(restaurantDomainProofBody(domain.id), {
      headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff" },
    }) : unpublished();
  }
  if (domain.status !== "ACTIVE") return unpublished();
  if (!secure) {
    const location = new URL(`https://${host}`);
    location.pathname = pathname;
    location.search = search;
    return NextResponse.redirect(location);
  }

  const restaurant = domain.restaurant;
  if (pathname === "/") return NextResponse.redirect(new URL(buildPublicOrderPath(restaurant.slug) + search, `https://${host}`));

  const slug = /^\/(?:m|api\/public|api\/customer)\/([^/]+)(?:\/|$)/.exec(pathname)?.[1];
  const ownMenu = slug === restaurant.slug || Boolean(slug && restaurant.publicSlugs.some(entry => entry.slug === slug));
  const imageScope = /^\/(?:uploads\/images|api\/uploads\/image)\/([^/]+)\//.exec(pathname)?.[1];
  const ownImage = imageScope === restaurant.id || imageScope === "admin";
  const asset = /^\/api\/menu-media\/([a-f0-9-]{36})\.(mp4|glb|usdz)$/.exec(pathname);
  const ownAsset = asset && await prisma.menuMediaAsset.findFirst({ where: { id: asset[1], restaurantId: restaurant.id }, select: { id: true } });
  if (!ownMenu && !ownImage && !ownAsset && pathname !== "/api/payments/order/start") return unpublished();

  requestHeaders.set(restaurantDomainScopeHeader, restaurant.slug);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  runtime: "nodejs",
  matcher: ["/((?!_next/static|_next/image|favicon.ico|app-icons/|branding/|fonts/|landing/).*)"],
};
