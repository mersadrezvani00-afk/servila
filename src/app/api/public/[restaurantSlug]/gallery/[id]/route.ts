import { NextResponse } from "next/server";
import { z } from "zod";
import { galleryReaction, publicGalleryRestaurant, setGalleryReaction } from "@/lib/customer-gallery";
import { withApiErrorHandling } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";

type GalleryContext = { params: Promise<{ restaurantSlug: string; id: string }> };
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: GalleryContext) {
  const { restaurantSlug, id } = await params;
  const restaurant = z.uuid().safeParse(id).success ? await publicGalleryRestaurant(restaurantSlug) : null;
  const photo = restaurant ? await prisma.customerGalleryPhoto.findFirst({ where: { id, restaurantId: restaurant.id, status: "PUBLISHED" }, select: { image: true } }) : null;
  if (!photo?.image) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(Buffer.from(photo.image), { headers: { "Content-Type": "image/webp", "Cache-Control": "no-store" } });
}

export const POST = withApiErrorHandling<GalleryContext>(async (request, context) => {
  const { restaurantSlug, id } = await context.params;
  const input = galleryReaction.safeParse(await request.json().catch(() => null));
  if (!input.success || !z.uuid().safeParse(id).success) return new NextResponse(null, { status: 400 });
  const ip = clientIpFromHeaders(request.headers);
  const rate = await checkRateLimit({ scope: "gallery-reaction", identifier: `${restaurantSlug}:${ip === "unknown" ? input.data.browser : ip}`, limit: 40, windowMs: 60_000 });
  if (!rate.allowed) return new NextResponse(null, { status: 429 });
  const restaurant = await publicGalleryRestaurant(restaurantSlug);
  if (!restaurant) return new NextResponse(null, { status: 404 });
  return NextResponse.json(await setGalleryReaction(restaurant.id, id, input.data), { headers: { "Cache-Control": "no-store" } });
}, { module: "system", trackHealth: false });
