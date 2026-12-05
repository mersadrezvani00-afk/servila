"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { endAdminRestaurantWorkspace, startAdminRestaurantWorkspace } from "@/lib/admin/restaurant-workspace";
import { requireRecentAdminVerification, requireSuperAdmin } from "@/lib/tenant";

const destinationSchema = z.discriminatedUnion("page", [
  z.object({ page: z.literal("overview") }),
  z.object({ page: z.literal("orders"), orderNumber: z.number().int() }),
  z.object({ page: z.literal("customers"), memberId: z.string().min(1).max(200) }),
]);

export async function openRestaurantWorkspace(restaurantId: string, destination: z.infer<typeof destinationSchema>) {
  const user = await requireRecentAdminVerification("/admin/restaurants");
  if (!user.adminSessionId) redirect("/sign-in");
  const id = z.string().min(1).max(200).parse(restaurantId);
  const target = destinationSchema.parse(destination);
  const restaurant = await startAdminRestaurantWorkspace(user.id, id, user.adminSessionId);

  if (!restaurant) {
    const flash = new URLSearchParams({ flashType: "error", flashMessage: "فضای کاری فقط برای رستوران فعال در دسترس است." });
    redirect(`/admin/restaurants?${flash}`);
  }

  const path = `/dashboard/${encodeURIComponent(restaurant.slug)}/${target.page}`;
  if (target.page === "orders") redirect(`${path}?${new URLSearchParams({ search: String(target.orderNumber) })}`);
  if (target.page === "customers") redirect(`${path}?${new URLSearchParams({ member: target.memberId })}`);
  redirect(path);
}

export async function leaveRestaurantWorkspace() {
  const user = await requireSuperAdmin();
  await endAdminRestaurantWorkspace(user.id);
  redirect("/admin/restaurants");
}
