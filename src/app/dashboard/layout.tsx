import { auth, signOut } from "@/auth";
import { RestaurantWorkspace } from "@/components/dashboard/dashboard-sidebar";
import { RestaurantStaffPermissions } from "@/components/dashboard/staff-permission-context";
import { endAdminRestaurantWorkspace, getAdminRestaurantWorkspace } from "@/lib/admin/restaurant-workspace";
import { prisma } from "@/lib/prisma";
import { staffPermissions } from "@/lib/staff-permission-options";
import { requireUser } from "@/lib/tenant";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const workspace = user.role === "SUPER_ADMIN" ? await getAdminRestaurantWorkspace(user.id, user.adminSessionId, user.sessionVersion) : null;
  const assignments = user.role === "SUPER_ADMIN" ? [] : await prisma.restaurantUser.findMany({
    where: { userId: user.id, isActive: true, restaurant: { status: "ACTIVE" } },
    orderBy: { createdAt: "asc" },
    select: { role: true, permissions: true, restaurant: { select: { name: true, slug: true, status: true } } },
  });
  const restaurants = workspace
    ? [{ ...workspace.restaurant, role: "RESTAURANT_OWNER" as const, permissions: staffPermissions("RESTAURANT_OWNER", null) }]
    : assignments.map(({ restaurant, role, permissions }) => ({
      ...restaurant, role, permissions: staffPermissions(role, permissions),
    }));

  async function logout() {
    "use server";
    const session = await auth();
    if (session?.user?.role === "SUPER_ADMIN") await endAdminRestaurantWorkspace(session.user.id);
    await signOut({ redirectTo: "/" });
  }

  return (
    <RestaurantWorkspace accountName={user.name || user.email || "حساب کاربری"} adminWorkspace={Boolean(workspace)} logout={logout} restaurants={restaurants}>
      <RestaurantStaffPermissions restaurants={restaurants}>{children}</RestaurantStaffPermissions>
    </RestaurantWorkspace>
  );
}
