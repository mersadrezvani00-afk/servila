import { FreePlans } from "./free-plans";
import Link from "next/link";
import { CalendarDays, Clock3, CreditCard, ReceiptText } from "lucide-react";

import {
  archiveRestaurant,
  saveOrderMode,
  saveRestaurantProfile,
  saveThemeSettings,
} from "../actions";
import { OrderingConfigurationForm } from "./ordering-configuration-form";
import { SmsSettingsForm } from "./sms-settings-form";
import { saveFulfillmentSettings } from "./fulfillment-actions";
import { CustomerAccountSettings } from "./customer-account-settings";
import { customerLoyaltySettings } from "@/lib/customer-account-options";
import {
  PreviewImage,
  RestaurantProfileForm,
  SectionHeading,
  ThemeForm,
} from "../_components/restaurant-ui";

import { FlashBanner } from "@/components/admin/flash-banner";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { StartSubscriptionPaymentButton } from "@/components/payments/start-payment-button";
import { ActionForm } from "@/components/ui/action-form";
import { ActionModal } from "@/components/ui/action-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getAvailablePublicFonts } from "@/lib/font-registry";
import {
  formatDisplayLabel,
  formatLocalizedDate,
  formatMoneyFromMinorUnits,
} from "@/lib/localization";
import { paymentProviderIsConfigured } from "@/lib/payments/provider-registry";
import { getRestaurantPlanFeatureState } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { getSMSGlobalState } from "@/lib/sms/global-state";
import { servilaMenuColors } from "@/lib/theme-options";
import {
  getRemainingDays,
  effectiveEnd,
  getSubscriptionDisplayStatus,
  isSubscriptionActive,
} from "@/lib/subscriptions";
import {
  RESTAURANT_OWNER_ROLES,
  requireRestaurantAccess,
} from "@/lib/tenant";

export default async function RestaurantSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams: Promise<{
    flashType?: "success" | "error" | "info";
    flashMessage?: string;
  }>;
}) {
  const { restaurantSlug } = await params;
  const flash = await searchParams;
  const access = await requireRestaurantAccess(
    restaurantSlug,
    RESTAURANT_OWNER_ROLES,
  );
  const [restaurant, plans, platformSettings] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({
      where: { id: access.restaurant.id },
      include: {
        subscriptions: {
          orderBy: { createdAt: "desc" },
          include: {
            plan: true,
            payments: {
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { status: true },
            },
          },
        },
        themeSetting: true,
        smsSetting: true,
        menuItems: { where: { restaurantId: access.restaurant.id, isAvailable: true, priceInCents: { gt: 0 }, category: { restaurantId: access.restaurant.id, isActive: true } }, select: { id: true, name: true }, orderBy: { name: "asc" } },
      },
    }),
    prisma.subscriptionPlan.findMany({
      where: {
        isActive: true,
        priceInCents: { gt: 0 },
        currency: { in: ["IRR", "TOMAN"] },
      },
      orderBy: { priceInCents: "asc" },
    }),
    prisma.platformSetting.findUnique({
      where: { key: "platform" },
      select: {
        enablePayments: true,
        enableSubscriptions: true,
        maintenanceMode: true,
      },
    }),
  ]);
  const theme = restaurant.themeSetting;
  const fonts = await getAvailablePublicFonts();
  const paymentFeature = await getRestaurantPlanFeatureState(
    prisma,
    restaurant.id,
    "payments",
  );
  const activeSubscription =
    restaurant.subscriptions.find(isSubscriptionActive) ?? null;
  const smsState = await getSMSGlobalState(restaurant.id);
  const pendingSubscription =
    restaurant.subscriptions.find(
      (item) => item.payments[0]?.status === "PENDING",
    ) ?? null;
  const failedSubscription =
    restaurant.subscriptions.find((item) =>
      ["FAILED", "CANCELED", "EXPIRED"].includes(
        item.payments[0]?.status ?? "",
      ),
    ) ?? null;
  const currentSubscription =
    activeSubscription ??
    pendingSubscription ??
    restaurant.subscriptions[0] ??
    null;
  const subscriptionStatus = currentSubscription
    ? getSubscriptionDisplayStatus({
        ...currentSubscription,
        paymentStatus: currentSubscription.payments[0]?.status,
        status: currentSubscription.status,
      })
    : "expired";
  const onlineBillingEnabled =
    (await paymentProviderIsConfigured(restaurant.id)) &&
    platformSettings?.enablePayments !== false &&
    platformSettings?.enableSubscriptions !== false &&
    !platformSettings?.maintenanceMode;

  return (
    <div className="space-y-8">
      <FlashBanner type={flash.flashType} message={flash.flashMessage} />
      <SectionHeading
        title="تنظیمات"
        description="اطلاعات برند، اشتراک و ظاهر منوی عمومی را مدیریت کنید."
      />

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>پروفایل رستوران</CardTitle>
            <CardDescription>
              {restaurant.phone || "شماره تماس تنظیم نشده"} ·{" "}
              {restaurant.currency}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="line-clamp-3 text-sm text-muted-foreground">
              {restaurant.description ||
                "توضیحی برای رستوران ثبت نشده است."}
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              <PreviewImage label="لوگو" src={restaurant.logoUrl} />
              <PreviewImage label="کاور" src={restaurant.coverUrl} />
            </div>
            <ActionModal
              title="ویرایش پروفایل رستوران"
              description="اطلاعات اصلی، تماس و تصاویر برند را به‌روزرسانی کنید."
              size="xl"
              trigger="ویرایش پروفایل"
              triggerVariant="default"
            >
              <RestaurantProfileForm
                restaurant={restaurant}
                onSubmitAction={saveRestaurantProfile}
                returnTo={`/dashboard/${restaurant.slug}/settings`}
              />
            </ActionModal>
            <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/settings/public-page`}>صفحهٔ معرفی مجموعه</Link></Button>
            <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/settings/directory`}>فهرست عمومی مجموعه‌ها</Link></Button>
            <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/settings/kiosks`}>کیوسک‌های سفارش</Link></Button>
            <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/settings/wallet`}>کیف پول و کارت هدیه</Link></Button>
            <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/accounting`}>دفتر حسابداری شعب</Link></Button>
            <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/menu/media`}>ویدیوی صفحهٔ ورود</Link></Button>
            <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/settings/domain`}>دامنهٔ اختصاصی منو</Link></Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>ظاهر و قالب</CardTitle>
            <CardDescription>
              رنگ اصلی {theme?.primaryColor ?? servilaMenuColors.primaryColor} · فونت{" "}
              {theme?.fontFamily ?? "Inter"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-5 gap-2">
              {[
                theme?.primaryColor ?? servilaMenuColors.primaryColor,
                theme?.secondaryColor ?? servilaMenuColors.secondaryColor,
                theme?.accentColor ?? servilaMenuColors.accentColor,
                theme?.backgroundColor ?? servilaMenuColors.backgroundColor,
                theme?.textColor ?? servilaMenuColors.textColor,
              ].map((color, index) => (
                <span
                  className="h-12 rounded-xl border"
                  key={`${color}-${index}`}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
            <ActionModal
              title="ویرایش قالب"
              description="رنگ‌ها، فونت و CSS سفارشی منوی عمومی را تنظیم کنید."
              size="xl"
              trigger="ویرایش قالب"
              triggerVariant="default"
            >
              <ThemeForm
                restaurantSlug={restaurant.slug}
                theme={theme}
                fonts={fonts}
                onSubmitAction={saveThemeSettings}
                returnTo={`/dashboard/${restaurant.slug}/settings`}
              />
            </ActionModal>
            <ActionForm action={archiveRestaurant}>
              <input
                name="restaurantSlug"
                type="hidden"
                value={restaurant.slug}
              />
              <Button type="submit" variant="ghost">
                آرشیو رستوران
              </Button>
            </ActionForm>
          </CardContent>
        </Card>
      </div>

      <CustomerAccountSettings slug={restaurant.slug} enabled={restaurant.customerAccountEnabled} templateId={restaurant.customerLoginTemplateId} settings={customerLoyaltySettings(restaurant.loyaltySettings, restaurant.currency)} smsReason={smsState.reason} currency={restaurant.currency} rewardItems={restaurant.menuItems} />

      <FeatureGate
        feature="ordering"
        restaurantId={restaurant.id}
        restaurantSlug={restaurant.slug}
      >
        <Card className="scroll-mt-20" id="customer-order-settings">
          <CardHeader>
            <CardTitle>تنظیمات سفارش و پرداخت مشتری</CardTitle>
            <CardDescription>
              تعیین کنید منو فقط برای مشاهده باشد یا سفارش‌گیری فعال شود و مشتری چگونه پرداخت کند.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <OrderingConfigurationForm
              initialOrderingMode={restaurant.orderingMode}
              initialPaymentMode={restaurant.paymentMode}
              paymentsEnabled={paymentFeature.enabled}
              restaurantSlug={restaurant.slug}
            />
          </CardContent>
        </Card>
      </FeatureGate>

      <FeatureGate feature="ordering" restaurantId={restaurant.id} restaurantSlug={restaurant.slug}>
        <Card>
          <CardHeader>
            <CardTitle>روش تحویل سفارش</CardTitle>
            <CardDescription>سرو در محل همیشه فعال است. بیرون‌بر و ارسال را فقط زمانی فعال کنید که رستوران امکان انجام آن را دارد.</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={saveFulfillmentSettings} className="space-y-4">
              <input name="restaurantSlug" type="hidden" value={restaurant.slug} />
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border bg-muted/30 p-4">
                  <p className="font-semibold">سرو در محل</p>
                  <p className="mt-1 text-xs text-muted-foreground">همیشه در دسترس؛ در حالت سفارش بر اساس میز، میز لازم است.</p>
                </div>
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-4">
                  <input className="mt-1 size-4 accent-primary" defaultChecked={restaurant.takeawayEnabled} name="takeawayEnabled" type="checkbox" />
                  <span><span className="block font-semibold">بیرون‌بر</span><span className="mt-1 block text-xs text-muted-foreground">تحویل حضوری بدون نیاز به میز.</span></span>
                </label>
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-4">
                  <input className="mt-1 size-4 accent-primary" defaultChecked={restaurant.deliveryEnabled} name="deliveryEnabled" type="checkbox" />
                  <span><span className="block font-semibold">ارسال</span><span className="mt-1 block text-xs text-muted-foreground">نشانی و شمارهٔ مشتری در سفارش الزامی می‌شود؛ هزینهٔ ارسال خودکار محاسبه نمی‌شود.</span></span>
                </label>
              </div>
              <Button type="submit">ذخیره روش‌های تحویل</Button>
            </ActionForm>
          </CardContent>
        </Card>
      </FeatureGate>

      <Card>
        <CardHeader>
          <CardTitle>پیامک رویدادها</CardTitle>
          <CardDescription>
            ارسال الگوهای خدماتی ملی‌پیامک برای رویدادهای سفارش، پرداخت،
            آماده‌شدن سفارش و فراخوان گارسون.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {smsState.planEnabled ? (
            <div className="space-y-4">
              {!smsState.fullyEnabled && smsState.reason ? (
                <div className="rounded-xl border border-dashed bg-muted/30 p-4 text-sm text-muted-foreground">
                  {smsState.reason}
                </div>
              ) : null}
              <SmsSettingsForm
              initialValue={{
                baseNumber: restaurant.smsSetting?.baseNumber ?? null,
                credentialsConfigured: Boolean(
                  restaurant.smsSetting?.username &&
                    restaurant.smsSetting.password,
                ),
                enabled: smsState.restaurantEnabled,
                orderCreated: {
                  enabled:
                    restaurant.smsSetting?.orderCreatedEnabled ?? false,
                  templateId:
                    restaurant.smsSetting?.orderCreatedTemplateId ?? null,
                },
                orderReady: {
                  enabled: restaurant.smsSetting?.orderReadyEnabled ?? false,
                  templateId:
                    restaurant.smsSetting?.orderReadyTemplateId ?? null,
                },
                paymentSuccess: {
                  enabled:
                    restaurant.smsSetting?.paymentSuccessEnabled ?? false,
                  templateId:
                    restaurant.smsSetting?.paymentSuccessTemplateId ?? null,
                },
                waiterCall: {
                  enabled: restaurant.smsSetting?.waiterCallEnabled ?? false,
                  templateId:
                    restaurant.smsSetting?.waiterCallTemplateId ?? null,
                },
              }}
              restaurantSlug={restaurant.slug}
              />
            </div>
          ) : (
            <div className="rounded-xl border border-dashed bg-muted/30 p-5 text-sm text-muted-foreground">
              {smsState.reason}
            </div>
          )}
        </CardContent>
      </Card>

      <FeatureGate
        feature="ordering"
        restaurantId={restaurant.id}
        restaurantSlug={restaurant.slug}
      >
        <Card>
          <CardHeader>
            <CardTitle>حالت سفارش‌گیری</CardTitle>
            <CardDescription>
              مشخص کنید ثبت سفارش فقط با میز، بدون میز یا به‌صورت ترکیبی انجام شود.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={saveOrderMode} className="space-y-5">
            <input name="restaurantSlug" type="hidden" value={restaurant.slug} />
            <div className="grid gap-3 md:grid-cols-3">
              {[
                {
                  value: "TABLE",
                  title: "سفارش بر اساس میز",
                  description: "انتخاب میز برای ثبت سفارش الزامی است.",
                  tone: "border-primary/25 bg-primary/5",
                },
                {
                  value: "OPEN",
                  title: "سفارش آزاد",
                  description: "کاربر مستقیماً وارد منو می‌شود و میز لازم نیست.",
                  tone: "border-success-border bg-success-muted/60",
                },
                {
                  value: "HYBRID",
                  title: "حالت ترکیبی",
                  description: "کاربر می‌تواند میز انتخاب کند یا بدون میز ادامه دهد.",
                  tone: "border-info-border bg-info-muted/60",
                },
              ].map((mode) => (
                <label
                  className={`cursor-pointer rounded-xl border p-4 transition-colors hover:border-primary/40 ${mode.tone}`}
                  key={mode.value}
                >
                  <span className="flex items-start gap-3">
                    <input
                      className="mt-1 size-4 accent-primary"
                      defaultChecked={restaurant.orderMode === mode.value}
                      name="orderMode"
                      type="radio"
                      value={mode.value}
                    />
                    <span>
                      <span className="block text-sm font-semibold">{mode.title}</span>
                      <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                        {mode.description}
                      </span>
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <Button type="submit">ذخیره حالت سفارش‌گیری</Button>
            </ActionForm>
          </CardContent>
        </Card>
      </FeatureGate>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2">
                <CreditCard className="size-5 text-primary" />
                اشتراک و صورتحساب
              </CardTitle>
              <CardDescription className="mt-2">
                وضعیت فعلی پلن و دوره دسترسی رستوران
              </CardDescription>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link href={`/dashboard/${restaurant.slug}/billing`}>
                <ReceiptText className="size-4" />
                تاریخچه تراکنش‌ها
              </Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {currentSubscription ? (
            <div className="grid gap-4 rounded-xl border bg-muted/20 p-5 md:grid-cols-2 xl:grid-cols-5">
              <SubscriptionMetric
                label="پلن فعلی"
                value={currentSubscription.plan.name}
              />
              <div>
                <p className="text-xs text-muted-foreground">وضعیت</p>
                <SubscriptionStatusBadge status={subscriptionStatus} />
              </div>
              <SubscriptionMetric
                icon={CalendarDays}
                label="شروع دوره"
                value={formatLocalizedDate(
                  currentSubscription.currentPeriodStart,
                )}
              />
              <SubscriptionMetric
                icon={CalendarDays}
                label="پایان دوره"
                value={effectiveEnd(currentSubscription).getUTCFullYear() === 9999 ? "بدون انقضا" : formatLocalizedDate(
                  effectiveEnd(currentSubscription),
                )}
              />
              <SubscriptionMetric
                icon={Clock3}
                label="باقی‌مانده"
                value={effectiveEnd(currentSubscription).getUTCFullYear() === 9999 ? "بدون انقضا" : `${getRemainingDays(
                  effectiveEnd(currentSubscription),
                )} روز`}
              />
            </div>
          ) : (
            <div className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
              اشتراک فعالی برای این رستوران ثبت نشده است.
            </div>
          )}

          {pendingSubscription ? (
            <div className="rounded-xl border border-warning-border bg-warning-muted p-4 text-sm text-warning">
              بعد از تأیید زرین‌پال، اشتراک
              به‌صورت خودکار فعال می‌شود.
            </div>
          ) : null}
          {!pendingSubscription && failedSubscription ? (
            <div className="rounded-xl border border-destructive-border bg-destructive-muted p-4 text-sm text-destructive">
              آخرین تلاش برای خرید پلن{" "}
              {failedSubscription.plan.name} تأیید نشد.
            </div>
          ) : null}

          <FreePlans slug={restaurant.slug} restaurantId={restaurant.id} />
          {onlineBillingEnabled ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {plans.map((plan) => (
                <div
                  className="rounded-xl border bg-muted/40 p-4"
                  key={plan.id}
                >
                  <p className="font-semibold">{plan.name}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {formatMoneyFromMinorUnits(plan.priceInCents, {
                      currency: plan.currency,
                    })}{" "}
                    · {formatDisplayLabel(plan.interval)}
                  </p>
                  {plan.description ? (
                    <p className="mt-3 line-clamp-2 text-xs leading-5 text-muted-foreground">
                      {plan.description}
                    </p>
                  ) : null}
                  <div className="mt-4">
                    <StartSubscriptionPaymentButton
                      label={
                        activeSubscription?.planId === plan.id
                          ? "تمدید اشتراک"
                          : activeSubscription
                            ? "ارتقای پلن"
                            : "خرید اشتراک"
                      }
                      planId={plan.id}
                      restaurantSlug={restaurant.slug}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
              پرداخت آنلاین هنوز توسط مدیر پلتفرم پیکربندی نشده است.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function SubscriptionMetric({
  icon: Icon,
  label,
  value,
}: {
  icon?: typeof CalendarDays;
  label: string;
  value: string;
}) {
  return (
    <div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {Icon ? <Icon className="size-3.5" /> : null}
        {label}
      </p>
      <p className="mt-2 font-semibold">{value}</p>
    </div>
  );
}

function SubscriptionStatusBadge({
  status,
}: {
  status: "active" | "expired" | "pending" | "failed";
}) {
  const config = {
    active: {
      className: "border-success-border bg-success-muted text-success",
      label: "فعال",
    },
    expired: {
      className: "border-border bg-muted text-muted-foreground",
      label: "منقضی",
    },
    failed: {
      className: "border-destructive-border bg-destructive-muted text-destructive",
      label: "پرداخت ناموفق",
    },
    pending: {
      className: "border-warning-border bg-warning-muted text-warning",
      label: "در انتظار تأیید",
    },
  }[status];

  return (
    <Badge className={`mt-2 ${config.className}`} variant="outline">
      {config.label}
    </Badge>
  );
}
