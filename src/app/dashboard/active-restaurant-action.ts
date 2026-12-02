"use server";

import { cookies } from "next/headers";
import { z } from "zod";

import { unstable_update } from "@/auth";
import { actionError, actionSuccess, type ActionResult } from "@/lib/action-result";
import type { RestaurantUserRole } from "@prisma/client";
import { RESTAURANT_STAFF_ROLES, requireRestaurantAccess } from "@/lib/tenant";

const restaurantSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export async function setActiveRestaurant(
  restaurantSlug: string,
): Promise<
  ActionResult<{
    restaurantSlug: string;
    restaurantRole: RestaurantUserRole | "SUPER_ADMIN";
  }>
> {
  const parsed = restaurantSlugSchema.safeParse(restaurantSlug);
  if (!parsed.success) {
    return actionError("رستوران انتخاب‌شده معتبر نیست.", "INVALID_INPUT");
  }
  const slug = parsed.data;
  const access = await requireRestaurantAccess(slug, RESTAURANT_STAFF_ROLES);
  const cookieStore = await cookies();

  cookieStore.set("mizino-active-restaurant-slug", access.restaurant.slug, {
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });

  await unstable_update({
    user: {
      activeRestaurantId: access.restaurant.id,
      restaurantSlug: access.restaurant.slug,
      restaurantRole: access.role === "SUPER_ADMIN" ? undefined : access.role,
    },
  });

  return actionSuccess("رستوران فعال تغییر کرد.", {
    restaurantSlug: access.restaurant.slug,
    restaurantRole: access.role,
  });
}
