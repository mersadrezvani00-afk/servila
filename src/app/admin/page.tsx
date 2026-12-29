import {planEntitlementWhere} from "@/lib/subscriptions";
import {RegistrationFunnel} from "@/components/registration-funnel";
import Link from "next/link";
import { AlertTriangle, Building2, CalendarClock, Check, CircleDollarSign, Clock3, CreditCard, Database, Gauge, ListChecks, Radio, Store, UserRound, UserRoundCheck, Users, X, type LucideIcon } from "lucide-react";

import { setRestaurantStatus } from "@/app/admin/actions";
import { ActionMenu, ActionMenuLink, ActionMenuSection } from "@/components/admin/action-menu";
import { ActivityFeed, type ActivityItem } from "@/components/admin/activity-feed";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { FlashBanner } from "@/components/admin/flash-banner";
import { DashboardDetails } from "@/components/dashboard/dashboard-details";
import { DashboardOverview } from "@/components/dashboard/dashboard-overview";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { amountByCurrency, dashboardCalendar, dashboardRevenueSeries, primaryDashboardMoney } from "@/lib/dashboard-overview";
import { formatDisplayLabel, formatLocalizedDateTime, formatLocalizedNumber, formatMoneyFromMinorUnits } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { shiftCalendarDate } from "@/lib/restaurant-dates";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";
import { cn } from "@/lib/utils";

type SearchParams = Promise<{ flashType?: "success" | "error" | "info"; flashMessage?: string }>;

export default async function AdminOverviewPage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdminCrossTenantAccess("View platform-wide admin overview");
  const flash = await searchParams;
  const startedAt = performance.now();
  const now = new Date();
  const dates = dashboardCalendar(now);
  const last24Hours = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const last7Days = dates.calendar.startOfDay(shiftCalendarDate(dates.calendar.dateAt(now), -6));
  const subscriptionRange = { gte: dates.monthStart < dates.start ? dates.monthStart : dates.start, lt: dates.end };
  const failed = { status: "FAILED" as const };
  const overdue = { status: "PAST_DUE" as const };
  const noAccess = { role: "USER" as const, restaurantUsers: { none: {} } };
  const recentlyCreated = { createdAt: { gte: last24Hours } };

  const [
    activeRestaurants, suspendedRestaurants, subscriptionPayments, failedToday, failedPaymentsCount,
    overdueCount, noAccessCount, newRestaurantCount, newThisMonth, recentRestaurants, restaurantDirectory,
    failedPayments, pastDueSubscriptions, usersWithoutAccess, recentLogs, recentNotifications, paymentCounts, restaurantsForGrowth,
  ] = await Promise.all([
    prisma.restaurant.count({ where: { status: "ACTIVE" } }),
    prisma.restaurant.count({ where: { status: { in: ["SUSPENDED", "ARCHIVED"] } } }),
    prisma.payment.findMany({
      where: {
        status: "SUCCEEDED",
        subscriptionId: { not: null },
        OR: [{ paidAt: subscriptionRange }, { paidAt: null, createdAt: subscriptionRange }],
      },
      select: { amountInCents: true, currency: true, paidAt: true, createdAt: true },
    }),
    prisma.payment.count({ where: { ...failed, createdAt: { gte: last24Hours } } }),
    prisma.payment.count({ where: failed }),
    prisma.subscription.count({ where: overdue }),
    prisma.user.count({ where: noAccess }),
    prisma.restaurant.count({ where: recentlyCreated }),
    prisma.restaurant.count({ where: { createdAt: { gte: dates.monthStart, lt: dates.end } } }),
    prisma.restaurant.findMany({
      where: recentlyCreated,
      orderBy: { createdAt: "desc" },
      take: 4,
      select: { id: true, name: true, status: true, createdAt: true },
    }),
    prisma.restaurant.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true, name: true, slug: true, status: true, createdAt: true,
        subscriptions: {
          where: { ...planEntitlementWhere() },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { plan: { select: { name: true } } },
        },
      },
    }),
    prisma.payment.findMany({
      where: failed,
      orderBy: { createdAt: "desc" },
      take: 4,
      include: { restaurant: { select: { id: true, name: true } } },
    }),
    prisma.subscription.findMany({
      where: overdue,
      orderBy: { updatedAt: "desc" },
      take: 4,
      include: { restaurant: { select: { id: true, name: true } }, plan: { select: { name: true } } },
    }),
    prisma.user.findMany({
      where: noAccess,
      orderBy: { createdAt: "desc" },
      take: 4,
      select: { id: true, email: true, createdAt: true },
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
    prisma.payment.groupBy({
      by: ["status"],
      where: { createdAt: { gte: last7Days } },
      _count: { _all: true },
    }),
    prisma.restaurant.findMany({ where: { createdAt: { gte: last7Days } }, select: { createdAt: true } }),
  ]);

  const queryLatency = Math.max(Math.round(performance.now() - startedAt), 1);
  const pendingActions = newRestaurantCount + failedPaymentsCount + overdueCount + noAccessCount;
  const successfulPayments = paymentCounts.find(({ status }) => status === "SUCCEEDED")?._count._all ?? 0;
  const totalPayments = paymentCounts.reduce((total, row) => total + row._count._all, 0);
  const paymentSuccessRate = totalPayments > 0 ? Math.round(successfulPayments / totalPayments * 100) : 0;
  const errorAlerts = recentNotifications.filter((notification) => notification.type === "ERROR").length;
  const alertErrorRate = recentNotifications.length ? Math.round(errorAlerts / recentNotifications.length * 100) : 0;
  const monthlyRevenue = primaryDashboardMoney(amountByCurrency(subscriptionPayments, dates.monthStart, dates.end), "TOMAN");
  const restaurantSeries = buildDailySeries(restaurantsForGrowth, () => 1);
  const activityItems: ActivityItem[] = recentLogs.map((log) => ({
    action: formatAction(log.action),
    actor: log.actor?.name ?? log.actor?.email ?? "سیستم",
    createdAt: formatLocalizedDateTime(log.createdAt),
    entityType: log.entityType,
    id: log.id,
    metadata: log.metadata ? JSON.stringify(log.metadata, null, 2) : null,
    restaurant: log.restaurant?.name ?? null,
    restaurantHref: log.restaurant ? "/admin/restaurants/" + log.restaurant.id : null,
    severity: getSeverity(log.action),
    type: getActivityType(log.entityType, log.action),
  }));

  return (
    <>
      <FlashBanner message={flash.flashMessage} type={flash.flashType} />
      <DashboardOverview
        action={{ href: "/admin/restaurants", label: "مدیریت رستوران‌ها", icon: Store }}
        chartTitle="درآمد اشتراک‌ها"
        date={dates.label}
        dateTime={dates.todayKey}
        description="وضعیت رستوران‌ها، درآمد اشتراک‌ها و موارد نیازمند پیگیری را یک‌جا ببینید."
        followupAnchor="#action-center"
        followups={[
          { label: "پرداخت ناموفق", detail: "نیازمند بررسی تراکنش", count: failedPaymentsCount, tone: "bad", icon: CreditCard, href: "/admin/payments?status=FAILED" },
          { label: "اشتراک معوق", detail: "مهلت تمدید گذشته است", count: overdueCount, tone: "warn", icon: CalendarClock, href: "#action-center" },
          { label: "حساب بدون دسترسی", detail: "هنوز به رستورانی متصل نیست", count: noAccessCount, tone: "neutral", icon: UserRound, href: "#action-center" },
        ]}
        metrics={[
          { label: "رستوران‌های فعال", value: formatLocalizedNumber(activeRestaurants), note: formatLocalizedNumber(newThisMonth) + " رستوران تازه در " + dates.monthName, positive: newThisMonth > 0, tone: "brand", icon: Store, href: "/admin/restaurants?status=ACTIVE" },
          { label: "درآمد " + dates.monthName, value: monthlyRevenue.value, unit: monthlyRevenue.unit, note: monthlyRevenue.otherAmounts.join("، ") || "از اشتراک‌های موفق این ماه", tone: "brand", icon: CircleDollarSign, href: "/admin/payments?status=SUCCEEDED" },
          { label: "پرداخت‌های ناموفق", value: formatLocalizedNumber(failedToday), note: "۲۴ ساعت گذشته", tone: "bad", icon: CreditCard, href: "/admin/payments?status=FAILED" },
          { label: "موارد باز", value: formatLocalizedNumber(pendingActions), note: formatLocalizedNumber(failedPaymentsCount) + " پرداخت برای بررسی", tone: "warn", icon: ListChecks, href: "#action-center" },
        ]}
        recent={{
          title: "رستوران‌های اخیر", columns: ["رستوران", "پلن", "زمان ثبت", "وضعیت"],
          empty: "هنوز رستورانی ثبت نشده است.",
          link: { href: "/admin/restaurants", label: "همهٔ رستوران‌ها" },
          rows: restaurantDirectory.map((restaurant) => ({
            id: restaurant.id, label: restaurant.name, caption: restaurant.slug,
            detail: restaurant.subscriptions[0]?.plan.name ?? "بدون اشتراک",
            date: dates.dateTime(restaurant.createdAt), status: formatDisplayLabel(restaurant.status),
            tone: restaurant.status === "ACTIVE" ? "good" : restaurant.status === "SUSPENDED" ? "warn" : "neutral",
            href: "/admin/restaurants/" + restaurant.id, icon: Store,
          })),
        }}
        series={dashboardRevenueSeries(subscriptionPayments, dates, monthlyRevenue.currency)}
        title="داشبورد مدیریت"
      >
        <RegistrationFunnel/>
        <DashboardDetails id="action-center" title="صف کامل رسیدگی">
          <div className="divide-y divide-border">
            {recentRestaurants.map((restaurant) => (
              <QueueRow
                key={`restaurant-${restaurant.id}`}
                description={`ثبت‌شده در ${formatLocalizedDateTime(restaurant.createdAt)} · وضعیت فعلی ${formatDisplayLabel(restaurant.status)}`}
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
                  <Button className="bg-primary text-primary-foreground hover:opacity-90" size="sm" type="submit">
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
                title="پرداخت ناموفق؛ نیازمند بررسی"
              >
                <Button asChild size="sm" variant="outline">
                  <Link href={`/admin/payments?q=${payment.id}`}>بررسی پرداخت</Link>
                </Button>
                <Button asChild className="bg-foreground text-background hover:opacity-90" size="sm">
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
        </DashboardDetails>
        <DashboardDetails title="فعالیت‌ها و سلامت پلتفرم">
          <div className="space-y-8">
            <section>
              <SectionHeading
                eyebrow="عملکرد"
                title="روندهای کلیدی"
                description="نمای فشرده هفت روز اخیر برای تشخیص تغییرات مهم."
              />
              <div className="mt-5 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
                <TrendWidget
                  description="رستوران‌های اضافه‌شده در ۷ روز اخیر"
                  series={restaurantSeries}
                  title="رشد رستوران"
                />
                <GaugeWidget
                  description={`${formatLocalizedNumber(successfulPayments)} پرداخت موفق از ${formatLocalizedNumber(totalPayments)}`}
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
                  eyebrow="فعالیت‌ها"
                  title="فعالیت‌های اخیر"
                  description="فیلتر، بررسی جزئیات و دسترسی به اقدام مرتبط."
                />
                <ActivityFeed items={activityItems} />
              </div>

              <div className="space-y-5">
                <div className="rounded-xl border border-border bg-card p-5 shadow-sm sm:p-6">
                  <SectionHeading
                    eyebrow="هشدارها"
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
                eyebrow="زیرساخت"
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
        </DashboardDetails>
      </DashboardOverview>
    </>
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
          priority === "critical" && "bg-destructive-muted text-destructive",
          priority === "warning" && "bg-warning-muted text-warning",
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
        severity === "critical" && "border-destructive-border bg-destructive-muted/70",
        severity === "warning" && "border-warning-border bg-warning-muted/70",
        severity === "info" && "border-border bg-muted/40",
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "mt-1 size-2 shrink-0 rounded-full",
            severity === "critical" && "bg-destructive",
            severity === "warning" && "bg-warning",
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
  icon: LucideIcon;
  label: string;
  status: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border bg-card p-5 text-card-foreground shadow-md">
      <div className="flex items-center justify-between">
        <Icon className="size-4 text-primary" />
        <span className="size-1.5 animate-pulse rounded-full bg-primary" />
      </div>
      <p className="mt-6 text-lg font-semibold">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{label}</p>
      <p className="mt-4 border-t pt-3 text-[11px] text-muted-foreground">{status}</p>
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
