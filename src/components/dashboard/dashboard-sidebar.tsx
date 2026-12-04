"use client";

import type { RestaurantStatus, RestaurantUserRole } from "@prisma/client";
import { ArrowUpLeft, BarChart3, BellRing, ChevronsUpDown, ClipboardList, Clock, CreditCard, FolderTree, LayoutDashboard, MonitorSmartphone, Package, RotateCcw, Settings, Store, Table2, Truck, UserRound, UsersRound, Utensils, type LucideIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { toLatinDigits } from "@/lib/mobile-phone";
import { buildPublicOrderPath } from "@/lib/public-order";
import type { StaffPermission } from "@/lib/staff-permission-options";
import { LeaveRestaurantWorkspaceButton } from "./leave-restaurant-workspace-button";
import { RestaurantSwitcher } from "./restaurant-switcher";
import { WorkspaceSearch } from "./workspace-search";
import { WorkspaceAccount, WorkspaceNotifications, WorkspaceShell } from "./workspace-shell";
import { WorkspaceBreadcrumb, WorkspaceIdentity, WorkspaceSidebar, workspaceActiveLink, type WorkspaceLink } from "./workspace-sidebar";

type RestaurantOption = {
  name: string;
  slug: string;
  role: RestaurantUserRole;
  status: RestaurantStatus;
  permissions?: Record<StaffPermission, boolean>;
};

type Section = { segment: string; label: string; icon: LucideIcon; ownerOnly?: boolean; permission?: StaffPermission };

const mainSections: Section[] = [
  { segment: "overview", label: "داشبورد", icon: LayoutDashboard, ownerOnly: true },
  { segment: "orders", label: "سفارش‌ها", icon: ClipboardList },
  { segment: "menu", label: "مدیریت منو", icon: Utensils, permission: "menu" },
  { segment: "tables", label: "میزها و کد QR", icon: Table2, permission: "tables" },
  { segment: "analytics", label: "گزارش فروش", icon: BarChart3, permission: "reports" },
];
const operations: Section[] = [
  { segment: "pos", label: "صندوق فروش", icon: MonitorSmartphone, permission: "pos" },
  { segment: "inventory", label: "موجودی", icon: Package, ownerOnly: true },
  { segment: "settings", label: "تنظیمات", icon: Settings },
];
const moreSections: Section[] = [
  { segment: "categories", label: "دسته‌بندی‌ها", icon: FolderTree, permission: "menu" },
  { segment: "delivery", label: "پیگیری ارسال", icon: Truck, permission: "delivery" },
  { segment: "operations", label: "ساعات و ارسال", icon: Clock, ownerOnly: true },
  { segment: "customers", label: "مشتریان و باشگاه", icon: UsersRound, ownerOnly: true },
  { segment: "staff", label: "کارکنان و مجوزها", icon: UserRound, ownerOnly: true },
  { segment: "waiter-requests", label: "درخواست گارسون", icon: BellRing },
  { segment: "billing", label: "صورتحساب", icon: CreditCard, ownerOnly: true },
  { segment: "payments", label: "بازیابی پرداخت", icon: RotateCcw, ownerOnly: true },
];
const dashboard = { href: "/dashboard", label: "داشبورد", exact: true, icon: <LayoutDashboard aria-hidden="true" size={19} /> };
const profile = { href: "/dashboard/profile", label: "پروفایل من", icon: <UserRound aria-hidden="true" size={19} /> };

function restaurantLinks(restaurant: RestaurantOption, sections: Section[]): WorkspaceLink[] {
  return sections.filter(({ ownerOnly, permission }) =>
    (!ownerOnly || restaurant.role === "RESTAURANT_OWNER") &&
    (!permission || restaurant.permissions?.[permission] !== false || (permission === "pos" && restaurant.permissions?.payments === true)),
  ).map(({ segment, label, icon: Icon }) => ({
    href: "/dashboard/" + restaurant.slug + "/" + segment, label, icon: <Icon aria-hidden="true" size={19} />,
  }));
}

export function RestaurantWorkspace({ restaurants, accountName, logout, adminWorkspace, children }: {
  restaurants: RestaurantOption[];
  accountName: string;
  logout: () => Promise<void>;
  adminWorkspace?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const active = restaurants.find(({ slug }) => pathname === "/dashboard/" + slug || pathname.startsWith("/dashboard/" + slug + "/"));
  const currentRestaurant = active ?? (restaurants.length === 1 ? restaurants[0] : undefined);
  const primary = active ? restaurantLinks(active, mainSections) : [dashboard];
  const secondary = active ? restaurantLinks(active, operations) : [];
  const more = active ? restaurantLinks(active, moreSections) : [];
  const isOwner = currentRestaurant?.role === "RESTAURANT_OWNER";
  const role = adminWorkspace ? "ادمین پلتفرم" : isOwner ? "صاحب رستوران" : currentRestaurant?.role === "KITCHEN_STAFF" ? "آشپزخانه" : active ? "کارمند رستوران" : "حساب کاربری";
  const canSearchMenu = active && active.permissions?.menu !== false;
  const baseHref = active ? "/dashboard/" + active.slug : null;
  const current = workspaceActiveLink(pathname, [...primary, ...secondary, ...more, profile]);
  const homeHref = isOwner && baseHref ? baseHref + "/overview" : "/dashboard";
  const groups = [{ label: "مدیریت", links: primary }, { label: "عملیات رستوران", links: secondary }];
  const footer = active && isOwner ? {
    href: buildPublicOrderPath(active.slug), label: "دیدن منوی عمومی", icon: <ArrowUpLeft aria-hidden="true" size={19} />,
  } : profile;

  return (
    <WorkspaceShell
      account={<WorkspaceAccount logout={logout} name={accountName} profileHref={profile.href} role={role} />}
      breadcrumb={<WorkspaceBreadcrumb current={current?.label ?? "داشبورد"} scope="مدیریت رستوران" />}
      className="restaurant-dashboard-scope"
      notifications={<WorkspaceNotifications><p className="px-3 py-2 text-sm text-muted-foreground">اعلان جدیدی برای این حساب وجود ندارد.</p></WorkspaceNotifications>}
      search={baseHref ? (
        <WorkspaceSearch label={canSearchMenu ? "جست‌وجوی سفارش یا آیتم منو" : "جست‌وجوی سفارش"} resultsFor={(query) => [{
          label: query ? "جست‌وجو در" : "دسترسی سریع",
          items: [
            { href: baseHref + "/orders" + (query ? "?search=" + encodeURIComponent(toLatinDigits(query)) : ""), key: "orders", label: "سفارش‌ها", meta: "با شمارهٔ سفارش یا نام میز", icon: <ClipboardList aria-hidden="true" size={17} /> },
            ...(canSearchMenu ? [{ href: baseHref + "/menu" + (query ? "?search=" + encodeURIComponent(query) : ""), key: "menu", label: "آیتم‌های منو", meta: "با نام غذا یا نوشیدنی", icon: <Utensils aria-hidden="true" size={17} /> }] : []),
          ],
        }]} />
      ) : null}
      sidebar={<WorkspaceSidebar
        footer={footer}
        groups={groups}
        homeHref={homeHref}
        identity={<>
          <WorkspaceIdentity icon={<Store aria-hidden="true" size={18} />} note={currentRestaurant ? "رستوران فعال" : undefined} title={currentRestaurant?.name ?? "مدیریت رستوران"}>
            {restaurants.length > 1 ? <><ChevronsUpDown aria-hidden="true" size={15} /><RestaurantSwitcher activeSlug={active?.slug} restaurants={restaurants} /></> : null}
          </WorkspaceIdentity>
          {adminWorkspace ? <LeaveRestaurantWorkspaceButton className="mt-2" /> : null}
        </>}
        more={more}
      />}
    >
      {children}
    </WorkspaceShell>
  );
}
