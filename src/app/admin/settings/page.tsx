import Link from "next/link";
import { Database, MessageSquareText, ShieldAlert } from "lucide-react";

import { FlashBanner } from "@/components/admin/flash-banner";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CurrencySelect } from "@/components/ui/currency-select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatLocalizedDateTime } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";
import { savePlatformSettings } from "../actions";

type SearchParams = Promise<{ flashType?: "success" | "error" | "info"; flashMessage?: string }>;

const DEFAULT_SETTINGS = {
  platformName: "سرویلا",
  supportEmail: "",
  supportPhone: "",
  defaultCurrency: "TOMAN",
  defaultLocale: "en-US",
  defaultTimezone: "UTC",
  defaultPlanId: "",
  defaultPlanSlug: "",
  enableOrdering: true,
  enablePublicMenus: true,
  enableSubscriptions: true,
  enablePayments: true,
  enableCustomerReviews: false,
  enableMultiLanguage: false,
  maintenanceMode: false,
};

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireAdminCrossTenantAccess(
    "View platform settings and cross-tenant system counts",
  );
  const flash = await searchParams;

  const [restaurants, users, planCount, subscriptionPlans, payments, settings, recentLogs] = await Promise.all([
    prisma.restaurant.count(),
    prisma.user.count(),
    prisma.subscriptionPlan.count(),
    prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: [{ priceInCents: "asc" }, { name: "asc" }],
      select: { id: true, name: true, slug: true },
    }),
    prisma.payment.count(),
    prisma.platformSetting.findUnique({ where: { key: "platform" } }),
    prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
      include: {
        actor: { select: { name: true, email: true } },
        restaurant: { select: { id: true, name: true, slug: true } },
      },
    }),
  ]);

  const config = { ...DEFAULT_SETTINGS, ...settings };
  const readiness = [
    { label: "DATABASE_URL", ready: Boolean(process.env.DATABASE_URL) },
    { label: "AUTH_SECRET", ready: Boolean(process.env.AUTH_SECRET) },
    { label: "APP_URL", ready: Boolean(process.env.NEXTAUTH_URL || process.env.APP_URL) },
    { label: "File storage", ready: Boolean(process.env.STORAGE_BUCKET || process.env.S3_BUCKET || process.env.CDN_URL) },
    { label: "Payment provider", ready: Boolean(process.env.PAYMENT_PROVIDER || process.env.STRIPE_SECRET_KEY || process.env.ZARINPAL_MERCHANT_ID) },
    { label: "SMS provider", ready: Boolean(process.env.SMS_PROVIDER || process.env.TWILIO_ACCOUNT_SID || process.env.KAVENEGAR_API_KEY) },
  ];

  return (
    <div className="w-full space-y-8">
      <FlashBanner type={flash.flashType} message={flash.flashMessage} />

      <section className="space-y-4">
        <div>
          <p className="text-sm font-medium text-primary">تنظیمات</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">تنظیمات پلتفرم</h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            تنظیمات پلتفرم، قابلیت‌ها و آمادگی محیط را بدون نمایش اطلاعات محرمانه مدیریت کنید.
          </p>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Database} label="رستوران‌ها" value={restaurants} />
        <Stat icon={Database} label="کاربران" value={users} />
        <Stat icon={Database} label="پلن‌ها" value={planCount} />
        <Stat icon={Database} label="پرداخت‌ها" value={payments} />
      </section>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
              <MessageSquareText className="size-5" />
            </span>
            <div>
              <p className="font-semibold">SMS Provider Settings</p>
              <p className="text-sm text-muted-foreground">
                تنظیم مرکزی ملی‌پیامک، حالت آزمایشی و اطلاعات اتصال امن.
              </p>
            </div>
          </div>
          <Button asChild variant="outline">
            <Link href="/admin/settings/sms">مدیریت سرویس پیامک</Link>
          </Button>
        </CardContent>
      </Card>

      <section className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>پروفایل پلتفرم</CardTitle>
            <CardDescription>هویت پایه پلتفرم و تنظیمات پیش‌فرض زبان/منطقه.</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={savePlatformSettings} className="grid gap-4 md:grid-cols-2">
              <Field label="نام پلتفرم" name="platformName" defaultValue={config.platformName} />
              <Field label="ایمیل پشتیبانی" name="supportEmail" defaultValue={config.supportEmail ?? ""} type="email" />
              <Field label="تلفن پشتیبانی" name="supportPhone" defaultValue={config.supportPhone ?? ""} />
              <CurrencySelect
                defaultValue={config.defaultCurrency}
                id="defaultCurrency"
                label="واحد پول پیش‌فرض"
                name="defaultCurrency"
              />
              <Field label="زبان/منطقه پیش‌فرض" name="defaultLocale" defaultValue={config.defaultLocale} />
              <Field label="منطقه زمانی پیش‌فرض" name="defaultTimezone" defaultValue={config.defaultTimezone} />

              <div className="md:col-span-2">
                <Label htmlFor="defaultPlanId">Default Plan for New Restaurants</Label>
                <select
                  className="mt-2 h-10 w-full rounded-md border bg-background px-3 py-2 text-sm"
                  defaultValue={config.defaultPlanId ?? ""}
                  id="defaultPlanId"
                  name="defaultPlanId"
                >
                  <option value="">Fallback to starter</option>
                  {subscriptionPlans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.name} ({plan.slug})
                    </option>
                  ))}
                </select>
                <p className="mt-2 text-xs leading-5 text-muted-foreground">
                  اگر پلن انتخاب‌شده حذف یا غیرفعال شود، سیستم به‌صورت امن روی starter برمی‌گردد.
                </p>
              </div>

              <div className="md:col-span-2 space-y-4">
                <SectionTitle title="قابلیت‌ها" description="سوئیچ‌های سراسری برای کنترل دسترسی به امکانات." />
                <div className="grid gap-3 md:grid-cols-2">
                  <Toggle name="enableOrdering" label="فعال‌سازی سفارش‌گیری" defaultChecked={config.enableOrdering} />
                  <Toggle name="enablePublicMenus" label="فعال‌سازی منوهای عمومی" defaultChecked={config.enablePublicMenus} />
                  <Toggle name="enableSubscriptions" label="فعال‌سازی اشتراک‌ها" defaultChecked={config.enableSubscriptions} />
                  <Toggle name="enablePayments" label="فعال‌سازی پرداخت‌ها" defaultChecked={config.enablePayments} />
                  <Toggle name="enableCustomerReviews" label="فعال‌سازی نظرات مشتریان" defaultChecked={config.enableCustomerReviews} />
                  <Toggle name="enableMultiLanguage" label="منوی چندزبانه" defaultChecked={config.enableMultiLanguage} />
                  <Toggle name="maintenanceMode" label="حالت نگهداری" defaultChecked={config.maintenanceMode} />
                </div>
              </div>

              <div className="md:col-span-2">
                <Button type="submit">ذخیره تنظیمات</Button>
              </div>
            </ActionForm>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>امنیت و آمادگی</CardTitle>
              <CardDescription>سیاست دسترسی فعلی و بررسی‌های محیطی.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <SettingRow label="ارائه‌دهنده احراز هویت" value="NextAuth credentials" />
              <SettingRow label="هش رمز عبور" value="bcryptjs" />
              <SettingRow label="دیتابیس" value="PostgreSQL via Prisma" />
              <SettingRow label="Admin access" value="SUPER_ADMIN only" />
              <div className="space-y-2 pt-2">
                {readiness.map((item) => (
                  <div key={item.label} className="flex items-center justify-between rounded-2xl border bg-muted/20 px-4 py-3">
                    <span className="font-medium">{item.label}</span>
                    <Badge variant={item.ready ? "default" : "outline"}>{item.ready ? "تنظیم‌شده" : "موجود نیست"}</Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>فعالیت‌های اخیر مدیریت</CardTitle>
              <CardDescription>آخرین رکوردهای لاگ ممیزی پلتفرم.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {recentLogs.length > 0 ? (
                recentLogs.map((log) => (
                  <div className="rounded-2xl border bg-card p-4" key={log.id}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-medium">{log.action}</p>
                        <p className="text-sm text-muted-foreground">
                          {log.actor?.name ?? log.actor?.email ?? "System"} · {log.entityType}
                        </p>
                      </div>
                      <Badge variant="outline">{formatLocalizedDateTime(log.createdAt)}</Badge>
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState title="فعالیتی وجود ندارد" description="بعد از انجام عملیات مدیریتی، تغییرات اینجا نمایش داده می‌شود." />
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>قواعد عملیاتی</CardTitle>
            <CardDescription>این محدودیت‌ها در اکشن‌های سرور enforce می‌شوند، نه فقط در رابط کاربری.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-muted-foreground" />
              <span>فقط مدیر کل به مسیرها و عملیات مدیریتی دسترسی دارد.</span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-muted-foreground" />
              <span>دسترسی مالک رستوران فقط به رستوران‌های اختصاص‌داده‌شده محدود می‌ماند.</span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-muted-foreground" />
              <span>آخرین مدیر کل فعال قابل حذف یا غیرفعال‌سازی نیست.</span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-muted-foreground" />
              <span>مقادیر محرمانه هیچ‌وقت در رابط کاربری نمایش داده نمی‌شوند.</span>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}

function Field({
  label,
  name,
  defaultValue,
  type = "text",
}: {
  label: string;
  name: string;
  defaultValue?: string;
  type?: string;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input defaultValue={defaultValue} id={name} name={name} type={type} />
    </div>
  );
}

function Toggle({
  label,
  name,
  defaultChecked,
}: {
  label: string;
  name: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex items-center gap-2 rounded-2xl border bg-muted/20 px-4 py-3 text-sm">
      <input defaultChecked={defaultChecked} name={name} type="checkbox" />
      {label}
    </label>
  );
}

function SectionTitle({ title, description }: { title: string; description: string }) {
  return (
    <div>
      <p className="font-medium">{title}</p>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Database;
  label: string;
  value: number;
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-4 p-5">
        <span className="grid size-10 place-items-center rounded-lg bg-secondary">
          <Icon className="size-4" />
        </span>
        <div>
          <p className="text-2xl font-semibold">{value}</p>
          <p className="text-sm text-muted-foreground">{label}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function SettingRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border bg-muted/20 px-4 py-3">
      <span className="font-medium">{label}</span>
      <span className="text-muted-foreground">{value}</span>
    </div>
  );
}

function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-2xl border border-dashed p-6 text-center">
      <p className="font-medium">{title}</p>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
    </div>
  );
}
