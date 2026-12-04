import type { OrderStatus, Prisma } from "@prisma/client";
import { ArrowLeft, ClipboardList, CookingPot, CreditCard, Package, ReceiptText, ShoppingBag, Timer, Truck, Utensils, Wallet } from "lucide-react";
import Link from "next/link";

import { DashboardDetails } from "@/components/dashboard/dashboard-details";
import { DashboardOverview, type DashboardFollowup, type DashboardTone } from "@/components/dashboard/dashboard-overview";
import { amountByCurrency, dashboardCalendar, dashboardRevenueSeries, primaryDashboardMoney } from "@/lib/dashboard-overview";
import { OPEN_KITCHEN_ORDER_STATUSES } from "@/lib/kitchen-order-status";
import { formatDisplayLabel, formatLocalizedNumber, formatOrderMoney } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { getRestaurantFollowup } from "@/lib/restaurant-followup";
import { getRestaurantLaunchProgress } from "@/lib/restaurant-launch";
import { getRestaurantRevenueEvents } from "@/lib/restaurant-revenue";
import { RESTAURANT_OWNER_ROLES, requireRestaurantAccess } from "@/lib/tenant";
import { RestaurantLaunchCard } from "./restaurant-launch-card";

const orderTones: Partial<Record<OrderStatus, DashboardTone>> = {
  NEW: "brand", PLACED: "brand", ACCEPTED: "brand", PREPARING: "warn", READY: "good", REJECTED: "bad", CANCELLED: "bad",
};

export default async function RestaurantOverviewPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const access = await requireRestaurantAccess(restaurantSlug, RESTAURANT_OWNER_ROLES);
  const restaurantId = access.restaurant.id;
  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: restaurantId },
    select: {
      name: true, slug: true, currency: true, locale: true, timezone: true,
      _count: { select: { categories: true, menuItems: { where: { isAvailable: true } }, tables: true } },
    },
  });
  const locale = restaurant.locale || "fa-IR";
  const now = new Date();
  const dates = dashboardCalendar(now, restaurant.timezone, locale);
  const count = (value: number) => formatLocalizedNumber(value, { locale });
  const base = "/dashboard/" + restaurant.slug;
  const ordersHref = access.isSuperAdmin ? undefined : base + "/orders";
  const submittedOrders: Prisma.OrderWhereInput = { restaurantId, status: { notIn: ["DRAFT", "AWAITING_PAYMENT"] } };

  const [revenue, todayOrders, openOrders, recentOrders, recentMenuItems, followup, launch] = await Promise.all([
    getRestaurantRevenueEvents(restaurantId, { gte: dates.start, lt: dates.end }),
    prisma.order.count({ where: { ...submittedOrders, createdAt: { gte: dates.todayStart, lt: dates.end } } }),
    prisma.order.count({ where: { restaurantId, status: { in: [...OPEN_KITCHEN_ORDER_STATUSES] } } }),
    prisma.order.findMany({
      where: submittedOrders,
      orderBy: [{ createdAt: "desc" }, { orderNumber: "desc" }],
      take: 5,
      select: {
        id: true, orderNumber: true, status: true, totalInCents: true, currency: true, fulfillmentType: true, createdAt: true,
        table: { select: { name: true } }, _count: { select: { items: true } },
      },
    }),
    prisma.menuItem.findMany({
      where: { restaurantId },
      orderBy: { updatedAt: "desc" },
      take: 5,
      select: { id: true, name: true, updatedAt: true, isAvailable: true },
    }),
    access.isSuperAdmin ? null : getRestaurantFollowup(restaurantId, restaurant.timezone, now),
    access.isSuperAdmin ? null : getRestaurantLaunchProgress(restaurantId),
  ]);
  const todayRevenue = primaryDashboardMoney(amountByCurrency(revenue, dates.todayStart, dates.end), restaurant.currency, locale);
  const followupCandidates: (Omit<DashboardFollowup, "count"> & { count: number | null })[] = followup ? [
    { count: followup.late, label: "سفارش دیرکرده", detail: "در آشپزخانه نیازمند پیگیری است", href: base + "/orders?late=1", icon: Timer, tone: "bad" as const },
    { count: followup.openBills, label: "صورتحساب باز", detail: "مانده برای دریافت در صندوق", href: base + "/pos/bills?open=1", icon: ReceiptText, tone: "warn" as const },
    { count: followup.lowStock, label: "کمبود موجودی", detail: "نیازمند شارژ یا شمارش امروز", href: base + "/inventory?low=1", icon: Package, tone: "neutral" as const },
    { count: followup.unassignedDelivery, label: "ارسال بدون مسئول", detail: "در انتظار تعیین مسئول ارسال", href: base + "/delivery?unassigned=1", icon: Truck, tone: "warn" as const },
    { count: followup.unverified, label: "پرداخت بلاتکلیف درگاه", detail: "در انتظار بررسی نتیجهٔ پرداخت", href: base + "/payments?status=verification", icon: CreditCard, tone: "warn" as const },
  ] : [];
  const followupItems = followupCandidates.filter((item): item is DashboardFollowup => item.count !== null);
  const commonCurrency = recentOrders[0]?.currency;
  const localAmountColumn = (commonCurrency === "IRR" || commonCurrency === "TOMAN") && recentOrders.every((order) => order.currency === commonCurrency);
  const lateNote = followup?.late == null ? "در صف رسیدگی و آماده‌سازی" : count(followup.late) + " سفارش دیرکرده";

  return (
    <DashboardOverview
      action={ordersHref ? { href: ordersHref, label: "مدیریت سفارش‌ها", icon: ClipboardList } : { href: "/admin/restaurants/" + restaurantId, label: "مدیریت رستوران", icon: ClipboardList }}
      chartTitle="فروش پرداخت‌شده"
      date={dates.label}
      dateTime={dates.todayKey}
      description={"فروش، سفارش‌های اخیر و وضعیت سالن " + restaurant.name + " را یک‌جا ببینید."}
      followupAnchor={followupItems.length ? "#restaurant-followups" : undefined}
      followups={followupItems.slice(0, 3)}
      locale={locale}
      metrics={[
        { label: "فروش امروز", value: todayRevenue.value, unit: todayRevenue.unit, note: todayRevenue.otherAmounts.join("، ") || "پس از کسر بازگشت وجه", tone: "brand", icon: Wallet, href: base + "/analytics?period=today" },
        { label: "سفارش‌های امروز", value: count(todayOrders), note: "از ابتدای روز", tone: "brand", icon: ClipboardList, href: ordersHref ? ordersHref + "?dateFrom=" + dates.todayKey + "&dateTo=" + dates.todayKey : undefined },
        { label: "سفارش‌های باز", value: count(openOrders), note: lateNote, tone: "bad", icon: CookingPot, href: ordersHref },
        { label: "آیتم‌های فعال منو", value: count(restaurant._count.menuItems), note: count(restaurant._count.categories) + " دستهٔ منو · " + count(restaurant._count.tables) + " میز", tone: "neutral", icon: Utensils, href: base + "/menu" },
      ]}
      recent={{
        title: "آخرین سفارش‌ها", columns: ["سفارش", localAmountColumn ? (commonCurrency === "TOMAN" ? "مبلغ (تومان)" : "مبلغ (ریال)") : "مبلغ", "زمان ثبت", "وضعیت"],
        empty: "با ثبت سفارش مهمان‌ها، آخرین سفارش‌ها اینجا نمایش داده می‌شوند.",
        link: ordersHref ? { href: ordersHref, label: "همهٔ سفارش‌ها" } : undefined,
        rows: recentOrders.map((order) => ({
          id: order.id, label: "سفارش " + formatLocalizedNumber(order.orderNumber, { locale, useGrouping: false }),
          caption: (order.table?.name ?? (order.fulfillmentType ? formatDisplayLabel(order.fulfillmentType) : "بدون میز")) + " · " + count(order._count.items) + " آیتم",
          detail: localAmountColumn ? count(order.totalInCents) : formatOrderMoney(order.totalInCents, { currency: order.currency, locale }),
          date: dates.dateTime(order.createdAt), status: order.status === "READY" ? "آمادهٔ تحویل" : formatDisplayLabel(order.status),
          tone: orderTones[order.status] ?? "neutral",
          href: ordersHref ? ordersHref + "?search=" + order.orderNumber : undefined,
          icon: order.fulfillmentType === "TAKEAWAY" ? ShoppingBag : ReceiptText,
        })),
      }}
      series={dashboardRevenueSeries(revenue, dates, todayRevenue.currency)}
      title="داشبورد رستوران"
    >
      {followupItems.length ? (
        <DashboardDetails id="restaurant-followups" title="همهٔ موارد پیگیری">
          <ul className="divide-y">
            {followupItems.map(({ label, detail, href, count: value, icon: Icon }) => (
              <li key={href}>
                <Link className="flex items-center gap-3 rounded-sm px-2 py-3 hover:text-primary" href={href}>
                  <Icon aria-hidden="true" className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1"><strong className="block text-sm">{label}</strong><small className="text-muted-foreground">{detail}</small></span>
                  <span>{count(value)}</span><ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        </DashboardDetails>
      ) : null}
      {launch ? <DashboardDetails title={launch.next ? "راه‌اندازی رستوران · " + launch.next.label : "راه‌اندازی رستوران"}><RestaurantLaunchCard progress={launch} /></DashboardDetails> : null}
      <DashboardDetails title="تغییرات اخیر منو">
        {recentMenuItems.length ? (
          <ul className="divide-y">
            {recentMenuItems.map((item) => (
              <li className="flex flex-wrap items-center justify-between gap-2 p-3" key={item.id}>
                <strong className="text-sm">{item.name}</strong>
                <span className="text-xs text-muted-foreground">{item.isAvailable ? "موجود" : "ناموجود"} · {dates.dateTime(item.updatedAt)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="p-3 text-sm text-muted-foreground">پس از ایجاد یا ویرایش آیتم‌ها، فعالیت‌ها اینجا نمایش داده می‌شوند.</p>}
      </DashboardDetails>
    </DashboardOverview>
  );
}
