import { ArrowLeft, Clock3, CreditCard, Boxes, LayoutGrid, PencilLine, Table2, Truck, Utensils, Wallet } from "lucide-react";
import Link from "next/link";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDisplayLabel, formatLocalizedDateTime, formatLocalizedNumber, formatMoneyFromMinorUnits, formatOrderMoney } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { LATE_ORDER_MINUTES } from "@/lib/kitchen-order-status";
import { getRestaurantFollowup } from "@/lib/restaurant-followup";
import { getRestaurantLaunchProgress } from "@/lib/restaurant-launch";
import { RESTAURANT_OWNER_ROLES, requireRestaurantAccess } from "@/lib/tenant";
import { EmptyState, SectionHeading, Stat } from "../_components/restaurant-ui";
import { RestaurantLaunchCard } from "./restaurant-launch-card";

export default async function RestaurantOverviewPage({
  params,
}: {
  params: Promise<{ restaurantSlug: string }>;
}) {
  const { restaurantSlug } = await params;
  const access = await requireRestaurantAccess(restaurantSlug, RESTAURANT_OWNER_ROLES);

  const [restaurant, revenue, recentOrders, recentMenuItems] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({
      where: { id: access.restaurant.id },
      select: {
        slug: true,
        currency: true,
        locale: true,
        timezone: true,
        _count: {
          select: {
            categories: true,
            menuItems: { where: { isAvailable: true } },
            tables: true,
            orders: true,
          },
        },
      },
    }),
    prisma.payment.groupBy({
      by: ["currency"],
      where: {
        restaurantId: access.restaurant.id,
        orderId: { not: null },
        status: "SUCCEEDED",
      },
      _sum: { amountInCents: true },
    }),
    prisma.order.findMany({
      where: { restaurantId: access.restaurant.id },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: {
        table: { select: { name: true, code: true } },
        _count: { select: { items: true } },
      },
    }),
    prisma.menuItem.findMany({
      where: { restaurantId: access.restaurant.id },
      orderBy: { updatedAt: "desc" },
      take: 5,
      select: { id: true, name: true, updatedAt: true, isAvailable: true },
    }),
  ]);

  const [followup, launch] = access.isSuperAdmin ? [null, null] : await Promise.all([
    getRestaurantFollowup(access.restaurant.id, restaurant.timezone),
    getRestaurantLaunchProgress(access.restaurant.id),
  ]);
  const followupItems = followup ? [
    { count: followup.late, label: "سفارش‌های دیرکرده", hint: `سفارش باز از ${formatLocalizedNumber(LATE_ORDER_MINUTES, { locale: restaurant.locale })} دقیقه قبل یا بیشتر`, href: "orders?late=1", icon: Clock3 },
    { count: followup.openBills, label: "دریافت‌های باز صندوق", hint: "سفارش QR یا صندوق با ماندهٔ قابل دریافت", href: "pos/bills?open=1", icon: Wallet },
    { count: followup.unassignedDelivery, label: "ارسال‌های بی‌مسئول", hint: "سفارش ارسالی بدون مسئول فعال", href: "delivery?unassigned=1", icon: Truck },
    { count: followup.unverified, label: "پرداخت‌های بلاتکلیف درگاه", hint: "در انتظار بررسی نتیجهٔ پرداخت سفارش", href: "payments?status=verification", icon: CreditCard },
    { count: followup.lowStock, label: "کمبود موجودی", hint: "منابع کم‌موجود یا در انتظار شمارش امروز", href: "inventory?low=1", icon: Boxes },
  ].filter(item => item.count !== null) : [];

  return (
    <div className="space-y-8">
      <SectionHeading title="داشبورد" description="خلاصه آمار و ارقام رستوران" />

      {launch ? <RestaurantLaunchCard progress={launch} /> : null}

      {followupItems.length > 0 ? (
        <section aria-labelledby="today-followup" className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold" id="today-followup">پیگیری امروز</h2>
            {followupItems.every(item => item.count === 0) ? (
              <p className="mt-1 text-sm text-muted-foreground">در حال حاضر موردی برای پیگیری وجود ندارد.</p>
            ) : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
            {followupItems.map(({ count, href, hint, icon: Icon, label }) => (
              <Link className="group flex flex-col gap-2 rounded-xl border bg-card p-4 transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-primary" href={`/dashboard/${restaurant.slug}/${href}`} key={href}>
                <div className="flex items-center justify-between gap-2 text-primary">
                  <Icon aria-hidden="true" className="size-5" />
                  <span className="text-xl font-semibold tabular-nums">{formatLocalizedNumber(count ?? 0, { locale: restaurant.locale })}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{label}</span>
                  <ArrowLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                </div>
                <p className="text-xs leading-5 text-muted-foreground">{hint}</p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <Stat icon={CreditCard} label="درآمد پرداخت‌شده" value={revenue.map(row => formatMoneyFromMinorUnits(row._sum.amountInCents ?? 0, { currency: row.currency, locale: restaurant.locale })).join(" · ") || "۰"} />
        <Stat icon={PencilLine} label="سفارش‌ها" value={restaurant._count.orders} />
        <Stat icon={Utensils} label="آیتم‌های فعال" value={restaurant._count.menuItems} />
        <Stat icon={Table2} label="میزها" value={restaurant._count.tables} />
        <Stat icon={LayoutGrid} label="دسته‌ها" value={restaurant._count.categories} />
      </div>



      <Card>
        <CardHeader>
          <CardTitle>آخرین سفارش‌ها</CardTitle>
          <CardDescription>آخرین فعالیت‌های سفارش این رستوران.</CardDescription>
        </CardHeader>
        <CardContent>
          {recentOrders.length > 0 ? (
            <div className="divide-y rounded-xl border">
              {recentOrders.map((order) => (
                <div className="flex flex-wrap items-center justify-between gap-3 p-4" key={order.id}>
                  <div>
                    <p className="font-medium">سفارش #{order.orderNumber}</p>
                    <p className="text-sm text-muted-foreground">
                      {order.table?.name ?? "بدون میز"} · {order._count.items} آیتم · {formatLocalizedDateTime(order.createdAt)}
                    </p>
                  </div>
                  <div className="text-left">
                    <p className="font-medium">
                      {formatOrderMoney(order.totalInCents, {
                        currency: order.currency,
                        locale: restaurant.locale,
                      })}
                    </p>
                    <p className="text-sm text-muted-foreground">{formatDisplayLabel(order.status)}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="هنوز سفارشی ثبت نشده" description="بعد از ثبت سفارش مشتریان، آخرین سفارش‌ها اینجا دیده می‌شود." />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>فعالیت اخیر</CardTitle>
          <CardDescription>آخرین تغییرات آیتم‌های منو.</CardDescription>
        </CardHeader>
        <CardContent>
          {recentMenuItems.length > 0 ? (
            <div className="divide-y rounded-xl border">
              {recentMenuItems.map((item) => (
                <div className="flex flex-wrap items-center justify-between gap-3 p-4" key={item.id}>
                  <p className="font-medium">{item.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {item.isAvailable ? "موجود" : "ناموجود"} · {formatLocalizedDateTime(item.updatedAt)}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="فعالیتی وجود ندارد" description="پس از ایجاد یا ویرایش آیتم‌ها، فعالیت‌ها اینجا نمایش داده می‌شود." />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
