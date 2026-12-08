"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { kioskSettingsSchema } from "@/lib/restaurant-kiosk";
import { requireRestaurantOwner } from "@/lib/tenant";

export async function saveKiosk(slug: string, kioskId: string | null, form: FormData) {
  const { restaurant } = await requireRestaurantOwner(slug);
  const parsed = kioskSettingsSchema.safeParse({
    name: form.get("name"), enabled: form.has("enabled"), idleSeconds: Number(form.get("idleSeconds")),
    allowCash: form.has("allowCash"), allowOnline: form.has("allowOnline"),
  });
  if (!parsed.success || (kioskId && !z.uuid().safeParse(kioskId).success)) return { success: false, message: "نام، زمان نشست و روش‌های پرداخت را بررسی کنید." };
  const count = await prisma.$transaction(async tx => {
    if (kioskId) return (await tx.restaurantKiosk.updateMany({ where: { id: kioskId, restaurantId: restaurant.id }, data: parsed.data })).count;
    await tx.$queryRaw`SELECT id FROM "Restaurant" WHERE id=${restaurant.id} FOR UPDATE`;
    if (await tx.restaurantKiosk.count({ where: { restaurantId: restaurant.id } }) >= 30) return 0;
    await tx.restaurantKiosk.create({ data: { restaurantId: restaurant.id, ...parsed.data } });
    return 1;
  });
  if (!count) return { success: false, message: "کیوسک پیدا نشد یا سقف ۳۰ دستگاه تکمیل شده است." };
  revalidatePath(`/dashboard/${restaurant.slug}/settings/kiosks`);
  return { success: true, message: "کیوسک ذخیره شد." };
}
