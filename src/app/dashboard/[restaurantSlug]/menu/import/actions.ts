"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import type { ActionResult } from "@/lib/action-result";
import { applyRestaurantMenuImport, menuImportErrorMessage, menuImportRowsSchema, previewRestaurantMenuImport, type MenuImportPreview, type MenuImportResult } from "@/lib/menu-import";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";

const slugSchema = z.string().max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export async function previewMenuImport(restaurantSlug: string, rowsJson: string): Promise<ActionResult<MenuImportPreview>> {
  const slug = slugSchema.safeParse(restaurantSlug);
  if (!slug.success || typeof rowsJson !== "string" || Buffer.byteLength(rowsJson, "utf8") > 750_000) return { success: false, message: "حجم یا ساختار فایل معتبر نیست." };
  const access = await requireStaffFeatureAccess(slug.data, "menu");
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "menuSettings");
  try {
    const parsed = menuImportRowsSchema.safeParse(JSON.parse(rowsJson));
    if (!parsed.success) return { success: false, message: "فایل باید یک ردیف عنوان و حداکثر ۲۵۰ ردیف دادهٔ معتبر داشته باشد." };
    const data = await previewRestaurantMenuImport(access, parsed.data);
    return { success: true, message: "پیش‌نمایش آماده است.", data };
  } catch (error) {
    return { success: false, message: menuImportErrorMessage(error) };
  }
}

export async function confirmMenuImport(restaurantSlug: string, batchId: string, confirmed: boolean): Promise<ActionResult<MenuImportResult>> {
  const input = z.object({ restaurantSlug: slugSchema, batchId: z.string().cuid(), confirmed: z.literal(true) }).safeParse({ restaurantSlug, batchId, confirmed });
  if (!input.success) return { success: false, message: "برای اعمال تغییرات، پیش‌نمایش را تأیید کنید." };
  const access = await requireStaffFeatureAccess(input.data.restaurantSlug, "menu");
  try {
    const data = await applyRestaurantMenuImport(access, input.data.batchId);
    const slug = access.restaurant.slug;
    revalidatePath(`/dashboard/${slug}/menu`);
    revalidatePath(`/dashboard/${slug}/categories`);
    revalidatePath(`/dashboard/${slug}/overview`);
    revalidatePath(`/m/${slug}/main`);
    return { success: true, message: data.alreadyApplied ? "این پیش‌نمایش قبلاً اعمال شده است." : "تغییرات منو ثبت شد.", data };
  } catch (error) {
    return { success: false, message: menuImportErrorMessage(error) };
  }
}
