"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { saveDirectoryListing } from "@/lib/restaurant-directory";
import { requireRestaurantOwner } from "@/lib/tenant";

export async function saveRestaurantDirectory(slug: string, form: FormData) {
  const { restaurant } = await requireRestaurantOwner(slug);
  if (!form.has("isPublished") && form.get("operation") === "unpublish") {
    await prisma.restaurantDirectoryListing.updateMany({ where: { restaurantId: restaurant.id }, data: { isPublished: false } });
  } else {
    const saved = await saveDirectoryListing(restaurant.id, {
      city: form.get("city"), venueType: form.get("venueType"), imageUrl: form.get("imageUrl"), isPublished: form.has("isPublished"),
    });
    if (!saved) return { success: false, message: "شهر، نوع مجموعه و تصویر بارگذاری‌شده را بررسی کنید." };
  }
  revalidatePath("/restaurants");
  revalidatePath(`/dashboard/${restaurant.slug}/settings/directory`);
  return { success: true, message: "وضعیت فهرست عمومی ذخیره شد." };
}
