import { BellRing, ClipboardList, LayoutDashboard, MoreHorizontal, Plus, RefreshCw, Table2, UserRound, Utensils, type LucideIcon } from "lucide-react";
import type { Tab } from "../types";
import { number } from "../lib/format";

export const workTitles: Partial<Record<Tab, string>> = { new: "سفارش جدید", orders: "سفارش‌ها", requests: "درخواست‌ها", trips: "سفرهای من" };

export function WorkHeader({ title, restaurant, connected, online, loading, onRefresh, onAccount }: {
  title: string; restaurant: string; connected: boolean; online: boolean; loading: boolean;
  onRefresh(): void; onAccount(): void;
}) {
  return <header className="work-header"><div className="work-header-inner">
    <div className="work-heading"><h1>{title}</h1><p title={restaurant}>{restaurant}</p></div>
    <div className="work-header-actions"><button type="button" className={"work-connection " + (connected ? "is-connected" : "")}
      aria-label="تازه‌سازی اطلاعات سرور" title={connected ? "ارتباط زنده؛ لمس برای تازه‌سازی" : "تلاش دوباره برای اتصال"} onClick={onRefresh} disabled={loading}>
      {loading ? <RefreshCw className="spin" size={15} aria-hidden="true" /> : <span className="live-dot" />}
      <span>{connected ? "متصل" : online ? "اتصال دوباره" : "آفلاین"}</span>
    </button><button type="button" className="work-account" aria-label="حساب کاربری و اتصال رستوران" onClick={onAccount}><UserRound size={25} aria-hidden="true" /></button></div>
  </div></header>;
}

export function StaffNavigation({ manager, tab, requestCount, onNavigate }: { manager: boolean; tab: Tab; requestCount: number; onNavigate(tab: Tab): void }) {
  const links: Array<{ tab: Tab; label: string; icon: LucideIcon }> = manager ? [
    { tab: "home", label: "خانه", icon: LayoutDashboard }, { tab: "orders", label: "سفارش‌ها", icon: ClipboardList },
    { tab: "new", label: "سفارش جدید", icon: Plus }, { tab: "menu", label: "منو", icon: Utensils }, { tab: "more", label: "بیشتر", icon: MoreHorizontal },
  ] : [
    { tab: "home", label: "میزها", icon: Table2 }, { tab: "new", label: "سفارش جدید", icon: Plus },
    { tab: "orders", label: "سفارش‌ها", icon: ClipboardList }, { tab: "requests", label: "درخواست‌ها", icon: BellRing },
  ];
  return <nav className="work-navigation" aria-label={manager ? "منوی مدیر" : "منوی گارسون"}><div className={"work-navigation-inner " + (manager ? "is-manager" : "")}>
    {links.map(({ tab: destination, label, icon: Icon }) => {
      const selected = tab === destination || destination === "more" && ["staff", "tables", "requests"].includes(tab) && manager;
      return <button type="button" key={destination} aria-current={selected ? "page" : undefined} onClick={() => onNavigate(destination)}
        className={"work-nav-item " + (selected ? "is-active " : "") + (destination === "new" ? "is-new" : "")}>
        <span className="work-nav-icon"><Icon aria-hidden="true" size={25} />
          {destination === "requests" && requestCount > 0 ? <span className="work-nav-count">{number(requestCount)}</span> : null}</span><span>{label}</span>
      </button>;
    })}
  </div></nav>;
}
