"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { RestaurantStatus, RestaurantUserRole } from "@prisma/client";
import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  BellRing,
  ClipboardList,
  CreditCard,
  FolderTree,
  LayoutDashboard,
  MonitorSmartphone,
  RotateCcw,
  Settings,
  Table2,
  UsersRound,
  UserRound,
  Utensils,
  Package,
  Clock,
  Truck,
  Menu,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { StaffPermission } from "@/lib/staff-permission-options";

type RestaurantOption = {
  name: string;
  slug: string;
  role: RestaurantUserRole;
  status: RestaurantStatus;
  permissions?: Record<StaffPermission, boolean>;
};

const restaurantNavigation: Array<{
  segment: string;
  label: string;
  icon: LucideIcon;
  ownerOnly?: boolean;
  permission?: StaffPermission;
}> = [
  { segment: "overview", label: "داشبورد", icon: LayoutDashboard },
  {
    segment: "analytics",
    label: "تحلیل عملکرد",
    icon: BarChart3,
    permission: "reports",
  },
  { segment: "menu", label: "منو", icon: Utensils, permission: "menu" },
  {
    segment: "categories",
    label: "دسته‌بندی‌ها",
    icon: FolderTree,
    permission: "menu",
  },
  { segment: "pos", label: "صندوق فروش", icon: MonitorSmartphone, permission: "pos" },
  { segment: "inventory", label: "موجودی و مواد اولیه", icon: Package, ownerOnly: true },
  { segment: "delivery", label: "پیگیری ارسال", icon: Truck, permission: "delivery" },
  { segment: "operations", label: "ساعات و ارسال", icon: Clock, ownerOnly: true },
  { segment: "orders", label: "سفارش‌ها", icon: ClipboardList },
  { segment: "customers", label: "مشتریان و باشگاه", icon: UsersRound, ownerOnly: true },
  { segment: "tables", label: "میزها", icon: Table2, permission: "tables" },
  { segment: "staff", label: "کارکنان و مجوزها", icon: UserRound, ownerOnly: true },
  { segment: "waiter-requests", label: "درخواست گارسون", icon: BellRing },
  {
    segment: "billing",
    label: "صورتحساب",
    icon: CreditCard,
    ownerOnly: true,
  },
  {
    segment: "payments",
    label: "بازیابی پرداخت",
    icon: RotateCcw,
    ownerOnly: true,
  },
  { segment: "settings", label: "تنظیمات", icon: Settings },

];

function SidebarLink({
  active,
  href,
  icon: Icon,
  label,
}: {
  active: boolean;
  href: string;
  icon: LucideIcon;
  label: string;
}) {
  return (
    <Link
      className={cn(
        "group relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-200",
        active
          ? "bg-primary/10 text-primary shadow-sm ring-1 ring-primary/10"
          : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
      )}
      href={href}
    >
      <span
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-lg transition-colors duration-200",
          active
            ? "bg-primary text-primary-foreground"
            : "bg-muted text-muted-foreground group-hover:bg-background group-hover:text-foreground",
        )}
      >
        <Icon className="size-4" />
      </span>
      <span>{label}</span>
      {active ? <span className="absolute inset-y-2 right-0 w-1 rounded-l-full bg-primary" /> : null}
    </Link>
  );
}

export function DashboardSidebar({
  restaurants,
}: {
  restaurants: RestaurantOption[];
}) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const activeRestaurant = restaurants.find(({ slug }) =>
    pathname === `/dashboard/${slug}` || pathname.startsWith(`/dashboard/${slug}/`),
  );
  const basePath = activeRestaurant
    ? `/dashboard/${activeRestaurant.slug}`
    : null;

  return (
    <aside className="right-0 flex w-full shrink-0 flex-col border-b bg-card p-4 md:sticky md:top-3 md:h-[calc(100vh-1.5rem)] md:w-[17.5rem] md:overflow-y-auto md:rounded-2xl md:border md:shadow-lg md:shadow-black/5">
      <div className="flex items-center justify-between gap-3 md:block">
      <Link className="flex items-center gap-3 px-2 py-2" href="/dashboard">
        <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground shadow-md shadow-primary/20">
          <Utensils className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold tracking-tight">میزینو</p>
          <p className="text-xs text-muted-foreground">مدیریت رستوران</p>
        </div>
      </Link>
      <button type="button" className="grid size-12 shrink-0 cursor-pointer place-items-center rounded-xl border text-foreground focus-visible:outline-2 focus-visible:outline-ring md:hidden" aria-label={mobileMenuOpen ? "بستن منوی مدیریت" : "باز کردن منوی مدیریت"} aria-expanded={mobileMenuOpen} aria-controls="restaurant-dashboard-navigation" onClick={() => setMobileMenuOpen(open => !open)}>{mobileMenuOpen ? <X aria-hidden="true" className="size-5" /> : <Menu aria-hidden="true" className="size-5" />}</button>
      </div>

      <nav id="restaurant-dashboard-navigation" className={cn("mt-6 gap-1.5 border-t pt-5", mobileMenuOpen ? "grid" : "hidden md:grid")} onClick={event => { if ((event.target as HTMLElement).closest("a")) setMobileMenuOpen(false); }}>
        {basePath ? (
          restaurantNavigation
            .filter(
              (item) =>
                (!item.ownerOnly || activeRestaurant?.role === "RESTAURANT_OWNER") &&
                (!item.permission || activeRestaurant?.permissions?.[item.permission] !== false ||
                  (item.permission === "pos" && activeRestaurant?.permissions?.payments === true)),
            )
            .map((item) => {
            const href = `${basePath}/${item.segment}`;
            return (
              <SidebarLink
                active={pathname === href || pathname.startsWith(`${href}/`)}
                href={href}
                icon={item.icon}
                key={item.segment}
                label={item.label}
              />
            );
            })
        ) : (
          <SidebarLink
            active={pathname === "/dashboard"}
            href="/dashboard"
            icon={LayoutDashboard}
            label="داشبورد"
          />
        )}
        <div className="my-2 h-px bg-border" />
        <SidebarLink
          active={pathname === "/dashboard/profile"}
          href="/dashboard/profile"
          icon={UserRound}
          label="پروفایل من"
        />
      </nav>
    </aside>
  );
}
