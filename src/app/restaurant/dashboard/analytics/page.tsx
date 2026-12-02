import { notFound, redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/tenant";

export default async function RestaurantAnalyticsCompatibilityPage() {
  const user = await requireUser();

  if (user.role === "SUPER_ADMIN") {
    redirect("/admin");
  }

  const assignment = await prisma.restaurantUser.findFirst({
    where: {
      isActive: true,
      role: "RESTAURANT_OWNER",
      restaurant: { status: "ACTIVE" },
      userId: user.id,
    },
    orderBy: { createdAt: "asc" },
    select: {
      restaurant: {
        select: { slug: true },
      },
    },
  });

  if (!assignment) notFound();

  redirect(`/dashboard/${assignment.restaurant.slug}/analytics`);
}
