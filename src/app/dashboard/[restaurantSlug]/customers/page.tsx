import Link from "next/link";
import { Award, Search, ShoppingBag, UsersRound } from "lucide-react";

import { FeatureGate } from "@/components/dashboard/feature-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getLoyaltyCustomers, loyaltyPointsUnit, type LoyaltyCustomer } from "@/lib/loyalty";
import { customerLoyaltySettings } from "@/lib/customer-account-options";
import { formatDisplayLabel, formatLocalizedDateTime, formatLocalizedNumber, formatMoneyFromMinorUnits } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess, requireRestaurantAccess, RESTAURANT_OWNER_ROLES } from "@/lib/tenant";
import { RegisteredCustomers } from "./registered-customers";

export const dynamic = "force-dynamic";

const TIER_LABELS = {
  NEW: "جدید",
  REGULAR: "بازگشتی",
  LOYAL: "وفادار",
  VIP: "ویژه",
} as const;

export default async function CustomersPage({
  params,
  searchParams,
}: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams: Promise<{ search?: string; page?: string; phone?: string; member?: string; membersPage?: string; segment?: string }>;
}) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const access = await requireRestaurantAccess(restaurantSlug, RESTAURANT_OWNER_ROLES);
  if (access.isSuperAdmin) {
    await requireAdminCrossTenantAccess("View restaurant customer club", access.restaurant.id);
  }
  return (
    <div className="space-y-8">
    <RegisteredCustomers restaurantId={access.restaurant.id} slug={restaurantSlug} query={query} />
    <FeatureGate feature="orders" restaurantId={access.restaurant.id} restaurantSlug={restaurantSlug}>
      <CustomersContent
        restaurantId={access.restaurant.id}
        restaurantSlug={restaurantSlug}
        search={query.search ?? ""}
        page={Number(query.page) || 1}
        phone={query.phone ?? null}
      />
    </FeatureGate>
    </div>
  );
}

async function CustomersContent({ restaurantId, restaurantSlug, search, page, phone }: {
  restaurantId: string;
  restaurantSlug: string;
  search: string;
  page: number;
  phone: string | null;
}) {
  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: restaurantId },
    select: { name: true, currency: true, locale: true, timezone: true, loyaltySettings: true },
  });
  const cleanSearch = search.trim().slice(0, 80);
  const settings = customerLoyaltySettings(restaurant.loyaltySettings, restaurant.currency);
  const data = await getLoyaltyCustomers({ restaurantId, currency: restaurant.currency, search: cleanSearch, page, selectedPhone: phone, tierSettings: settings });
  const money = (amount: number) => formatMoneyFromMinorUnits(amount, { currency: restaurant.currency, locale: restaurant.locale });
  const date = (value: Date) => formatLocalizedDateTime(value, { locale: restaurant.locale, timeZone: restaurant.timezone });
  const number = (value: number) => formatLocalizedNumber(value, { locale: restaurant.locale });
  const href = (nextPage: number, selectedPhone?: string) => {
    const params = new URLSearchParams();
    if (cleanSearch) params.set("search", cleanSearch);
    if (nextPage > 1) params.set("page", String(nextPage));
    if (selectedPhone) params.set("phone", selectedPhone);
    const suffix = params.toString();
    return `/dashboard/${restaurantSlug}/customers${suffix ? `?${suffix}` : ""}`;
  };

  return (
    <div className="space-y-6" dir="rtl">
      <header>
        <div className="flex items-center gap-2 text-sm font-medium text-primary"><UsersRound aria-hidden="true" className="size-4" /> باشگاه مشتریان</div>
        <h2 className="mt-2 text-xl font-semibold tracking-tight sm:text-2xl">سابقهٔ مشتریان سفارش‌ها</h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">مشتریانی که شماره موبایل خود را هنگام سفارش ثبت کرده‌اند، همراه با سابقهٔ خرید و امتیاز وفاداری‌شان در اینجا دیده می‌شوند.</p>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryCard icon={UsersRound} label="مشتریان شناسایی‌شده" value={number(data.summary.totalCustomers)} />
        <SummaryCard icon={ShoppingBag} label="مشتریان بازگشتی" value={number(data.summary.repeatCustomers)} />
        <SummaryCard icon={Award} label="مشتریان ویژه" value={number(data.summary.vipCustomers)} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>روش محاسبه</CardTitle>
          <CardDescription className="leading-6">هر {money(loyaltyPointsUnit(restaurant.currency))} پرداخت موفقِ سفارش، ۱ امتیاز پایهٔ گزارش می‌سازد. از سفارش‌های لغوشده، ردشده، پرداخت‌های ناموفق و پرداخت‌های با واحد پول متفاوت امتیازی محاسبه نمی‌شود. سطح بر اساس تنظیمات همین رستوران است: بازگشتی از {number(settings.regularOrders)}، وفادار از {number(settings.loyalOrders)} و ویژه از {number(settings.vipOrders)} خرید.</CardDescription>
        </CardHeader>
        <CardContent><p className="text-sm text-muted-foreground">این بخش گزارش سابقهٔ خرید با روش محاسبهٔ پایه است. امتیاز قابل استفاده، نرخ اختصاصی رستوران و پاداش‌های اعضای تأییدشده در پروندهٔ حساب مشتری نمایش داده می‌شود.</p></CardContent>
      </Card>

      {data.selectedCustomer ? (
        <Card id="customer-detail">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div><CardTitle>{data.selectedCustomer.name}</CardTitle><CardDescription className="mt-1" dir="ltr">{data.selectedCustomer.phone}</CardDescription></div>
            <Button asChild variant="outline"><Link href={href(data.page)}>بستن جزئیات</Link></Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <CustomerMetrics customer={data.selectedCustomer} money={money} number={number} />
            <div>
              <h3 className="font-semibold">آخرین ۱۰ سفارش</h3>
              <div className="mt-3 divide-y rounded-xl border">
                {data.recentOrders.map((order) => <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm" key={order.id}>
                  <div><strong>سفارش #{number(order.orderNumber)}</strong><p className="mt-1 text-xs text-muted-foreground">{date(order.createdAt)} · {formatDisplayLabel(order.status)}</p></div>
                  <div className="text-left"><p>{money(order.totalInCents)}</p><p className="mt-1 text-xs text-muted-foreground">پرداخت موفق: {money(Number(order.paidInCents))}</p></div>
                </div>)}
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>فهرست مشتریان</CardTitle>
          <CardDescription>{number(data.summary.filteredCustomers)} نتیجه</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form className="flex flex-wrap items-end gap-2" method="get">
            <div className="min-w-52 flex-1 space-y-2"><Label htmlFor="customer-search">جست‌وجوی نام یا موبایل</Label><Input defaultValue={cleanSearch} id="customer-search" maxLength={80} name="search" placeholder="نام یا ۰۹..." /></div>
            <Button className="min-h-11" type="submit"><Search aria-hidden="true" className="size-4" /> جست‌وجو</Button>
            {cleanSearch ? <Button asChild className="min-h-11" variant="outline"><Link href={`/dashboard/${restaurantSlug}/customers`}>پاک کردن</Link></Button> : null}
          </form>
          {data.customers.length ? <div className="grid gap-3 xl:grid-cols-2">{data.customers.map((customer) => <Link className="block rounded-xl border p-4 transition-colors hover:border-primary/50 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" href={href(data.page, customer.phone)} key={customer.phone}>
            <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold">{customer.name}</p><p className="mt-1 text-sm text-muted-foreground" dir="ltr">{customer.phone}</p></div><Badge variant="secondary">{TIER_LABELS[customer.tier]}</Badge></div>
            <CustomerMetrics customer={customer} money={money} number={number} compact />
            <p className="mt-3 text-xs text-muted-foreground">آخرین سفارش: {date(customer.lastOrderAt)}</p>
          </Link>)}</div> : <div className="rounded-xl border border-dashed p-8 text-center"><p className="font-medium">مشتری‌ای پیدا نشد.</p><p className="mt-2 text-sm text-muted-foreground">برای شناسایی مشتریان، شماره موبایل را هنگام ثبت سفارش وارد کنید.</p><Button asChild className="mt-4" variant="outline"><Link href={`/dashboard/${restaurantSlug}/pos`}>رفتن به صندوق فروش</Link></Button></div>}
          <div className="flex items-center justify-between gap-3 border-t pt-4 text-sm">
            <span>صفحه {number(data.page)} از {number(data.totalPages)}</span>
            <div className="flex gap-2">
              {data.page > 1 ? <Button asChild variant="outline" size="sm"><Link href={href(data.page - 1)}>قبلی</Link></Button> : <Button disabled size="sm" variant="outline">قبلی</Button>}
              {data.page < data.totalPages ? <Button asChild variant="outline" size="sm"><Link href={href(data.page + 1)}>بعدی</Link></Button> : <Button disabled size="sm" variant="outline">بعدی</Button>}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function SummaryCard({ icon: Icon, label, value }: { icon: typeof UsersRound; label: string; value: string }) {
  return <Card><CardContent className="flex items-center gap-3 p-4"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon aria-hidden="true" className="size-5" /></span><div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-xl font-bold">{value}</p></div></CardContent></Card>;
}

function CustomerMetrics({ customer, money, number, compact = false }: {
  customer: LoyaltyCustomer;
  money: (value: number) => string;
  number: (value: number) => string;
  compact?: boolean;
}) {
  return <div className={`grid gap-3 ${compact ? "mt-4 grid-cols-3" : "grid-cols-2 sm:grid-cols-4"}`}>
    <Metric label="سفارش پرداخت‌شده" value={number(customer.paidOrderCount)} />
    {!compact ? <Metric label="کل سفارش‌ها" value={number(customer.orderCount)} /> : null}
    <Metric label="خرید موفق" value={money(customer.totalPaid)} />
    <Metric label="امتیاز" value={number(customer.points)} />
    {!compact ? <Metric label="سطح" value={TIER_LABELS[customer.tier]} /> : null}
  </div>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 break-words text-sm font-semibold">{value}</p></div>;
}
