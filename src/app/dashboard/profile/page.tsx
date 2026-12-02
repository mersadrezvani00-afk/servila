import { ProfileContent } from "@/components/profile/profile-content";
import { formatDisplayLabel } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/tenant";

export default async function DashboardProfilePage() {
  const sessionUser = await requireUser();
  const user = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: {
      email: true,
      name: true,
      role: true,
      restaurantUsers: {
        where: { isActive: true, restaurant: { status: "ACTIVE" } },
        orderBy: { createdAt: "asc" },
        select: {
          role: true,
          restaurant: { select: { name: true } },
        },
      },
    },
  });

  if (!user) return null;

  return (
    <ProfileContent
      access={user.restaurantUsers.map((membership) => ({
        restaurantName: membership.restaurant.name,
        roleLabel: formatDisplayLabel(membership.role),
      }))}
      email={user.email}
      name={user.name ?? "کاربر میزینو"}
      roleLabel={formatDisplayLabel(user.role)}
    />
  );
}
