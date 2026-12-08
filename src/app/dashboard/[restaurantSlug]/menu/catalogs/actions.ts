"use server";

import { Prisma } from "@prisma/client";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { readNamedMenu } from "@/lib/restaurant-menus";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";

export async function saveRestaurantMenu(slug: string, expected: { id: string; version: string } | null, form: FormData) {
  const { restaurant } = await requireStaffFeatureAccess(slug, "menu");
  await assertRestaurantPlanFeature(prisma, restaurant.id, "menuSettings");

  const where = expected ? { restaurantId: restaurant.id, id: expected.id, updatedAt: new Date(expected.version) } : null;
  const previous = where ? await prisma.restaurantMenu.findFirst({ where, select: { slug: true } }) : null;
  const conflict = { success: false, message: "منو تغییر کرده است. صفحه را تازه کنید." };
  if (where && !previous) return conflict;
  const parsed = readNamedMenu(form, previous?.slug);
  if (!parsed.data) return { success: false, message: parsed.error };
  const data = parsed.data;
  try {
    return await prisma.$transaction(async tx => {
      const selected = await tx.category.count({ where: { restaurantId: restaurant.id, id: { in: data.categoryIds } } });
      if (selected !== data.categoryIds.length) return { success: false, message: "یکی از دسته‌ها متعلق به این مجموعه نیست یا حذف شده است." };
      if (where) {
        const result = await tx.restaurantMenu.updateMany({ where, data });
        if (!result.count) return conflict;
      } else {
        if (await tx.restaurantMenu.count({ where: { restaurantId: restaurant.id } }) >= 20) return { success: false, message: "سقف ۲۰ منوی مجموعه تکمیل شده است." };
        await tx.restaurantMenu.create({ data: { ...data, restaurantId: restaurant.id } });
      }
      return { success: true, message: "منو ذخیره شد." };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2034") return conflict;
      if (error.code === "P2002") return { success: false, message: "این شناسهٔ لینک در همین مجموعه استفاده شده است." };
    }
    throw error;
  }
}

export async function removeRestaurantMenu(slug: string, id: string, version: string) {
  const { restaurant } = await requireStaffFeatureAccess(slug, "menu");
  await assertRestaurantPlanFeature(prisma, restaurant.id, "menuSettings");
  const result = await prisma.restaurantMenu.deleteMany({ where: { restaurantId: restaurant.id, id, updatedAt: new Date(version) } });
  return result.count ? { success: true, message: "منو حذف شد." } : { success: false, message: "منو تغییر کرده است. صفحه را تازه کنید." };
}
