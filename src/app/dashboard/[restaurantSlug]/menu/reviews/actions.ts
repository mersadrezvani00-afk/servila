"use server";

import { revalidatePath } from "next/cache";
import { setOrderReviewPublication } from "@/lib/order-reviews";
import { requireRestaurantOwner } from "@/lib/tenant";

export async function changeReviewPublication(slug: string, orderId: string, publish: boolean) {
  const { restaurant } = await requireRestaurantOwner(slug);
  await setOrderReviewPublication(restaurant.id, orderId, publish);
  revalidatePath(`/dashboard/${restaurant.slug}/menu/reviews`);
  revalidatePath(`/m/${restaurant.slug}/reviews`);
}
