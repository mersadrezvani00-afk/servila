"use server";

import { revalidatePath } from "next/cache";
import { createLaunchRequest, readLaunchRequest } from "@/lib/restaurant-launch-requests";
import { requireRestaurantAccess, RESTAURANT_OWNER_ROLES } from "@/lib/tenant";

export async function submitLaunchRequest(restaurantSlug: string, form: FormData) {
  const access = await requireRestaurantAccess(restaurantSlug, RESTAURANT_OWNER_ROLES);
  const result = await readLaunchRequest(form);
  if ("error" in result) return { success: false, message: result.error };
  const created = await createLaunchRequest(access.restaurant.id, access.user.id, result.data);
  revalidatePath(`/dashboard/${access.restaurant.slug}/launch-request`);
  revalidatePath("/admin/launch-requests");
  return created
    ? { success: true, message: "درخواست راه‌اندازی ثبت شد." }
    : { success: false, message: "این رستوران یک درخواست باز دارد." };
}
