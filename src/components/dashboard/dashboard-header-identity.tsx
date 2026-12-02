"use client";

import { usePathname } from "next/navigation";
import type { RestaurantStatus } from "@prisma/client";
import { Store } from "lucide-react";

import { Badge } from "@/components/ui/badge";

type RestaurantIdentity = {
  name: string;
  slug: string;
  status: RestaurantStatus;
};

export function DashboardHeaderIdentity({
  restaurants,
}: {
  restaurants: RestaurantIdentity[];
}) {
  const pathname = usePathname();
  const activeRestaurant = restaurants.find(({ slug }) =>
    pathname.startsWith(`/dashboard/${slug}`),
  );

  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
        <Store className="size-4" />
      </span>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-semibold sm:text-base">
            {activeRestaurant?.name ?? "داشبورد رستوران"}
          </p>
          {activeRestaurant ? (
            <Badge variant={activeRestaurant.status === "ACTIVE" ? "default" : "outline"}>
              {activeRestaurant.status === "ACTIVE" ? "فعال" : "غیرفعال"}
            </Badge>
          ) : null}
        </div>
      </div>
    </div>
  );
}
