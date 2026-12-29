"use server";
import { requireRestaurantOwner } from "@/lib/tenant";
import { channelOrder } from "@/lib/channel-order";
import { createPosOrder } from "@/lib/restaurant-pos-actions";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";

export async function importOrder(slug: string, form: FormData) {
  const access = await requireRestaurantOwner(slug);
  if (access.isSuperAdmin) return { success: false, message: "فقط مالک می‌تواند وارد کند." };
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
  const raw = String(form.get("csv") ?? "");
  const checked =
    raw.length <= 16384 &&
    form.get("confirmed") === "yes" &&
    (await channelOrder(access.restaurant.id, slug, String(form.get("channel")), String(form.get("reference")), raw));
  if (!checked)
    return { success: false, message: "قیمت یا شناسهٔ آیتم با منو یکسان نیست یا قالب فایل و تأیید نامعتبر است." };
  return createPosOrder(checked.form, access, undefined, checked.fingerprint);
}
