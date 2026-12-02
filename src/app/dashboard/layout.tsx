import { Bell, LogOut, UserRound } from "lucide-react";
import Link from "next/link";

import { signOut } from "@/auth";
import { DashboardHeaderIdentity } from "@/components/dashboard/dashboard-header-identity";
import { DashboardSidebar } from "@/components/dashboard/dashboard-sidebar";
import { RestaurantSwitcher } from "@/components/dashboard/restaurant-switcher";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/tenant";
import { staffPermissions } from "@/lib/staff-permission-options";
import { RestaurantStaffPermissions } from "@/components/dashboard/staff-permission-context";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const assignments =
    user.role === "SUPER_ADMIN"
      ? []
      : await prisma.restaurantUser.findMany({
          where: {
            userId: user.id,
            isActive: true,
            restaurant: { status: "ACTIVE" },
          },
          orderBy: { createdAt: "asc" },
          select: {
            role: true,
            permissions: true,
            restaurant: {
              select: {
                name: true,
                slug: true,
                status: true,
              },
            },
          },
        });
  const restaurantOptions = assignments.map(({ restaurant, role, permissions }) => ({
    ...restaurant,
    role,
    permissions: staffPermissions(role, permissions),
  }));

  return (
    <div
      className="internal-panel-scope restaurant-dashboard-scope min-h-screen bg-muted p-3 font-sans md:flex md:flex-row md:gap-3"
      dir="rtl"
    >
      <DashboardSidebar restaurants={restaurantOptions} />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-background shadow-lg shadow-black/5">
        <header className="sticky top-0 z-30 border-b border-border/60 bg-background/90 backdrop-blur-xl">
          <div className="mx-auto flex h-16 w-full max-w-[1500px] items-center justify-between gap-4 px-5 md:px-8">
            <DashboardHeaderIdentity restaurants={restaurantOptions} />
            <div className="flex items-center gap-3">
              {restaurantOptions.length > 1 ? (
                <RestaurantSwitcher restaurants={restaurantOptions} />
              ) : null}
              <details className="group relative">
                <summary className="list-none">
                  <Button aria-label="اعلان‌ها" size="icon" type="button" variant="ghost">
                    <Bell className="size-4" />
                  </Button>
                </summary>
                <div className="absolute left-0 z-50 mt-2 w-64 rounded-xl border bg-background p-4 text-sm shadow-xl">
                  <p className="font-semibold">اعلان‌ها</p>
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">
                    اعلان جدیدی برای این حساب وجود ندارد.
                  </p>
                </div>
              </details>
              <Link className="hidden items-center gap-2 border-r pr-3 sm:flex" href="/dashboard/profile">
                <span className="grid size-8 place-items-center rounded-full bg-muted text-muted-foreground">
                  <UserRound className="size-4" />
                </span>
                <span className="max-w-40 truncate text-sm font-medium">{user.name ?? user.email}</span>
              </Link>
              <form
                action={async () => {
                  "use server";
                  await signOut({ redirectTo: "/" });
                }}
              >
                <Button aria-label="خروج" size="icon" title="خروج" type="submit" variant="ghost">
                  <LogOut className="size-4" />
                </Button>
              </form>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1500px] flex-1 overflow-y-auto px-5 py-8 text-right md:px-8 lg:py-10">
          <RestaurantStaffPermissions restaurants={restaurantOptions}>{children}</RestaurantStaffPermissions>
        </main>
      </div>
    </div>
  );
}
