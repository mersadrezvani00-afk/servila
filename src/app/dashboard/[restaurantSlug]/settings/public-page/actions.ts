"use server";

import { prisma } from "@/lib/prisma";
import { readPublicRestaurantPage } from "@/lib/restaurant-public-page";
import { requireRestaurantAccess, RESTAURANT_OWNER_ROLES } from "@/lib/tenant";

export async function savePublicRestaurantPage(slug: string, form: FormData) {
  const { restaurant } = await requireRestaurantAccess(slug, RESTAURANT_OWNER_ROLES);
  const result = readPublicRestaurantPage(form, restaurant.id);
  if (!result.data) return { success: false, message: result.error };

  await prisma.restaurantPublicPage.upsert({
    where: { restaurantId: restaurant.id },
    create: { restaurantId: restaurant.id, ...result.data },
    update: result.data,
  });
  return { success: true, message: result.data.isPublished ? "صفحهٔ معرفی منتشر شد." : "پیش‌نویس صفحهٔ معرفی ذخیره شد." };
}
