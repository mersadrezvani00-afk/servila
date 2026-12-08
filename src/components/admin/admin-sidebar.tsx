"use client";

import { Activity, BellRing, Bug, Building2, CreditCard, Layers3, LayoutDashboard, MessageSquareText, Settings, Store, UserRound, UsersRound, WalletCards } from "lucide-react";
import { usePathname } from "next/navigation";

import { WorkspaceBreadcrumb, WorkspaceIdentity, WorkspaceSidebar, workspaceActiveLink, type WorkspaceGroup, type WorkspaceLink } from "@/components/dashboard/workspace-sidebar";
import { formatLocalizedNumber } from "@/lib/localization";

const profile = { href: "/admin/profile", label: "پروفایل من", icon: <UserRound aria-hidden="true" size={19} /> };
const more: WorkspaceLink[] = [
  { href: "/admin/launch-requests", label: "درخواست‌های راه‌اندازی", icon: <Store aria-hidden="true" size={19} /> },
  { href: "/admin/settings/payment", label: "تنظیمات درگاه", icon: <WalletCards aria-hidden="true" size={19} /> },
  { href: "/admin/customers", label: "مشتریان رستوران‌ها", icon: <UserRound aria-hidden="true" size={19} /> },
  { href: "/admin/errors", label: "خطاهای سیستم", icon: <Bug aria-hidden="true" size={19} /> },
  { href: "/admin/sms", label: "مرکز پیامک", icon: <MessageSquareText aria-hidden="true" size={19} /> },
];

function adminGroups(openAlerts = 0, criticalAlerts = 0): WorkspaceGroup[] {
  return [
    { label: "مدیریت", links: [
      { href: "/admin", label: "داشبورد", exact: true, icon: <LayoutDashboard aria-hidden="true" size={19} /> },
      { href: "/admin/restaurants", label: "رستوران‌ها", icon: <Store aria-hidden="true" size={19} /> },
      { href: "/admin/payments", label: "پرداخت‌ها", icon: <CreditCard aria-hidden="true" size={19} /> },
      { href: "/admin/subscription-plans", label: "پلن‌ها و اشتراک‌ها", icon: <Layers3 aria-hidden="true" size={19} /> },
      { href: "/admin/users", label: "کاربران و دسترسی", icon: <UsersRound aria-hidden="true" size={19} /> },
    ] },
    { label: "پلتفرم", links: [
      { href: "/admin/health", label: "سلامت سرویس‌ها", icon: <Activity aria-hidden="true" size={19} /> },
      { href: "/admin/alerts", label: "هشدارها", detail: openAlerts ? <span className={criticalAlerts ? "text-destructive" : undefined} title={formatLocalizedNumber(criticalAlerts) + " هشدار بحرانی"}>{formatLocalizedNumber(openAlerts)}</span> : undefined, icon: <BellRing aria-hidden="true" size={19} /> },
      { href: "/admin/settings", label: "تنظیمات", icon: <Settings aria-hidden="true" size={19} /> },
    ] },
  ];
}

export function AdminSidebar({ openAlerts, criticalAlerts }: { openAlerts: number; criticalAlerts: number }) {
  return (
    <WorkspaceSidebar
      footer={profile}
      groups={adminGroups(openAlerts, criticalAlerts)}
      homeHref="/admin"
      identity={<WorkspaceIdentity icon={<Building2 aria-hidden="true" size={18} />} note="همهٔ رستوران‌ها" title="فضای مدیریت سرویلا" />}
      more={more}
    />
  );
}

export function AdminBreadcrumb() {
  const active = workspaceActiveLink(usePathname(), [...adminGroups().flatMap(({ links }) => links), ...more, profile]);
  return <WorkspaceBreadcrumb current={active?.label ?? "داشبورد"} scope="مدیریت پلتفرم" />;
}
