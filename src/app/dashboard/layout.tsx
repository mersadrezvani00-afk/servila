import { signOut } from "@/auth";
import { RestaurantWorkspace } from "@/components/dashboard/dashboard-sidebar";
import { RestaurantStaffPermissions } from "@/components/dashboard/staff-permission-context";
import { prisma } from "@/lib/prisma";
import { staffPermissions } from "@/lib/staff-permission-options";
import { requireUser } from "@/lib/tenant";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const assignments = user.role === "SUPER_ADMIN" ? [] : await prisma.restaurantUser.findMany({
    where: { userId: user.id, isActive: true, restaurant: { status: "ACTIVE" } },
    orderBy: { createdAt: "asc" },
    select: { role: true, permissions: true, restaurant: { select: { name: true, slug: true, status: true } } },
  });
  const restaurants = assignments.map(({ restaurant, role, permissions }) => ({
    ...restaurant, role, permissions: staffPermissions(role, permissions),
  }));

  async function logout() {
    "use server";
    await signOut({ redirectTo: "/" });
  }

  return (
    <RestaurantWorkspace accountName={user.name || user.email || "حساب کاربری"} logout={logout} restaurants={restaurants}>
      <RestaurantStaffPermissions restaurants={restaurants}>{children}</RestaurantStaffPermissions>
    </RestaurantWorkspace>
  );
}
