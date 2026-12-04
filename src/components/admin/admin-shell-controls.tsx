"use client";

import { Building2, CreditCard, FileText, Layers3, UserRound } from "lucide-react";

import { WorkspaceSearch, type WorkspaceSearchResult } from "@/components/dashboard/workspace-search";

type SearchItem = {
  href: string;
  id: string;
  kind: "restaurant" | "user";
  label: string;
  meta: string;
};

const actions: WorkspaceSearchResult[] = [
  { href: "/admin/restaurants", key: "create-restaurant", icon: <Building2 aria-hidden="true" size={17} />, label: "ایجاد رستوران", meta: "مدیریت رستوران‌ها" },
  { href: "/admin/subscription-plans", key: "create-plan", icon: <Layers3 aria-hidden="true" size={17} />, label: "ایجاد پلن اشتراک", meta: "پلن‌ها و اشتراک‌ها" },
  { href: "/admin/payments", key: "payments", icon: <CreditCard aria-hidden="true" size={17} />, label: "بررسی پرداخت‌ها", meta: "تراکنش‌ها و بازپرداخت" },
  { href: "/admin/settings", key: "logs", icon: <FileText aria-hidden="true" size={17} />, label: "مشاهدهٔ لاگ‌های سیستم", meta: "تنظیمات و فعالیت‌ها" },
];

export function AdminShellControls({ searchItems }: { searchItems: SearchItem[] }) {
  return (
    <WorkspaceSearch label="جست‌وجوی رستوران یا کاربر" resultsFor={(query) => {
      const match = ({ label, meta }: { label: string; meta?: string }) => (label + " " + (meta ?? "")).toLowerCase().includes(query.toLowerCase());
      const matches = (kind: SearchItem["kind"]) => searchItems.filter((item) => item.kind === kind && match(item)).slice(0, 5)
        .map((item) => ({ ...item, key: kind + item.id, icon: kind === "restaurant" ? <Building2 aria-hidden="true" size={17} /> : <UserRound aria-hidden="true" size={17} /> }));

      return [
        { label: "رستوران‌ها", items: matches("restaurant") },
        { label: "کاربران", items: matches("user") },
        { label: "اقدام‌ها", items: actions.filter(match) },
        ...(query ? [{ label: "جست‌وجو در فهرست کامل", items: [
          { href: "/admin/restaurants?q=" + encodeURIComponent(query), key: "all-restaurants", icon: <Building2 aria-hidden="true" size={17} />, label: "جست‌وجو در رستوران‌ها" },
          { href: "/admin/users?q=" + encodeURIComponent(query), key: "all-users", icon: <UserRound aria-hidden="true" size={17} />, label: "جست‌وجو در کاربران" },
        ] }] : []),
      ];
    }} />
  );
}
