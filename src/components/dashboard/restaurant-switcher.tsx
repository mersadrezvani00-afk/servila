"use client";

import type { RestaurantStatus, RestaurantUserRole } from "@prisma/client";
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";

import { setActiveRestaurant } from "@/app/dashboard/active-restaurant-action";
import { useToast } from "@/components/ui/toast-provider";

type RestaurantOption = {
  name: string;
  slug: string;
  role: RestaurantUserRole;
  status?: RestaurantStatus;
};

export function RestaurantSwitcher({
  activeSlug,
  restaurants,
}: {
  activeSlug?: string;
  restaurants: RestaurantOption[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const toast = useToast();

  function switchRestaurant(slug: string) {
    startTransition(async () => {
      try {
        const restaurant = await setActiveRestaurant(slug);
        if (!restaurant.success || !restaurant.data) {
          toast.error(restaurant.message);
          return;
        }
        toast.success(restaurant.message);

        if (restaurant.data.restaurantRole === "STAFF" || restaurant.data.restaurantRole === "KITCHEN_STAFF") {
          router.push(`/kitchen/${slug}`);
          return;
        }

        const currentSection = pathname.match(/^\/dashboard\/[^/]+\/([^/?#]+)/)?.[1];
        router.push(`/dashboard/${slug}/${currentSection ?? "overview"}`);
      } catch (error) {
        console.error("[restaurant-switcher]", error);
        toast.error("تغییر رستوران انجام نشد.");
      }
    });
  }

  return (
    <select aria-label="تغییر رستوران" disabled={isPending} onChange={(event) => switchRestaurant(event.target.value)} value={activeSlug ?? ""}>
      {!activeSlug ? <option value="" disabled>انتخاب رستوران</option> : null}
      {restaurants.map((restaurant) => <option key={restaurant.slug} value={restaurant.slug}>{restaurant.name}</option>)}
    </select>
  );
}
