"use server";

import { revalidatePath } from "next/cache";
import { advanceLaunchRequest } from "@/lib/restaurant-launch-requests";
import { requireSuperAdmin } from "@/lib/tenant";

export async function updateLaunchRequest(form: FormData) {
  const admin = await requireSuperAdmin();
  const changed = await advanceLaunchRequest(form, admin.id);
  revalidatePath("/admin/launch-requests");
  revalidatePath("/dashboard/[restaurantSlug]/launch-request", "page");
  return changed
    ? { success: true, message: "وضعیت درخواست به‌روزرسانی شد." }
    : { success: false, message: "وضعیت درخواست تغییر کرده یا مرحلهٔ انتخابی معتبر نیست." };
}
