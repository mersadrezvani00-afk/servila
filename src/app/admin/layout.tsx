import { redirect } from "next/navigation";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

import { signOut } from "@/auth";
import { AdminAlertIndicator } from "@/components/admin/admin-alert-indicator";
import { AdminShellControls } from "@/components/admin/admin-shell-controls";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { NotificationBell } from "@/components/admin/notification-bell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getPersistentAlertSnapshot } from "@/lib/operations-observability";
import { formatDisplayLabel } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireSuperAdmin, requireUser } from "@/lib/tenant";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  await requireSuperAdmin();
  const alertSnapshot = await getPersistentAlertSnapshot();
  const notifications = await prisma.notification.findMany({
    where: {
      OR: [{ roleTarget: "SUPER_ADMIN" }, { userId: user.id }],
    },
    orderBy: { createdAt: "desc" },
    take: 6,
  });
  const [restaurants, users] = await Promise.all([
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
      href: `/admin/restaurants/${restaurant.id}`,
      id: restaurant.id,
      kind: "restaurant" as const,
      label: restaurant.name,
      meta: `/${restaurant.slug}`,
    })),
    ...users.map((entry) => ({
      href: `/admin/users?q=${encodeURIComponent(entry.email)}`,
      id: entry.id,
      kind: "user" as const,
      label: entry.name ?? entry.email,
      meta: entry.email,
    })),
  ];

  if (user.role !== "SUPER_ADMIN") redirect("/dashboard");

  async function logoutAction() {
    "use server";
    await signOut({ redirectTo: "/sign-in" });
  }

  return (
    <div
      className="admin-panel-scope internal-panel-scope min-h-screen bg-muted p-2 font-sans md:flex md:flex-row md:items-start md:gap-2"
      dir="rtl"
    >
      <AdminSidebar logoutAction={logoutAction} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-background shadow-sm">
        <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur-xl">
          <div className="mx-auto flex h-[72px] w-full max-w-[1400px] items-center justify-between gap-4 px-4 md:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary">
                <ShieldCheck className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold tracking-tight">Admin Operating System</p>
                <p className="mt-0.5 hidden text-xs text-muted-foreground sm:block">کنترل عملیات و سلامت پلتفرم</p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <AdminShellControls searchItems={searchItems} />
              <AdminAlertIndicator
                criticalCount={alertSnapshot.openCriticalCount}
                openCount={alertSnapshot.openCount}
              />
              <NotificationBell notifications={notifications} />
              <details className="group relative">
                <summary className="list-none">
                  <button
                    className="grid size-9 place-items-center rounded-xl bg-foreground text-xs font-semibold text-background"
                    type="button"
                  >
                    {(user.name ?? user.email ?? "A").slice(0, 1).toUpperCase()}
                  </button>
                </summary>
                <div className="absolute left-0 z-50 mt-2 w-64 rounded-xl border bg-card p-2 shadow-xl">
                  <div className="border-b px-3 py-3">
                    <p className="truncate text-sm font-semibold">{user.name ?? "مدیر سیستم"}</p>
                    <p className="mt-1 truncate text-xs text-muted-foreground" dir="ltr">{user.email ?? "—"}</p>
                    <Badge className="mt-2" variant="outline">{formatDisplayLabel(user.role)}</Badge>
                  </div>
                  <Button asChild className="mt-2 w-full justify-start" size="sm" variant="ghost">
                    <Link href="/admin/profile">پروفایل و امنیت</Link>
                  </Button>
                </div>
              </details>
            </div>
          </div>
        </header>
        <main className="mx-auto flex w-full max-w-[1400px] flex-1 overflow-y-auto px-4 py-8 text-right md:px-6 lg:px-8 lg:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}
