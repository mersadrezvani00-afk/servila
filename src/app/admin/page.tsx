import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowUpLeft,
  Building2,
  Check,
  CircleDollarSign,
  Clock3,
  CreditCard,
  Database,
  Gauge,
  Radio,
  Server,
  ShieldAlert,
  UserRoundCheck,
  Users,
  X,
} from "lucide-react";

import { setRestaurantStatus } from "@/app/admin/actions";
import { ActionMenu, ActionMenuLink, ActionMenuSection } from "@/components/admin/action-menu";
import { ActivityFeed, type ActivityItem } from "@/components/admin/activity-feed";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { FlashBanner } from "@/components/admin/flash-banner";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  formatLocalizedDateTime,
  formatLocalizedNumber,
  formatMoneyFromMinorUnits,
} from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";
import { cn } from "@/lib/utils";

type SearchParams = Promise<{ flashType?: "success" | "error" | "info"; flashMessage?: string }>;

export default async function AdminOverviewPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireAdminCrossTenantAccess("View platform-wide admin overview");
  const flash = await searchParams;
  const startedAt = performance.now();
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const last24Hours = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const last7Days = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);

  const [
    activeRestaurants,
    suspendedRestaurants,
    monthlyRevenue,
    failedPaymentsCount,
    recentRestaurants,
    failedPayments,
    pastDueSubscriptions,
    usersWithoutAccess,
    recentLogs,
    recentNotifications,
    paymentsForWidgets,
    restaurantsForGrowth,
  ] = await Promise.all([
    prisma.restaurant.count({ where: { status: "ACTIVE" } }),
    prisma.restaurant.count({ where: { status: { in: ["SUSPENDED", "ARCHIVED"] } } }),
    prisma.payment.aggregate({
      where: { status: "SUCCEEDED", createdAt: { gte: monthStart } },
      _sum: { amountInCents: true },
    }),
    prisma.payment.count({ where: { status: "FAILED" } }),
    prisma.restaurant.findMany({
      where: { createdAt: { gte: last24Hours } },
      orderBy: { createdAt: "desc" },
      take: 4,
      select: { id: true, name: true, slug: true, status: true, createdAt: true },
    }),
    prisma.payment.findMany({
      where: { status: "FAILED" },
      orderBy: { createdAt: "desc" },
      take: 4,
      include: { restaurant: { select: { id: true, name: true, slug: true } } },
    }),
    prisma.subscription.findMany({
      where: { status: "PAST_DUE" },
      orderBy: { updatedAt: "desc" },
      take: 4,
      include: {
        restaurant: { select: { id: true, name: true, slug: true } },
        plan: { select: { name: true } },
      },
    }),
    prisma.user.findMany({
      where: { role: "USER", restaurantUsers: { none: {} } },
      orderBy: { createdAt: "desc" },
      take: 4,
      select: { id: true, name: true, email: true, createdAt: true },
    }),
    prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 24,
      include: {
        actor: { select: { name: true, email: true } },
        restaurant: { select: { id: true, name: true } },
      },
    }),
    prisma.notification.findMany({
      where: { roleTarget: "SUPER_ADMIN", createdAt: { gte: last24Hours } },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.payment.findMany({
      where: { createdAt: { gte: last7Days } },
      select: { createdAt: true, amountInCents: true, status: true },
    }),
    prisma.restaurant.findMany({
      where: { createdAt: { gte: last7Days } },
      select: { createdAt: true },
    }),
  ]);

  const queryLatency = Math.max(Math.round(performance.now() - startedAt), 1);
  const pendingActions =
    recentRestaurants.length +
    failedPayments.length +
    pastDueSubscriptions.length +
    usersWithoutAccess.length;
  const successfulPayments = paymentsForWidgets.filter((payment) => payment.status === "SUCCEEDED");
  const paymentSuccessRate = paymentsForWidgets.length
    ? Math.round((successfulPayments.length / paymentsForWidgets.length) * 100)
    : 100;
  const errorAlerts = recentNotifications.filter((notification) => notification.type === "ERROR").length;
  const alertErrorRate = recentNotifications.length
    ? Math.round((errorAlerts / recentNotifications.length) * 100)
    : 0;
  const revenueSeries = buildDailySeries(
    successfulPayments,
    (row) => row.amountInCents,
  );
  const restaurantSeries = buildDailySeries(restaurantsForGrowth, () => 1);
  const activityItems: ActivityItem[] = recentLogs.map((log) => ({
    action: formatAction(log.action),
    actor: log.actor?.name ?? log.actor?.email ?? "System",
    createdAt: formatLocalizedDateTime(log.createdAt),
    entityType: log.entityType,
    id: log.id,
    metadata: log.metadata ? JSON.stringify(log.metadata, null, 2) : null,
    restaurant: log.restaurant?.name ?? null,
    restaurantHref: log.restaurant ? `/admin/restaurants/${log.restaurant.id}` : null,
    severity: getSeverity(log.action),
    type: getActivityType(log.entityType, log.action),
  }));

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-10">
      <FlashBanner message={flash.flashMessage} type={flash.flashType} />

      <section className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <div className="flex items-center gap-2 text-sm font-medium text-primary">
            <span className="size-2 animate-pulse rounded-full bg-primary" />
            کنترل زنده پلتفرم
          </div>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground">مرکز فرمان مدیریت</h1>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-muted-foreground">
            وضعیت کسب‌وکار، صف تصمیم‌ها و سلامت سرویس‌ها را از یک نمای عملیاتی مدیریت کنید.
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild className="rounded-xl bg-primary text-white hover:opacity-90">
            <Link href="/admin/restaurants">مدیریت عملیات</Link>
          </Button>
          <Button asChild className="rounded-xl" variant="outline">
            <Link href="/admin/settings">تنظیمات سیستم</Link>
          </Button>
        </div>
      </section>

      <section>
        <SectionHeading
          eyebrow="Overview"
          title="شاخص‌های تصمیم‌گیری"
          description="چهار عددی که اکنون به توجه مدیر نیاز دارند."
        />
        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            href="/admin/restaurants?status=ACTIVE"
            icon={Building2}
            label="رستوران‌های فعال"
            value={formatLocalizedNumber(activeRestaurants)}
          />
          <KpiCard
            href="/admin/payments?status=SUCCEEDED"
            icon={CircleDollarSign}
            label="درآمد ماه جاری"
            value={formatMoneyFromMinorUnits(monthlyRevenue._sum.amountInCents ?? 0)}
          />
          <KpiCard
            href="/admin/payments?status=FAILED"
            icon={CreditCard}
            label="پرداخت‌های ناموفق"
            tone={failedPaymentsCount ? "danger" : "default"}
            value={formatLocalizedNumber(failedPaymentsCount)}
          />
          <KpiCard
            href="#action-center"
            icon={ShieldAlert}
            label="اقدامات در انتظار"
            tone={pendingActions ? "warning" : "default"}
            value={formatLocalizedNumber(pendingActions)}
          />
        </div>
      </section>

      <section className="scroll-mt-24" id="action-center">
        <div className="rounded-xl border border-primary/15 bg-card shadow-md">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border px-5 py-5 sm:px-6">
            <div>
              <div className="flex items-center gap-2">
                <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
                  <Activity className="size-4" />
                </span>
                <h2 className="text-lg font-semibold">Admin Action Queue</h2>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">مهم‌ترین تصمیم‌های عملیاتی، مرتب‌شده بر اساس فوریت</p>
            </div>
            <Badge className="bg-primary text-white">{formatLocalizedNumber(pendingActions)} مورد باز</Badge>
          </div>
          <div className="divide-y divide-black/[0.06]">
            {recentRestaurants.map((restaurant) => (
              <QueueRow
                key={`restaurant-${restaurant.id}`}
                description={`ثبت‌شده در ${formatLocalizedDateTime(restaurant.createdAt)} · وضعیت فعلی ${restaurant.status}`}
                icon={Building2}
                priority="info"
                title={`بررسی رستوران جدید: ${restaurant.name}`}
              >
                <Button asChild size="sm" variant="outline">
                  <Link href={`/admin/restaurants/${restaurant.id}`}>مشاهده</Link>
                </Button>
                <ActionForm action={setRestaurantStatus}>
                  <input name="id" type="hidden" value={restaurant.id} />
                  <input name="status" type="hidden" value="ACTIVE" />
                  <input name="returnTo" type="hidden" value="/admin" />
                  <Button className="bg-primary text-white hover:opacity-90" size="sm" type="submit">
                    <Check className="size-3.5" />
                    تأیید
                  </Button>
                </ActionForm>
                <ActionForm action={setRestaurantStatus}>
                  <input name="id" type="hidden" value={restaurant.id} />
                  <input name="status" type="hidden" value="SUSPENDED" />
                  <input name="returnTo" type="hidden" value="/admin" />
                  <ConfirmSubmitButton
                    confirmMessage={`دسترسی ${restaurant.name} تا بررسی مجدد متوقف می‌شود.`}
                    size="sm"
                    variant="outline"
                  >
                    <X className="size-3.5" />
                    رد
                  </ConfirmSubmitButton>
                </ActionForm>
                <QueueMenu restaurantId={restaurant.id} />
              </QueueRow>
            ))}

            {failedPayments.map((payment) => (
              <QueueRow
                key={`payment-${payment.id}`}
                description={`${payment.restaurant.name} · ${formatMoneyFromMinorUnits(payment.amountInCents, { currency: payment.currency })} · ${payment.failureReason ?? "علت ثبت نشده"}`}
                icon={CreditCard}
                priority="critical"
                title="پرداخت ناموفق؛ نیازمند بررسی یا retry"
              >
                <Button asChild size="sm" variant="outline">
                  <Link href={`/admin/payments?q=${payment.id}`}>بررسی پرداخت</Link>
                </Button>
                <Button asChild className="bg-foreground text-white hover:opacity-90" size="sm">
                  <Link href={`/admin/restaurants/${payment.restaurant.id}`}>رستوران</Link>
                </Button>
              </QueueRow>
            ))}

            {pastDueSubscriptions.map((subscription) => (
              <QueueRow
                key={`subscription-${subscription.id}`}
                description={`${subscription.restaurant.name} · پلن ${subscription.plan.name} · سررسید ${formatLocalizedDateTime(subscription.currentPeriodEnd)}`}
                icon={Clock3}
                priority="warning"
                title="اشتراک معوق یا نیازمند تمدید"
              >
                <Button asChild size="sm" variant="outline">
                  <Link href={`/admin/restaurants/${subscription.restaurant.id}`}>مدیریت اشتراک</Link>
                </Button>
                <Button asChild size="sm" variant="ghost">
                  <Link href="/admin/payments">پرداخت‌ها</Link>
                </Button>
              </QueueRow>
            ))}

            {usersWithoutAccess.map((user) => (
              <QueueRow
                key={`user-${user.id}`}
                description={`${user.email} · ثبت‌نام ${formatLocalizedDateTime(user.createdAt)}`}
                icon={UserRoundCheck}
                priority="info"
                title="کاربر بدون دسترسی رستوران"
              >
                <Button asChild size="sm" variant="outline">
                  <Link href={`/admin/users?q=${encodeURIComponent(user.email)}`}>بررسی کاربر</Link>
                </Button>
              </QueueRow>
            ))}

            {pendingActions === 0 ? (
              <div className="px-6 py-14 text-center">
                <span className="mx-auto grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Check className="size-5" />
                </span>
                <p className="mt-4 font-medium">صف اقدامات خالی است</p>
                <p className="mt-1 text-sm text-muted-foreground">در حال حاضر تصمیم فوری ثبت نشده است.</p>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section>
        <SectionHeading
          eyebrow="Smart widgets"
          title="روندهای کلیدی"
          description="نمای فشرده هفت روز اخیر برای تشخیص تغییرات مهم."
        />
        <div className="mt-5 grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
          <TrendWidget
            description="پرداخت‌های موفق در ۷ روز اخیر"
            formatValue={(value) => formatMoneyFromMinorUnits(value)}
            series={revenueSeries}
            title="روند درآمد"
          />
          <TrendWidget
            description="رستوران‌های اضافه‌شده در ۷ روز اخیر"
            series={restaurantSeries}
            title="رشد رستوران"
          />
          <GaugeWidget
            description={`${formatLocalizedNumber(successfulPayments.length)} پرداخت موفق از ${formatLocalizedNumber(paymentsForWidgets.length)}`}
            title="نرخ موفقیت پرداخت"
            value={paymentSuccessRate}
          />
          <RatioWidget
            active={activeRestaurants}
            inactive={suspendedRestaurants}
            title="فعال در برابر غیرفعال"
          />
        </div>
      </section>

      <section className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <SectionHeading
            eyebrow="Activity feed"
            title="فعالیت‌های اخیر"
            description="فیلتر، بررسی جزئیات و دسترسی به اقدام مرتبط."
          />
          <ActivityFeed items={activityItems} />
        </div>

        <div className="space-y-5">
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm sm:p-6">
            <SectionHeading
              eyebrow="Risk & alerts"
              title="ریسک‌های فعال"
              description="هشدارهای واقعی ثبت‌شده برای مدیر کل."
            />
            <div className="mt-5 space-y-3">
              {recentNotifications.slice(0, 6).map((notification) => (
                <AlertRow
                  key={notification.id}
                  description={notification.message}
                  severity={
                    notification.type === "ERROR"
                      ? "critical"
                      : notification.type === "WARNING"
                        ? "warning"
                        : "info"
                  }
                  title={notification.title}
                />
              ))}
              {recentNotifications.length === 0 ? (
                <AlertRow description="در ۲۴ ساعت اخیر هشدار مدیریتی ثبت نشده است." severity="info" title="وضعیت پایدار" />
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <section>
        <SectionHeading
          eyebrow="System health"
          title="سلامت سیستم"
          description="سیگنال‌های قابل اندازه‌گیری بدون افزودن telemetry یا سرویس backend جدید."
        />
        <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <HealthMetric
            icon={Gauge}
            label="Admin data latency"
            status={queryLatency < 800 ? "سالم" : "کند"}
            value={`${formatLocalizedNumber(queryLatency)} ms`}
          />
          <HealthMetric icon={Radio} label="SSE channels" status="پیکربندی‌شده" value="۲ endpoint" />
          <HealthMetric
            icon={Database}
            label="Redis"
            status={process.env.REDIS_URL ? "متصل" : "پیکربندی نشده"}
            value={process.env.REDIS_URL ? "Online" : "N/A"}
          />
          <HealthMetric
            icon={AlertTriangle}
            label="Alert error rate"
            status={alertErrorRate > 20 ? "نیازمند بررسی" : "عادی"}
            value={`${formatLocalizedNumber(alertErrorRate)}٪`}
          />
          <HealthMetric icon={Users} label="Active sessions" status="Stateless JWT" value="Telemetry ندارد" />
        </div>
      </section>
    </div>
  );
}

function SectionHeading({
  description,
  eyebrow,
  title,
}: {
  description: string;
  eyebrow: string;
  title: string;
}) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">{eyebrow}</p>
      <h2 className="mt-2 text-xl font-semibold text-foreground">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
    </div>
  );
}

function KpiCard({
  href,
  icon: Icon,
  label,
  tone = "default",
  value,
}: {
  href: string;
  icon: typeof Building2;
  label: string;
  tone?: "default" | "warning" | "danger";
  value: string;
}) {
  return (
    <Link
      className="group rounded-xl border border-border bg-card p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-md"
      href={href}
    >
      <div className="flex items-start justify-between gap-3">
        <span
          className={cn(
            "grid size-10 place-items-center rounded-xl",
            tone === "default" && "bg-primary/10 text-primary",
            tone === "warning" && "bg-amber-50 text-amber-600",
            tone === "danger" && "bg-red-50 text-red-600",
          )}
        >
          <Icon className="size-4" />
        </span>
        <ArrowUpLeft className="size-4 text-muted-foreground/50 transition-colors group-hover:text-primary" />
      </div>
      <p className="mt-6 text-2xl font-semibold tracking-tight text-foreground">{value}</p>
      <p className="mt-1.5 text-sm text-muted-foreground">{label}</p>
    </Link>
  );
}

function QueueRow({
  children,
  description,
  icon: Icon,
  priority,
  title,
}: {
  children: React.ReactNode;
  description: string;
  icon: typeof CreditCard;
  priority: "critical" | "warning" | "info";
  title: string;
}) {
  return (
    <div className="flex flex-col gap-4 px-5 py-5 sm:px-6 xl:flex-row xl:items-center">
      <span
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-xl",
          priority === "critical" && "bg-red-50 text-red-600",
          priority === "warning" && "bg-amber-50 text-amber-600",
          priority === "info" && "bg-muted text-muted-foreground",
        )}
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-foreground">{title}</p>
        <p className="mt-1 truncate text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function QueueMenu({ restaurantId }: { restaurantId: string }) {
  return (
    <ActionMenu label="اقدامات بیشتر">
      <ActionMenuSection>
        <ActionMenuLink href={`/admin/restaurants/${restaurantId}`}>جزئیات کامل</ActionMenuLink>
        <ActionMenuLink href="/admin/settings">مشاهده لاگ سیستم</ActionMenuLink>
      </ActionMenuSection>
    </ActionMenu>
  );
}

function TrendWidget({
  description,
  formatValue = formatLocalizedNumber,
  series,
  title,
}: {
  description: string;
  formatValue?: (value: number) => string;
  series: Array<{ label: string; value: number }>;
  title: string;
}) {
  const max = Math.max(...series.map((item) => item.value), 1);
  const total = series.reduce((sum, item) => sum + item.value, 0);
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <p className="text-sm font-semibold">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      <p className="mt-5 text-xl font-semibold">{formatValue(total)}</p>
      <div className="mt-5 flex h-24 items-end gap-2">
        {series.map((item) => (
          <div className="flex h-full flex-1 flex-col justify-end gap-2" key={item.label}>
            <span
              className="min-h-1 rounded-t-md bg-primary transition-all"
              style={{ height: `${Math.max((item.value / max) * 100, 4)}%`, opacity: item.value ? 0.45 + (item.value / max) * 0.55 : 0.12 }}
              title={`${item.label}: ${formatValue(item.value)}`}
            />
            <span className="text-center text-[9px] text-muted-foreground/70">{item.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function GaugeWidget({
  description,
  title,
  value,
}: {
  description: string;
  title: string;
  value: number;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <p className="text-sm font-semibold">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      <div className="mt-7 flex items-center justify-center">
        <div
          className="grid size-32 place-items-center rounded-full"
          style={{
            background: `conic-gradient(var(--primary) ${value * 3.6}deg, var(--muted) 0deg)`,
          }}
        >
          <div className="grid size-24 place-items-center rounded-full bg-card">
            <span className="text-2xl font-semibold">{formatLocalizedNumber(value)}٪</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function RatioWidget({
  active,
  inactive,
  title,
}: {
  active: number;
  inactive: number;
  title: string;
}) {
  const total = active + inactive || 1;
  const activePercent = Math.round((active / total) * 100);
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <p className="text-sm font-semibold">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">وضعیت فعلی تمام رستوران‌ها</p>
      <div className="mt-8 flex h-3 overflow-hidden rounded-full bg-muted">
        <span className="bg-primary" style={{ width: `${activePercent}%` }} />
      </div>
      <div className="mt-6 grid grid-cols-2 gap-3">
        <div className="rounded-lg bg-primary/10 p-3">
          <p className="text-xl font-semibold text-primary">{formatLocalizedNumber(active)}</p>
          <p className="mt-1 text-xs text-muted-foreground">فعال</p>
        </div>
        <div className="rounded-lg bg-muted p-3">
          <p className="text-xl font-semibold">{formatLocalizedNumber(inactive)}</p>
          <p className="mt-1 text-xs text-muted-foreground">غیرفعال</p>
        </div>
      </div>
    </div>
  );
}

function AlertRow({
  description,
  severity,
  title,
}: {
  description: string;
  severity: "critical" | "warning" | "info";
  title: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border p-4",
        severity === "critical" && "border-red-100 bg-red-50/70",
        severity === "warning" && "border-amber-100 bg-amber-50/70",
        severity === "info" && "border-border bg-muted/40",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "mt-1 size-2 shrink-0 rounded-full",
            severity === "critical" && "bg-red-500",
            severity === "warning" && "bg-amber-500",
            severity === "info" && "bg-muted-foreground",
          )}
        />
        <div>
          <p className="text-sm font-medium">{title}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
        </div>
      </div>
    </div>
  );
}

function HealthMetric({
  icon: Icon,
  label,
  status,
  value,
}: {
  icon: typeof Server;
  label: string;
  status: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-foreground p-5 text-background shadow-md">
      <div className="flex items-center justify-between">
        <Icon className="size-4 text-primary" />
        <span className="size-1.5 animate-pulse rounded-full bg-primary" />
      </div>
      <p className="mt-6 text-lg font-semibold">{value}</p>
      <p className="mt-1 text-xs text-white/50">{label}</p>
      <p className="mt-4 border-t border-white/10 pt-3 text-[11px] text-white/65">{status}</p>
    </div>
  );
}

function buildDailySeries<T extends { createdAt: Date }>(
  rows: T[],
  getValue: (row: T) => number,
) {
  const result: Array<{ key: string; label: string; value: number }> = [];
  const today = new Date();
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setDate(today.getDate() - offset);
    const key = date.toISOString().slice(0, 10);
    result.push({
      key,
      label: new Intl.DateTimeFormat("fa-IR", { weekday: "narrow" }).format(date),
      value: 0,
    });
  }
  const map = new Map(result.map((item) => [item.key, item]));
  for (const row of rows) {
    const item = map.get(new Date(row.createdAt).toISOString().slice(0, 10));
    if (item) item.value += getValue(row);
  }
  return result.map(({ label, value }) => ({ label, value }));
}

function getActivityType(entityType: string, action: string): ActivityItem["type"] {
  const value = `${entityType} ${action}`.toLowerCase();
  if (value.includes("payment") || value.includes("subscription")) return "payment";
  if (value.includes("restaurant")) return "restaurant";
  if (value.includes("user") || value.includes("access")) return "user";
  return "system";
}

function getSeverity(action: string): ActivityItem["severity"] {
  const value = action.toLowerCase();
  if (value.includes("delete") || value.includes("suspend") || value.includes("failed")) return "critical";
  if (value.includes("cancel") || value.includes("archive") || value.includes("warning")) return "warning";
  return "info";
}

function formatAction(action: string) {
  return action
    .replaceAll(".", " · ")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}
