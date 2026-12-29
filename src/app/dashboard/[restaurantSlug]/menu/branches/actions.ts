"use server";
import { requireRestaurantOwner } from "@/lib/tenant";
import { syncBranchMenu } from "@/lib/branch-menu";
import { revalidatePath } from "next/cache";
import { AppError } from "@/lib/errors";
export async function syncMenu(form: FormData) {
  const { restaurant, user, isSuperAdmin } = await requireRestaurantOwner(String(form.get("restaurantSlug")));
  try {
    if (isSuperAdmin) throw Error();
    const result = await syncBranchMenu(user.id, restaurant.id, String(form.get("target")), {
      prices: form.has("prices"),
      names: form.has("names"),
      versions: form.getAll("versions"),
    });
    revalidatePath("/dashboard/" + result.slug + "/menu");
    revalidatePath("/m/" + result.slug + "/[menuSlug]", "page");
    return { success: true, message: result.count.toLocaleString("fa-IR") + " قلم در شعبهٔ مقصد به‌روز شد." };
  } catch (e) {
    return {
      success: false,
      message: e instanceof AppError ? e.message : "انتخاب‌ها، قیمت‌ها و آخرین نسخهٔ اقلام را بررسی کنید.",
    };
  }
}
