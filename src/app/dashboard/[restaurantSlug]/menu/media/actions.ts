"use server";

import { itemGallerySlots } from "@/lib/menu-media";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { isRestaurantImage } from "@/lib/public-content-input";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";

export async function saveItemGallery(slug: string, itemId: string, expectedGallery: string[], expectedCover: string | null, form: FormData) {
  const { restaurant } = await requireStaffFeatureAccess(slug, "menu");
  await assertRestaurantPlanFeature(prisma, restaurant.id, "menuSettings");
  const photos = Array.from({ length: itemGallerySlots }, (_, index) => ({
    index,
    url: String(form.get(`gallery-${index}`) ?? ""),
    position: Number(form.get(`position-${index}`)),
  })).filter(photo => photo.url);
  if (photos.some(photo => !isRestaurantImage(photo.url, restaurant.id) || !Number.isInteger(photo.position) || photo.position < 1 || photo.position > itemGallerySlots)) {
    return { success: false, message: "تصویر و ترتیب عکس‌ها را بررسی کنید." };
  }
  if (new Set(photos.map(photo => photo.position)).size !== photos.length) {
    return { success: false, message: "برای هر عکس یک ترتیب متفاوت انتخاب کنید." };
  }
  const primaryChoice = form.get("primaryPhoto");
  const primary = photos.find(photo => String(photo.index) === primaryChoice);
  if (primaryChoice !== "keep" && !primary) return { success: false, message: "عکس اصلی را از عکس‌های بارگذاری‌شده انتخاب کنید." };

  const result = await prisma.menuItem.updateMany({
    where: { id: itemId, restaurantId: restaurant.id, imageUrl: expectedCover, galleryImageUrls: { equals: expectedGallery } },
    data: { galleryImageUrls: photos.sort((left, right) => left.position - right.position).map(photo => photo.url), ...(primary ? { imageUrl: primary.url } : {}) },
  });
  return result.count ? { success: true, message: "گالری ذخیره شد." } : { success: false, message: "تصاویر آیتم تغییر کرده‌اند. صفحه را تازه کنید." };
}
