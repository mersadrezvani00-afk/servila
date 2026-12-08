"use server";

import { revalidatePath } from "next/cache";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner } from "@/lib/tenant";

export async function saveWalletPurchases(slug: string, form: FormData) {
  const { restaurant } = await requireRestaurantOwner(slug);
  const enabled = form.has("enabled");
  if (enabled) await assertRestaurantPlanFeature(prisma, restaurant.id, "payments");
  const row = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { customerAccountEnabled: true, currency: true } });
  if (enabled && (!row.customerAccountEnabled || !["TOMAN", "IRR"].includes(row.currency))) return { success: false, message: "حساب مشتری و واحد پول تومان یا ریال لازم است." };
  await prisma.restaurant.update({ where: { id: restaurant.id }, data: { walletPurchasesEnabled: enabled } });
  revalidatePath(`/dashboard/${restaurant.slug}/settings/wallet`);
  revalidatePath(`/m/${restaurant.slug}/wallet`);
  return { success: true, message: "تنظیم خرید اعتبار ذخیره شد." };
}
