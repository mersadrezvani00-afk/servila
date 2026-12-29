import Link from "next/link";
import type { MenuVisitSource } from "@prisma/client";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { Button } from "@/components/ui/button";
import { formatLocalizedNumber } from "@/lib/localization";
import { restaurantMenuFunnel, visitSources } from "@/lib/menu-analytics";
import { prisma } from "@/lib/prisma";
import { localClock } from "@/lib/restaurant-operation-options";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";

export default async function MenuAnalyticsPage({ params, searchParams }: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams: Promise<{ days?: string; source?: string }>;
}) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const { restaurant } = await requireStaffFeatureAccess(restaurantSlug, "reports");
  const days = query.days === "1" ? 1 : query.days === "30" ? 30 : 7;
  const source = (Object.keys(visitSources) as MenuVisitSource[]).find(key => key === query.source);
  return <FeatureGate feature="analytics" restaurantId={restaurant.id} restaurantSlug={restaurant.slug}>
    <MenuAnalytics restaurant={restaurant} days={days} source={source} />
  </FeatureGate>;
}

async function MenuAnalytics({ restaurant, days, source }: {
  restaurant: { id: string; slug: string; name: string }; days: number; source?: MenuVisitSource;
}) {
  const { timezone } = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { timezone: true } });
  const until = localClock(new Date(), timezone).date;
  const date = new Date(`${until}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - (days - 1));
  const from = date.toISOString().slice(0, 10);
  const rows = await restaurantMenuFunnel(restaurant.id, from, until, source);
  const totals = rows.reduce((total, row) => ({
    visits: total.visits + row.visits, itemViews: total.itemViews + row.itemViews, checkouts: total.checkouts + row.checkouts,
    converted: total.converted + row.converted, orders: total.orders + row.orders,sales:total.sales+row.sales,
  }), { visits: 0, itemViews: 0, checkouts: 0, converted: 0, orders: 0,sales:0 });
  const sources = (Object.entries(visitSources) as [MenuVisitSource, string][]).filter(([key]) => !source || key === source);
  const percent = (converted: number, visits: number) => visits ? new Intl.NumberFormat("fa-IR", { style: "percent", maximumFractionDigits: 1 }).format(converted / visits) : "—";
  return (
    <div className="max-w-4xl space-y-5">
      <Link className="text-sm text-primary underline" href={`/dashboard/${restaurant.slug}/analytics`}>بازگشت به تحلیل عملکرد</Link>
      <h1 className="text-2xl font-bold">بازدید و تبدیل منوی {restaurant.name}</h1>
      <form className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">بازه بر اساس ساعت مجموعه
          <select name="days" defaultValue={days} className="min-h-11 rounded-lg border bg-background px-3">
            <option value={1}>امروز</option><option value={7}>۷ روز اخیر</option><option value={30}>۳۰ روز اخیر</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">منبع ورود
          <select name="source" defaultValue={source ?? ""} className="min-h-11 rounded-lg border bg-background px-3">
            <option value="">همهٔ منابع</option>
            {(Object.entries(visitSources) as [MenuVisitSource, string][]).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <Button type="submit" className="min-h-11">نمایش گزارش</Button>
      </form>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[40rem] text-start text-sm">
          <thead className="border-b text-muted-foreground">
            <tr>{["منبع", "بازدید یکتا", "مشاهدهٔ آیتم", "شروع سفارش", "سفارش ثبت‌شده", "فروش تحویل و تسویه‌شده", "نرخ تبدیل"].map(label => <th key={label} scope="col" className="p-3 text-start font-medium">{label}</th>)}</tr>
          </thead>
          <tbody>
            {[...sources.map(([key, label]) => ({ label, values: rows.find(row => row.source === key) })), { label: "جمع", values: totals }].map(({ label, values }) => (
              <tr key={label} className="border-b last:border-0">
                <th scope="row" className="p-3 text-start">{label}</th>
                {[values?.visits, values?.itemViews, values?.checkouts, values?.orders, values?.sales].map((value, index) => <td key={index} className="p-3">{formatLocalizedNumber(value ?? 0)}</td>)}
                <td className="p-3">{percent(values?.converted ?? 0, values?.visits ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm leading-7 text-muted-foreground">هر مرورگر برای هر منبع در هر روز یک بازدید محسوب می‌شود. هر آیتم یک بار در همان بازدید و پس از دیده‌شدن دست‌کم نصف کارت شمرده می‌شود. شروع سفارش یعنی قرار گرفتن آیتم در سبد. ستون فروش فقط سفارش تحویل‌شده با مبلغ مثبت و تسویهٔ کامل به ارز فاکتور را می‌شمارد. نرخ تبدیل سهم بازدیدهایی است که دست‌کم یک سفارش ثبت‌شده دارند. سفارش آنلاین پس از تأیید پرداخت به حساب می‌آید.</p>
    </div>
  );
}
