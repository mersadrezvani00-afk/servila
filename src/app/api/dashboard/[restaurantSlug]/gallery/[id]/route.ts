import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner } from "@/lib/tenant";

export async function GET(_request: Request, { params }: { params: Promise<{ restaurantSlug: string; id: string }> }) {
  const { restaurantSlug, id } = await params;
  const { restaurant } = await requireRestaurantOwner(restaurantSlug);
  const photo = z.uuid().safeParse(id).success ? await prisma.customerGalleryPhoto.findFirst({ where: { id, restaurantId: restaurant.id }, select: { image: true } }) : null;
  const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
  if (!photo?.image) return new Response(null, { status: 404, headers });
  return new Response(Buffer.from(photo.image), { headers: { ...headers, "Content-Type": "image/webp" } });
}
