import Link from "next/link";
import { unstable_noStore as noStore } from "next/cache";
import { ArrowRight, CalendarHeart, LockKeyhole, MessageSquare, Repeat2, UsersRound } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireRestaurantAccess, requireAdminCrossTenantAccess, RESTAURANT_OWNER_ROLES } from "@/lib/tenant";
import { customerLoyaltySettings, customerTier } from "@/lib/customer-account-options";
import { getCustomerEngagementReport } from "@/lib/customer-engagement";
import { campaignPeriod, customerCampaignSettings, CAMPAIGN_LABELS, CAMPAIGN_STATUS_LABELS, CAMPAIGN_REASON_LABELS, type CampaignKind } from "@/lib/customer-campaign-options";
import { getSMSGlobalState } from "@/lib/sms/global-state";
import { formatLocalizedDateTime, formatLocalizedNumber, formatMoneyFromMinorUnits } from "@/lib/localization";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CampaignSettingsForm } from "./settings-form";
import { GroupOffersForm } from "./group-offers-form";
import { customerGroupOfferSettings } from "@/lib/customer-group-offer-options";
import { getCustomerCampaignAttribution } from "@/lib/customer-campaign-attribution";
import { AttributionReport } from "./attribution-report";

type Query = { search?: string; segment?: string; page?: string };
export default async function CustomerCampaignsPage({ params, searchParams }: { params: Promise<{ restaurantSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ restaurantSlug }, raw] = await Promise.all([params, searchParams]);
  const first = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;
  const query: Query = { search: first(raw.search), segment: first(raw.segment), page: first(raw.page) };
  const access = await requireRestaurantAccess(restaurantSlug, RESTAURANT_OWNER_ROLES);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("View customer engagement reports", access.restaurant.id);
  return <FeatureGate feature="orders" restaurantId={access.restaurant.id} restaurantSlug={restaurantSlug}><CampaignContent restaurantId={access.restaurant.id} slug={restaurantSlug} query={query} /></FeatureGate>;
}

async function CampaignContent({ restaurantId, slug, query }: { restaurantId: string; slug: string; query: Query }) {
  noStore();
  const now = new Date();
  const [restaurant, sms] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { name: true, currency: true, loyaltySettings: true, customerAccountEnabled: true, customerCampaignSetting: true, smsSetting: { select: { adminDisabled: true } } } }), getSMSGlobalState(restaurantId),
  ]);
  const settings = customerCampaignSettings(restaurant.customerCampaignSetting?.settings);
  const loyalty = customerLoyaltySettings(restaurant.loyaltySettings, restaurant.currency);
  const period = campaignPeriod(now, settings.sendTime);
  const [report, history, coupons, daily, monthly, pending, attribution] = await Promise.all([
    getCustomerEngagementReport({ restaurantId, currency: restaurant.currency, loyalty, settings, search: query.search, segment: query.segment, page: Number(query.page) }),
    prisma.customerCampaignDelivery.findMany({ where: { restaurantId }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, kind: true, status: true, traceId: true, reasonCode: true, scheduledAt: true, finishedAt: true, customer: { select: { name: true, phone: true } } } }),
    prisma.customerCoupon.findMany({ where: { restaurantId, currency: restaurant.currency, isActive: true, expiresAt: { gt: now } }, orderBy: { createdAt: "desc" }, select: { id: true, code: true, title: true } }),
    prisma.customerCampaignDelivery.count({ where: { restaurantId, campaignDay: period.day, status: { in: ["SENDING", "SENT", "FAILED", "UNKNOWN"] } } }),
    prisma.customerCampaignDelivery.count({ where: { restaurantId, scheduledAt: { gte: period.monthStart }, status: { in: ["SENDING", "SENT", "FAILED", "UNKNOWN"] } } }),
    prisma.customerCampaignDelivery.count({ where: { restaurantId, status: "PENDING" } }),
    getCustomerCampaignAttribution({ restaurantId, currency: restaurant.currency }, now),
  ]);
  const number = (value: number) => formatLocalizedNumber(value, { locale: "fa-IR" });
  const date = (value: Date | null) => value ? formatLocalizedDateTime(value, { locale: "fa-IR", timeZone: "Asia/Tehran" }) : "—";
  const money = (value: bigint) => formatMoneyFromMinorUnits(Number(value), { currency: restaurant.currency, locale: "fa-IR" });
  const href = (page: number) => { const params = new URLSearchParams({ segment: report.segment, page: String(page) }); if (report.search) params.set("search", report.search); return `/dashboard/${slug}/customers/campaigns?${params}`; };
  const canEnable = sms.fullyEnabled && !restaurant.smsSetting?.adminDisabled && restaurant.customerAccountEnabled;
  const warning = !restaurant.customerAccountEnabled ? "عضویت مشتری در منوی آنلاین فعال نیست." : restaurant.smsSetting?.adminDisabled ? "ارسال پیامک این رستوران توسط مدیر محدود شده است." : sms.reason;
  return <div className="space-y-6" dir="rtl">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold">باشگاه مشتریان هدفمند</h1><p className="mt-2 text-sm leading-7 text-muted-foreground">شناخت مشتریان {restaurant.name} و پیشنهادهای به‌موقع، بدون پیامک ناخواسته</p></div><Button asChild variant="outline" className="min-h-11"><Link href={`/dashboard/${slug}/customers`}><ArrowRight aria-hidden="true" className="size-4" />بازگشت به مشتریان</Link></Button></header>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
      { label: "مشتریان وفادار", value: report.summary.loyal, detail: `حداقل ${number(loyalty.loyalOrders)} خرید پرداخت‌شده`, icon: UsersRound },
      { label: "مدتی بدون خرید", value: report.summary.dormant, detail: `بدون خرید موفق در ${number(settings.dormantDays)} روز اخیر`, icon: Repeat2 },
      { label: "تولدهای پیش رو", value: report.summary.birthday, detail: "امروز و ۷ روز آینده · تقویم شمسی", icon: CalendarHeart },
      { label: "دارای رضایت پیامکی", value: report.summary.consented, detail: "اعضای فعال مجاز به دریافت پیشنهاد", icon: MessageSquare },
    ].map(({ label, value, detail, icon: Icon }) => <Card key={label}><CardContent className="p-4"><div className="flex items-center gap-2 text-sm"><Icon className="size-5 text-primary" aria-hidden="true" />{label}</div><p className="my-3 text-2xl font-bold">{number(value)}</p><p className="text-xs text-muted-foreground">{detail}</p></CardContent></Card>)}</div>
    <AttributionReport report={attribution} currency={restaurant.currency} slug={slug} />
    <Card><CardHeader><CardTitle>گزارش گروه‌های مشتری</CardTitle><CardDescription>مبنای فعالیت، آخرین خرید پرداخت‌شده است، نه آخرین ورود. مشتریان بدون رضایت فقط در گزارش دیده می‌شوند و پیام نمی‌گیرند.</CardDescription></CardHeader><CardContent className="space-y-4">
      <form method="get" className="flex flex-wrap items-end gap-3"><div className="min-w-48 flex-1 space-y-2"><Label htmlFor="engagement-search">نام یا شمارهٔ موبایل</Label><Input className="min-h-11" id="engagement-search" name="search" defaultValue={report.search} maxLength={80} /></div><div className="space-y-2"><Label htmlFor="engagement-segment">گروه مشتری</Label><select className="min-h-11 rounded-xl border bg-background px-3 text-sm" name="segment" id="engagement-segment" defaultValue={report.segment}>{[["all", "همهٔ اعضای فعال"], ["loyal", "مشتریان وفادار"], ["dormant", "مدتی بدون خرید"], ["never", "هنوز خرید نکرده‌اند"], ["birthday", "تولدهای پیش رو"], ["consented", "دارای رضایت پیامکی"]].map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div><Button className="min-h-11" type="submit">نمایش گزارش</Button></form>
      {report.customers.length ? <div className="overflow-x-auto"><table className="w-full text-right text-sm"><caption className="sr-only">گزارش فعالیت خرید مشتریان همین رستوران</caption><thead className="border-b text-muted-foreground"><tr>{["مشتری", "خرید موفق", "مجموع خرید", "آخرین خرید", "سطح", "رضایت پیامکی"].map((title) => <th className="whitespace-nowrap p-3" scope="col" key={title}>{title}</th>)}</tr></thead><tbody>{report.customers.map((c) => <tr key={c.id} className="border-b"><td className="p-3"><Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/dashboard/${slug}/customers?member=${c.id}`}>{c.name || "بدون نام"}</Link><p className="mt-1 text-xs text-muted-foreground"><bdi>{c.phone}</bdi></p></td><td className="p-3">{number(c.paidOrders)}</td><td className="whitespace-nowrap p-3">{money(c.totalPaid)}</td><td className="whitespace-nowrap p-3">{date(c.lastPurchaseAt)}</td><td className="p-3">{customerTier(c.paidOrders, loyalty)}</td><td className="p-3"><Badge variant={c.marketingConsent ? "default" : "secondary"}>{c.marketingConsent ? "دارد" : "ندارد"}</Badge></td></tr>)}</tbody></table></div> : <div className="rounded-xl border border-dashed p-8 text-center"><p>مشتری‌ای در این گروه پیدا نشد.</p><p className="mt-2 text-sm text-muted-foreground">پس از عضویت و ثبت خرید، گزارش‌ها به‌روز می‌شوند.</p><Button asChild variant="outline" className="mt-4 min-h-11"><Link href={`/dashboard/${slug}/customers`}>مشاهدهٔ اعضای باشگاه</Link></Button></div>}
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm"><span>{number(report.summary.filtered)} مشتری · صفحه {number(report.page)} از {number(report.pages)}</span><div className="flex gap-2">{report.page > 1 ? <Button asChild variant="outline"><Link href={href(report.page - 1)}>قبلی</Link></Button> : null}{report.page < report.pages ? <Button asChild variant="outline"><Link href={href(report.page + 1)}>بعدی</Link></Button> : null}</div></div>
    </CardContent></Card>
    <Card><CardHeader><CardTitle>پیشنهادهای داخل باشگاه برای گروه‌های مشتری</CardTitle><CardDescription>فقط به اعضای واجد شرایط پس از ورود نمایش داده می‌شود؛ نیاز به پلن پیامک یا رضایت پیامکی ندارد و هیچ پیامی ارسال نمی‌کند.</CardDescription></CardHeader><CardContent><GroupOffersForm slug={slug} settings={customerGroupOfferSettings(restaurant.customerCampaignSetting?.settings)} vipOrders={loyalty.vipOrders} accountEnabled={restaurant.customerAccountEnabled} coupons={coupons} /></CardContent></Card>
{!sms.planEnabled ? <Card className="border-dashed bg-muted/30"><CardContent className="flex flex-col items-center gap-4 p-8 text-center"><LockKeyhole className="size-8 text-primary" aria-hidden="true" /><h2 className="text-xl font-semibold">پیامک هدفمند در پلن فعلی شما فعال نیست</h2><p className="text-sm leading-7 text-muted-foreground">گزارش مشتریان در دسترس است؛ برای فعال‌سازی کمپین‌های پیامکی، پلن دارای قابلیت پیامک انتخاب کنید.</p><Button asChild className="min-h-11"><Link href={`/dashboard/${slug}/billing`}>ارتقای پلن</Link></Button></CardContent></Card> : <Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><CardTitle>کمپین‌های زمان‌بندی‌شده</CardTitle><Badge variant={restaurant.customerCampaignSetting?.enabled ? "default" : "secondary"}>{restaurant.customerCampaignSetting?.enabled ? "فعال" : "خاموش"}</Badge></div><CardDescription>تولد، رسیدن به پاداش، انقضا و دعوت به خرید مجدد؛ با سقف روزانه، ماهانه و فاصلهٔ پیام به هر مشتری</CardDescription></CardHeader><CardContent className="space-y-4">
      {warning ? <div role="status" className="rounded-xl border bg-muted/30 p-4 text-sm leading-7">{warning}<Link className="mr-2 text-primary underline" href={`/dashboard/${slug}/settings#customer-accounts`}>بررسی تنظیمات رستوران</Link></div> : null}
      <div className="rounded-xl border bg-muted/30 p-4 text-sm leading-7">ارسال امروز: {number(daily)} از {number(settings.dailyLimit)} · ماه شمسی: {number(monthly)} از {number(settings.monthlyLimit)} · در صف: {number(pending)}<p className="text-xs text-muted-foreground">آخرین بررسی: {date(restaurant.customerCampaignSetting?.lastRunAt ?? null)} · این سقف‌ها علاوه بر سقف پیامک پلن اعمال می‌شوند.</p></div>
      <CampaignSettingsForm key={slug} slug={slug} name={restaurant.name} settings={settings} enabled={restaurant.customerCampaignSetting?.enabled ?? false} canEnable={canEnable} coupons={coupons} />
      <p className="rounded-xl border border-dashed p-4 text-sm leading-7 text-muted-foreground">{process.env.CUSTOMER_CAMPAIGN_CRON_SECRET?.trim().length && process.env.CUSTOMER_CAMPAIGN_CRON_SECRET.trim().length >= 32 ? "کلید زمان‌بند تنظیم شده؛ اجرای دوره‌ای روی هاست را طبق راهنمای کمپین‌ها فعال کنید." : "ارسال خودکار هنوز آماده نیست: کلید CUSTOMER_CAMPAIGN_CRON_SECRET و اجرای دوره‌ای روی هاست باید تنظیم شوند."} صرف ذخیرهٔ تنظیمات، زمان‌بند هاست را فعال نمی‌کند.</p>
    </CardContent></Card>}
    <Card><CardHeader><CardTitle>تاریخچهٔ کمپین‌ها</CardTitle><CardDescription>۳۰ درخواست اخیر همین رستوران؛ نتیجهٔ نامشخص خودکار تکرار نمی‌شود.</CardDescription></CardHeader><CardContent>{history.length ? <div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead className="border-b text-muted-foreground"><tr>{["مشتری", "کمپین", "وضعیت", "زمان برنامه / نتیجه", "شناسهٔ پیگیری"].map((title) => <th className="whitespace-nowrap p-3" scope="col" key={title}>{title}</th>)}</tr></thead><tbody>{history.map((row) => <tr className="border-b" key={row.id}><td className="p-3">{row.customer.name || "بدون نام"}<p className="mt-1 text-xs text-muted-foreground"><bdi>{row.customer.phone}</bdi></p></td><td className="whitespace-nowrap p-3">{CAMPAIGN_LABELS[row.kind as CampaignKind] || "کمپین"}</td><td className="min-w-48 p-3"><Badge variant={row.status === "SENT" ? "default" : "secondary"}>{CAMPAIGN_STATUS_LABELS[row.status] || "نامشخص"}</Badge>{row.reasonCode ? <p className="mt-2 text-xs leading-6 text-muted-foreground">{CAMPAIGN_REASON_LABELS[row.reasonCode] || "ارسال متوقف شد"}</p> : null}</td><td className="whitespace-nowrap p-3">{date(row.scheduledAt)}<p className="mt-1 text-xs text-muted-foreground">{date(row.finishedAt)}</p></td><td className="p-3"><bdi className="select-all text-xs">{row.traceId}</bdi></td></tr>)}</tbody></table></div> : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">هنوز درخواست کمپینی ثبت نشده است.</p>}</CardContent></Card>
  </div>;
}
