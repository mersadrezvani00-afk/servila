"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import type { ActionResult } from "@/lib/action-result";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { RESTAURANT_OWNER_ROLES, requireRestaurantAccess } from "@/lib/tenant";

const schema = z.object({
  restaurantSlug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i),
  takeawayEnabled: z.boolean(),
  deliveryEnabled: z.boolean(),
});

export async function saveFulfillmentSettings(formData: FormData): Promise<ActionResult> {
  const parsed = schema.safeParse({
    restaurantSlug: formData.get("restaurantSlug"),
    takeawayEnabled: formData.get("takeawayEnabled") === "on",
    deliveryEnabled: formData.get("deliveryEnabled") === "on",
  });
  if (!parsed.success) {
    return { success: false, message: "تنظیمات نوع تحویل معتبر نیست.", errorCode: "INVALID_INPUT" };
  }

  const access = await requireRestaurantAccess(parsed.data.restaurantSlug, RESTAURANT_OWNER_ROLES);
  try {
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "ordering");
    await prisma.$transaction(async (tx) => {
      await tx.restaurant.update({
        where: { id: access.restaurant.id },
        data: {
          takeawayEnabled: parsed.data.takeawayEnabled,
          deliveryEnabled: parsed.data.deliveryEnabled,
        },
      });
      await tx.auditLog.create({
        data: {
          restaurantId: access.restaurant.id,
          actorUserId: access.user.id,
          action: "restaurant.fulfillment_settings_updated",
          entityType: "Restaurant",
          entityId: access.restaurant.id,
          metadata: {
            takeawayEnabled: parsed.data.takeawayEnabled,
            deliveryEnabled: parsed.data.deliveryEnabled,
          },
        },
      });
    });
    revalidatePath(`/dashboard/${parsed.data.restaurantSlug}/settings`);
    revalidatePath(`/dashboard/${parsed.data.restaurantSlug}/pos`);
    revalidatePath(`/m/${parsed.data.restaurantSlug}/main`);
    return { success: true, message: "روش‌های تحویل سفارش ذخیره شد." };
  } catch (error) {
    console.error("[save-fulfillment-settings]", error);
    return { success: false, message: "ذخیرهٔ تنظیمات انجام نشد.", errorCode: "UNEXPECTED_ERROR" };
  }
}
