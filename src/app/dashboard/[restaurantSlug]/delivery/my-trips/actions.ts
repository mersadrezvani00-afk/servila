"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { advanceOwnCourierTrip, recordCourierPosition, type CourierPoint } from "@/lib/courier-tracking";
import { AppError } from "@/lib/errors";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { requireRestaurantAccess } from "@/lib/tenant";

export async function advanceCourierTrip(slug: string, orderId: string, next: "OUT_FOR_DELIVERY" | "DELIVERED") {
  const access = await requireRestaurantAccess(slug, ["RESTAURANT_OWNER", "STAFF"]);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
  const input = z.object({ orderId: z.cuid(), next: z.enum(["OUT_FOR_DELIVERY", "DELIVERED"]) }).safeParse({ orderId, next });
  if (!input.success) return { success: false, message: "سفر معتبر نیست." };
  try {
    await advanceOwnCourierTrip(access.restaurant.id, input.data.orderId, access.user.id, input.data.next);
    revalidatePath(`/dashboard/${access.restaurant.slug}/delivery/my-trips`);
    revalidatePath(`/dashboard/${access.restaurant.slug}/delivery`);
    return { success: true, message: next === "DELIVERED" ? "تحویل ثبت شد." : "دریافت سفارش از رستوران ثبت شد." };
  } catch (error) {
    if (error instanceof AppError) return { success: false, message: error.message };
    throw error;
  }
}

export async function pushCourierPosition(slug: string, orderId: string, point: CourierPoint) {
  const access = await requireRestaurantAccess(slug, ["RESTAURANT_OWNER", "STAFF"]);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
  if (!z.cuid().safeParse(orderId).success) return { error: "سفر معتبر نیست.", closed: true };
  try { return { saved: await recordCourierPosition(access.restaurant.id, orderId, access.user.id, point) }; }
  catch (error) {
    if (error instanceof AppError) return { error: error.message, closed: error.status === 409 };
    throw error;
  }
}
