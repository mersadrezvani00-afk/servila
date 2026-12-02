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
  restaurants,
}: {
  restaurants: RestaurantOption[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const toast = useToast();
  const activeSlug = restaurants.find(({ slug }) =>
    pathname.startsWith(`/dashboard/${slug}`),
  )?.slug;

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
        toast.error("Unexpected error occurred");
      }
    });
  }

  return (
    <label className="hidden md:block">
      <span className="sr-only">رستوران فعال</span>
      <select
        aria-label="تغییر رستوران"
        className="h-9 max-w-44 rounded-lg border border-input bg-background px-3 text-sm font-medium text-foreground outline-none focus:ring-2 focus:ring-ring"
        disabled={isPending}
        onChange={(event) => switchRestaurant(event.target.value)}
        value={activeSlug ?? restaurants[0]?.slug}
      >
        {restaurants.map((restaurant) => (
          <option key={restaurant.slug} value={restaurant.slug}>
            {restaurant.name}
          </option>
        ))}
      </select>
    </label>
  );
}
