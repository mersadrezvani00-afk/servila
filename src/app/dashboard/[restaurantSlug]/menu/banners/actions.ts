"use server";

import { Prisma } from "@prisma/client";
import { maxMenuBanners, readMenuBanner } from "@/lib/menu-banners";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";

export async function saveMenuBanner(slug: string, id: string | null, expectedVersion: string | null, form: FormData) {
  const { restaurant } = await requireStaffFeatureAccess(slug, "menu");
  await assertRestaurantPlanFeature(prisma, restaurant.id, "menuSettings");
  const parsed = readMenuBanner(form, restaurant.id);
  if (!parsed.data) return { success: false, message: parsed.error };
  const data = parsed.data;

  try {
    return await prisma.$transaction(async tx => {
      if (data.categoryId && !(await tx.category.findFirst({ where: { id: data.categoryId, restaurantId: restaurant.id }, select: { id: true } }))) {
        return { success: false, message: "دستهٔ مقصد پیدا نشد." };
      }
      if (id && expectedVersion) {
        const result = await tx.menuBanner.updateMany({ where: { id, restaurantId: restaurant.id, updatedAt: new Date(expectedVersion) }, data });
        if (!result.count) return { success: false, message: "این بنر تغییر کرده است. صفحه را تازه کنید." };
      } else {
        if (await tx.menuBanner.count({ where: { restaurantId: restaurant.id } }) >= maxMenuBanners) return { success: false, message: "حداکثر شش بنر قابل ثبت است." };
        await tx.menuBanner.create({ data: { ...data, restaurantId: restaurant.id } });
      }
      return { success: true, message: "بنر ذخیره شد." };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return { success: false, message: "بنرها هم‌زمان تغییر کرده‌اند. دوباره تلاش کنید." };
    throw error;
  }
}

export async function removeMenuBanner(slug: string, id: string, expectedVersion: string) {
  const { restaurant } = await requireStaffFeatureAccess(slug, "menu");
  await assertRestaurantPlanFeature(prisma, restaurant.id, "menuSettings");
  const result = await prisma.menuBanner.deleteMany({ where: { id, restaurantId: restaurant.id, updatedAt: new Date(expectedVersion) } });
  return result.count ? { success: true, message: "بنر حذف شد." } : { success: false, message: "این بنر تغییر کرده است. صفحه را تازه کنید." };
}
