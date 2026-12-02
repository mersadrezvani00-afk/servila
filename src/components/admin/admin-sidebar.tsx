"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BellRing,
  Bug,
  CreditCard,
  Layers3,
  MessageSquareText,
  Settings,
  ShieldCheck,
  Store,
  UserRound,
  Users,
  WalletCards,
} from "lucide-react";

import { AdminLogoutButton } from "@/components/admin/admin-logout-button";
import { cn } from "@/lib/utils";

const groups = [
  {
    label: "Overview",
    items: [{ href: "/admin", label: "مرکز فرمان", icon: Activity }],
  },
  {
    label: "Operations",
    items: [
      { href: "/admin/restaurants", label: "رستوران‌ها", icon: Store },
    ],
  },
  {
    label: "Finance",
    items: [
      { href: "/admin/payments", label: "پرداخت‌ها", icon: CreditCard },
      {
        href: "/admin/settings/payment",
        label: "تنظیمات درگاه",
        icon: WalletCards,
      },
      {
        href: "/admin/subscription-plans",
        label: "پلن‌ها و اشتراک",
        icon: Layers3,
      },
    ],
  },
  {
    label: "Users",
    items: [
      { href: "/admin/users", label: "کاربران و دسترسی", icon: Users },
      { href: "/admin/customers", label: "مشتریان رستوران‌ها", icon: UserRound },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/admin/alerts", label: "هشدارهای عملیاتی", icon: BellRing },
      { href: "/admin/health", label: "سلامت و پشتیبان", icon: Activity },
      { href: "/admin/errors", label: "خطاهای سیستم", icon: Bug },
      { href: "/admin/sms", label: "مرکز پیامک", icon: MessageSquareText },
      { href: "/admin/settings", label: "تنظیمات سیستم", icon: Settings },
      { href: "/admin/profile", label: "پروفایل من", icon: UserRound },
    ],
  },
];

export function AdminSidebar({
  logoutAction,
}: {
  logoutAction: () => Promise<void>;
}) {
  const pathname = usePathname();

  return (
    <aside className="flex w-full shrink-0 flex-col border-b bg-card p-4 md:sticky md:right-2 md:top-2 md:h-[calc(100vh-1rem)] md:w-[16.5rem] md:rounded-xl md:border md:shadow-sm">
      <div className="flex items-center gap-3 px-2 py-2">
        <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground">
          <ShieldCheck className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">ادمین میزینو</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Super Admin Workspace
          </p>
        </div>
      </div>

      <nav className="mt-6 grid gap-5 overflow-y-auto">
        {groups.map((group) => (
          <div className="grid gap-1" key={group.label}>
            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/75">
              {group.label}
            </p>
            {group.items.map((item) => {
              const active =
                item.href === "/admin" || item.href === "/admin/settings"
                  ? pathname === item.href
                  : pathname === item.href ||
                    pathname.startsWith(`${item.href}/`);
              const Icon = item.icon;

              return (
                <Link
                  className={cn(
                    "relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200",
                    active
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                  href={item.href}
                  key={item.href}
                >
                  {active ? (
                    <span className="absolute right-0 h-5 w-1 rounded-l-full bg-primary" />
                  ) : null}
                  <Icon
                    className={cn(
                      "size-4 shrink-0",
                      active && "text-primary",
                    )}
                  />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="mt-6 border-t px-1 pt-4 md:mt-auto">
        <span className="inline-flex items-center gap-2">
          <span className="size-1.5 rounded-full bg-primary" />
          <span className="text-[11px] text-muted-foreground">
            محیط مدیریت محافظت‌شده
          </span>
        </span>
        <form action={logoutAction} className="mt-3">
          <AdminLogoutButton />
        </form>
      </div>
    </aside>
  );
}
