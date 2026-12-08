import "server-only";
import { prisma } from "./prisma";
import { publicMenuEnabled, publicMenuGate, publicRestaurantWhere } from "./public-menu-access";

export async function getPublicOrderReviews(slug: string) {
  const [platform, restaurant] = await Promise.all([
    prisma.platformSetting.findUnique({ where: { key: "platform" }, select: publicMenuGate }),
    prisma.restaurant.findFirst({ where: publicRestaurantWhere(slug), select: { id: true, slug: true, name: true } }),
  ]);
  if (!restaurant || !publicMenuEnabled(platform)) return null;
  const reviews = await prisma.orderFeedback.findMany({
    where: { restaurantId: restaurant.id, comment: { not: null }, allowPublication: true, publishedAt: { not: null } },
    orderBy: [{ publishedAt: "desc" }, { orderId: "desc" }],
    take: 50,
    select: { comment: true, serviceRating: true },
  });
  return { slug: restaurant.slug, name: restaurant.name, reviews };
}

export function setOrderReviewPublication(restaurantId: string, orderId: string, publish: boolean) {
  return prisma.orderFeedback.updateMany({
    where: {
      restaurantId, orderId, allowPublication: true, comment: { not: null },
      publishedAt: publish ? null : { not: null },
    },
    data: { publishedAt: publish ? new Date() : null },
  });
}
