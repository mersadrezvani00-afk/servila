import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  BarChart3,
  CircleDollarSign,
  Clock3,
  CreditCard,
  ReceiptText,
  ShoppingBag,
  Table2,
} from "lucide-react";
import Link from "next/link";

import { FeatureGate } from "@/components/dashboard/feature-gate";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  formatLocalizedNumber,
  formatMoneyFromMinorUnits,
  SUPPORTED_CURRENCIES,
} from "@/lib/localization";
import {
  analyticsPeriods,
  getRestaurantAnalytics,
  type AnalyticsPeriod,
  type RestaurantAnalytics,
} from "@/lib/restaurant-analytics";
import { cn } from "@/lib/utils";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { getOrderFeedbackReport } from "@/lib/order-feedback-report";
import { OrderFeedbackReportCard } from "./order-feedback-report";

const periodLabels: Record<AnalyticsPeriod, string> = {
  month: "ماه شمسی",
  today: "امروز",
  week: "هفته",
};

export default async function RestaurantAnalyticsPage({
  params,
  searchParams,
}: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams: Promise<{ period?: string; currency?: string }>;
}) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const period = analyticsPeriods.includes(query.period as AnalyticsPeriod)
    ? (query.period as AnalyticsPeriod)
    : "week";
  const access = await requireStaffFeatureAccess(restaurantSlug, "reports");
  return (
    <FeatureGate
      feature="analytics"
      restaurantId={access.restaurant.id}
      restaurantSlug={restaurantSlug}
    >
      <RestaurantAnalyticsContent
        period={period}
        currency={query.currency}
        restaurantId={access.restaurant.id}
        restaurantSlug={restaurantSlug}
      />
    </FeatureGate>
  );
}

async function RestaurantAnalyticsContent({
  period,
  currency,
  restaurantId,
  restaurantSlug,
}: {
  period: AnalyticsPeriod;
  currency?: string;
  restaurantId: string;
  restaurantSlug: string;
}) {
  const analytics = await getRestaurantAnalytics(
    restaurantId,
    period,
    undefined,
    currency,
  );
  const date = (d: Date) => d.toLocaleDateString("fa-IR",{ timeZone:analytics.restaurant.timezone });
  const feedback = await getOrderFeedbackReport(restaurantId, analytics.periodRange);
  const money = (value: number) =>
    formatMoneyFromMinorUnits(value, {
      currency: analytics.reportCurrency,
      locale: analytics.restaurant.locale,
    });

  return (
    <div className="space-y-8">
      <p className="text-sm text-muted-foreground">بازهٔ گزارش از {date(analytics.periodRange.gte)} تا {date(new Date(analytics.periodRange.lt.getTime()-1))} · بر اساس تاریخ دریافت و برگشت</p>
      <section className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <div className="flex items-center gap-2 text-sm font-medium text-primary">
            <BarChart3 className="size-4" />
            تحلیل عملکرد
          </div>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            گزارش رستوران {analytics.restaurant.name}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            نمای خواندنی درآمد، سفارش‌ها و عملکرد آیتم‌های منو بر اساس اطلاعات
            ثبت‌شده در سیستم.
          </p>
        </div>
        <PeriodFilter period={period} currency={analytics.reportCurrency} restaurantSlug={restaurantSlug} />
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Link className="rounded-lg border px-3 py-2 text-sm text-primary" href={`/dashboard/${restaurantSlug}/analytics/menu`}>بازدید و تبدیل منو</Link>
        <nav aria-label="واحد پول گزارش" className="flex flex-wrap gap-2">
          {analytics.currencyOptions.map(unit => <Link key={unit} href={`/dashboard/${restaurantSlug}/analytics?period=${period}&currency=${encodeURIComponent(unit)}`}
            aria-current={unit === analytics.reportCurrency ? "page" : undefined}
            className={cn("rounded-lg border px-3 py-2 text-sm", unit === analytics.reportCurrency && "border-primary bg-primary/10 text-primary")}>
            {SUPPORTED_CURRENCIES.find(option => option.value === unit)?.label ?? unit}
          </Link>)}
        </nav>
        {analytics.unknownCurrencyOrderCount > 0 ? <Link className="text-sm underline" href={`/dashboard/${restaurantSlug}/orders?currencyReview=1`}>{formatLocalizedNumber(analytics.unknownCurrencyOrderCount)} سفارش با واحد پول نامشخص در این بازه</Link> : null}
      </div>

      <OrderFeedbackReportCard report={feedback} timeZone={analytics.restaurant.timezone} />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          icon={CircleDollarSign}
          label="درآمد امروز"
          value={money(analytics.revenue.today)}
        />
        <MetricCard
          icon={CreditCard}
          label="درآمد ۷ روز اخیر"
          value={money(analytics.revenue.week)}
        />
        <MetricCard
          icon={Banknote}
          label="درآمد ماه شمسی جاری"
          value={money(analytics.revenue.month)}
        />
        <MetricCard
          icon={ShoppingBag}
          label={`میانگین ارزش سفارش · ${analytics.periodLabel}`}
          value={money(analytics.orders.averageValue)}
        />
      </section>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(320px,1fr)]">
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>روند درآمد</CardTitle>
              <CardDescription className="mt-2">
                درآمد پرداخت‌های موفق در {analytics.periodLabel}
              </CardDescription>
            </div>
            <p className="text-lg font-semibold text-primary">
              {money(analytics.revenue.selected)}
            </p>
          </CardHeader>
          <CardContent>
            <RevenueLineChart
              data={analytics.revenue.daily}
              formatValue={money}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>ترکیب روش پرداخت</CardTitle>
            <CardDescription>
              سهم پرداخت‌های موفق آنلاین، نقدی و کارتخوان در {analytics.periodLabel}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <RevenueSplit
              cash={analytics.revenue.cash}
              card={analytics.revenue.card}
              formatValue={money}
              online={analytics.revenue.online}
              wallet={analytics.revenue.wallet}
              deposit={analytics.revenue.deposit}
              movements={analytics.revenue.movements}
              other={analytics.revenue.other}
            />
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>وضعیت پرداخت سفارش‌ها</CardTitle>
            <CardDescription>
              وضعیت فعلی سفارش‌های ایجادشده در {analytics.periodLabel}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <OrderStatusSummary analytics={analytics} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>ورودی سفارش‌ها</CardTitle>
            <CardDescription>
              تفکیک سفارش دارای میز و سفارش آزاد
            </CardDescription>
          </CardHeader>
          <CardContent>
            <OrderModeSummary analytics={analytics} />
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <MenuPerformanceCard
          description={`پرفروش‌ترین آیتم‌ها در ${analytics.periodLabel}`}
          emptyMessage="در این بازه فروش ثبت‌شده‌ای وجود ندارد."
          icon={ArrowUpRight}
          items={analytics.menu.topSelling}
          title="پرفروش‌ترین آیتم‌ها"
        />
        <MenuPerformanceCard
          description={`آیتم‌های کم‌فروش در ${analytics.periodLabel}`}
          emptyMessage="هنوز آیتمی در منو ثبت نشده است."
          icon={ArrowDownRight}
          items={analytics.menu.leastSelling}
          title="کم‌فروش‌ترین آیتم‌ها"
        />
      </section>
    </div>
  );
}

function PeriodFilter({
  period,
  currency,
  restaurantSlug,
}: {
  period: AnalyticsPeriod;
  currency: string;
  restaurantSlug: string;
}) {
  return (
    <div className="inline-flex rounded-xl border bg-card p-1 shadow-sm">
      {analyticsPeriods.map((item) => (
        <Link
          className={cn(
            "rounded-lg px-4 py-2 text-sm font-medium transition-colors",
            period === item
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
          href={`/dashboard/${restaurantSlug}/analytics?period=${item}&currency=${encodeURIComponent(currency)}`}
          key={item}
        >
          {periodLabels[item]}
        </Link>
      ))}
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof CircleDollarSign;
  label: string;
  value: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-4 p-5">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="mt-3 truncate text-xl font-semibold" dir="auto">
            {value}
          </p>
        </div>
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <Icon className="size-5" />
        </span>
      </CardContent>
    </Card>
  );
}

function RevenueLineChart({
  data,
  formatValue,
}: {
  data: RestaurantAnalytics["revenue"]["daily"];
  formatValue: (value: number) => string;
}) {
  const width = 760;
  const height = 230;
  const paddingX = 26;
  const paddingY = 24;
  const max = Math.max(...data.map(({ value }) => value), 1);
  const chartWidth = width - paddingX * 2;
  const chartHeight = height - paddingY * 2;
  const points = data.map((item, index) => ({
    ...item,
    x:
      data.length === 1
        ? width / 2
        : paddingX + (index / (data.length - 1)) * chartWidth,
    y: paddingY + chartHeight - (item.value / max) * chartHeight,
  }));
  const path = points
    .map(({ x, y }, index) => `${index === 0 ? "M" : "L"} ${x} ${y}`)
    .join(" ");
  const labelStep = Math.max(1, Math.ceil(data.length / 7));

  return (
    <div>
      <div className="h-[250px] w-full">
        <svg
          aria-label="نمودار درآمد روزانه"
          className="h-full w-full overflow-visible"
          preserveAspectRatio="none"
          role="img"
          viewBox={`0 0 ${width} ${height}`}
        >
          {[0, 1, 2, 3].map((line) => {
            const y = paddingY + (line / 3) * chartHeight;
            return (
              <line
                className="text-border"
                key={line}
                stroke="currentColor"
                strokeDasharray="4 7"
                strokeWidth="1"
                x1={paddingX}
                x2={width - paddingX}
                y1={y}
                y2={y}
              />
            );
          })}
          <path
            className="text-primary"
            d={path}
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="4"
            vectorEffect="non-scaling-stroke"
          />
          {points.map((point) => (
            <circle
              className="text-primary"
              cx={point.x}
              cy={point.y}
              fill="currentColor"
              key={point.key}
              r="4"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
      </div>
      <div
        className="grid gap-2 text-xs text-muted-foreground"
        style={{
          gridTemplateColumns: `repeat(${Math.ceil(data.length / labelStep)}, minmax(0, 1fr))`,
        }}
      >
        {data
          .filter(
            (_, index) =>
              index % labelStep === 0 || index === data.length - 1,
          )
          .map((item) => (
            <span className="truncate text-center" key={item.key}>
              {item.label}
            </span>
          ))}
      </div>
      <p className="mt-4 text-xs text-muted-foreground">
        بیشترین درآمد روزانه:{" "}
        <strong className="font-medium text-foreground">
          {formatValue(max === 1 && data.every(({ value }) => value === 0) ? 0 : max)}
        </strong>
      </p>
    </div>
  );
}

function RevenueSplit({
  cash,
  card,
  formatValue,
  online,
  other, wallet, deposit, movements,
}: {
  cash: number;
  card: number;
  formatValue: (value: number) => string;
  online: number;
  other: number; wallet:number; deposit:number; movements:number;
}) {
  const total = [cash,card,online,other,wallet,deposit].reduce((n,v)=>n+Math.abs(v),0);
  const percentage = (value: number) => total > 0 ? Math.round((Math.abs(value) / total) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex h-3 overflow-hidden rounded-full bg-muted">
        <div
          className="bg-primary transition-[width]"
          style={{ width: `${total > 0 ? (online / total) * 100 : 0}%` }}
        />
        <div
          className="bg-primary/35 transition-[width]"
          style={{ width: `${total > 0 ? (cash / total) * 100 : 0}%` }}
        />
        <div className="bg-primary/65 transition-[width]" style={{ width: `${total > 0 ? (card / total) * 100 : 0}%` }} />
        <div className="bg-foreground/25 transition-[width]" style={{ width: `${total > 0 ? (other / total) * 100 : 0}%` }} />
        <div className="h-full bg-emerald-500" style={{width:percentage(wallet)+"%"}} />
        <div className="h-full bg-sky-500" style={{width:percentage(deposit)+"%"}} />
      </div>
      <SplitRow icon={ReceiptText} label="کیف پول" percentage={percentage(wallet)} value={formatValue(wallet)} />
      <SplitRow icon={ReceiptText} label="بیعانهٔ مصرف‌شده" percentage={percentage(deposit)} value={formatValue(deposit)} />
      <SplitRow
        icon={CreditCard}
        label="پرداخت آنلاین"
        percentage={percentage(online)}
        value={formatValue(online)}
      />
      <SplitRow
        icon={Banknote}
        label="پرداخت نقدی"
        percentage={percentage(cash)}
        value={formatValue(cash)}
      />
      <SplitRow icon={CreditCard} label="کارتخوان حضوری" percentage={percentage(card)} value={formatValue(card)} />
      {other !== 0 ? <SplitRow icon={ReceiptText} label="سایر" percentage={percentage(other)} value={formatValue(other)} /> : null}
      {movements === 0 ? (
        <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
          پرداخت موفقی در این بازه ثبت نشده است.
        </p>
      ) : null}
    </div>
  );
}

function SplitRow({
  icon: Icon,
  label,
  percentage,
  value,
}: {
  icon: typeof CreditCard;
  label: string;
  percentage: number;
  value: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <span className="grid size-9 place-items-center rounded-lg bg-muted text-primary">
          <Icon className="size-4" />
        </span>
        <div>
          <p className="text-sm font-medium">{label}</p>
          <p className="text-xs text-muted-foreground">{percentage}٪ از مجموع قدرمطلق خالص روش‌ها</p>
        </div>
      </div>
      <p className="font-semibold" dir="auto">
        {value}
      </p>
    </div>
  );
}

function OrderStatusSummary({
  analytics,
}: {
  analytics: RestaurantAnalytics;
}) {
  const statuses = [
    {
      className: "bg-primary",
      label: "پرداخت‌شده",
      value: analytics.orders.byPaymentState.paid,
    },
    {
      className: "bg-primary/55",
      label: "در انتظار",
      value: analytics.orders.byPaymentState.pending,
    },
    {
      className: "bg-destructive",
      label: "ناموفق",
      value: analytics.orders.byPaymentState.failed,
    },
  ];
  const max = Math.max(...statuses.map(({ value }) => value), 1);

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-3xl font-semibold">
            {formatLocalizedNumber(analytics.orders.total, {
              locale: analytics.restaurant.locale,
            })}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">کل سفارش‌ها</p>
        </div>
        <ReceiptText className="size-8 text-primary" />
      </div>
      <div className="space-y-4">
        {statuses.map((status) => (
          <div key={status.label}>
            <div className="mb-2 flex items-center justify-between text-sm">
              <span>{status.label}</span>
              <span className="font-semibold">{status.value}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className={cn("h-full rounded-full", status.className)}
                style={{ width: `${(status.value / max) * 100}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function OrderModeSummary({
  analytics,
}: {
  analytics: RestaurantAnalytics;
}) {
  const { byEntryMode } = analytics.orders;

  return (
    <div className="space-y-4">
      <ModeRow
        icon={Table2}
        label="سفارش دارای میز"
        value={byEntryMode.table}
      />
      <ModeRow
        icon={ShoppingBag}
        label="سفارش آزاد"
        value={byEntryMode.open}
      />
      <ModeRow
        icon={Clock3}
        label="فعالیت در حالت ترکیبی فعلی"
        value={byEntryMode.hybridConfigured}
      />
      <div className="rounded-xl border border-dashed bg-muted/30 p-4 text-xs leading-5 text-muted-foreground">
        نوع ورود TABLE و OPEN از اتصال واقعی هر سفارش به میز محاسبه می‌شود.
        چون مدل فعلی سفارش snapshot تاریخی تنظیم HYBRID ندارد، عدد حالت ترکیبی فقط
        زمانی نمایش داده می‌شود که تنظیم فعلی رستوران HYBRID باشد.
      </div>
    </div>
  );
}

function ModeRow({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Table2;
  label: string;
  value: number;
}) {
  return (
    <div className="flex items-center justify-between rounded-xl border p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
          <Icon className="size-4" />
        </span>
        <span className="text-sm font-medium">{label}</span>
      </div>
      <Badge variant="secondary">{formatLocalizedNumber(value)}</Badge>
    </div>
  );
}

function MenuPerformanceCard({
  description,
  emptyMessage,
  icon: Icon,
  items,
  title,
}: {
  description: string;
  emptyMessage: string;
  icon: typeof ArrowUpRight;
  items: Array<{ id: string; name: string; quantity: number }>;
  title: string;
}) {
  const max = Math.max(...items.map(({ quantity }) => quantity), 1);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-5 text-primary" />
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {items.length > 0 ? (
          <div className="space-y-4">
            {items.map((item, index) => (
              <div key={item.id}>
                <div className="mb-2 flex items-center justify-between gap-4 text-sm">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted text-xs font-semibold text-muted-foreground">
                      {index + 1}
                    </span>
                    <span className="truncate font-medium">{item.name}</span>
                  </div>
                  <span className="shrink-0 text-muted-foreground">
                    {formatLocalizedNumber(item.quantity)} عدد
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${(item.quantity / max) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed p-8 text-center">
            <ShoppingBag className="mx-auto size-7 text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">{emptyMessage}</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
