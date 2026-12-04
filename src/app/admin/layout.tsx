import { auth, signOut } from "@/auth";
import { AdminShellControls } from "@/components/admin/admin-shell-controls";
import { AdminBreadcrumb, AdminSidebar } from "@/components/admin/admin-sidebar";
import { NotificationBell } from "@/components/admin/notification-bell";
import { WorkspaceAccount, WorkspaceShell } from "@/components/dashboard/workspace-shell";
import { endAdminRestaurantWorkspace } from "@/lib/admin/restaurant-workspace";
import { getPersistentAlertSnapshot } from "@/lib/operations-observability";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/tenant";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireSuperAdmin();
  const [alertSnapshot, notifications, restaurants, users] = await Promise.all([
    getPersistentAlertSnapshot(),
    prisma.notification.findMany({
      where: { OR: [{ roleTarget: "SUPER_ADMIN" }, { userId: user.id }] },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    prisma.restaurant.findMany({
      orderBy: { updatedAt: "desc" },
      select: { id: true, name: true, slug: true },
      take: 30,
    }),
    prisma.user.findMany({
      orderBy: { updatedAt: "desc" },
      select: { id: true, name: true, email: true },
      take: 30,
    }),
  ]);

  const searchItems = [
    ...restaurants.map((restaurant) => ({
      href: "/admin/restaurants/" + restaurant.id,
      id: restaurant.id,
      kind: "restaurant" as const,
      label: restaurant.name,
      meta: "/" + restaurant.slug,
    })),
    ...users.map((entry) => ({
      href: "/admin/users?q=" + encodeURIComponent(entry.email),
      id: entry.id,
      kind: "user" as const,
      label: entry.name ?? entry.email,
      meta: entry.email,
    })),
  ];

  async function logout() {
    "use server";
    const session = await auth();
    if (session?.user?.role === "SUPER_ADMIN") await endAdminRestaurantWorkspace(session.user.id);
    await signOut({ redirectTo: "/sign-in" });
  }

  return (
    <WorkspaceShell
      account={<WorkspaceAccount logout={logout} name={user.name || user.email || "مدیر سرویلا"} profileHref="/admin/profile" role="ادمین پلتفرم" />}
      breadcrumb={<AdminBreadcrumb />}
      className="admin-panel-scope"
      notifications={<NotificationBell notifications={notifications} />}
      search={<AdminShellControls searchItems={searchItems} />}
      sidebar={<AdminSidebar criticalAlerts={alertSnapshot.openCriticalCount} openAlerts={alertSnapshot.openCount} />}
    >
      {children}
    </WorkspaceShell>
  );
}
