import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import type { getCustomerInsights, getCustomerPurchaseProfile } from "@/lib/customer-insights";
import { formatDisplayLabel } from "@/lib/localization";
import { customerReportFormatters, type CustomerReportFormat as Format } from "@/lib/customer-profile-options";

export function CustomerInsightSummary({ report, format }: { report: Awaited<ReturnType<typeof getCustomerInsights>>; format: Format }) {
  const { money, number } = customerReportFormatters(format), s = report.summary;
  const cards = [
    { label: "اعضای باشگاه", value: number(s.total), detail: "عضویت مستقل در همین رستوران" },
    { label: "رضایت پیامک پیشنهاد", value: number(s.consented), detail: "فقط اعضای فعال و دارای رضایت" },
    { label: "فروش اعضای باشگاه", value: money(s.memberRevenue), detail: "وجه موفق دریافتی · شامل خرید مهمان با همین موبایل" },
    { label: "نرخ بازگشت", value: `${number(report.returnRate)}٪`, detail: `${number(s.repeatBuyers)} عضو با حداقل ۲ خرید از ${number(s.buyers)} عضو خریدار` },
    { label: "پاداش مصرف‌شده", value: number(s.redeemedRewards), detail: "فقط سفارش تسویه‌شده و لغونشده" },
    { label: "هزینهٔ پاداش‌ها", value: money(s.discountCost), detail: "تخفیف پاداشِ سفارش تسویه‌شده؛ نه سبدهای پرداخت‌نشده" },
    { label: "مشتریان ویژه", value: number(s.vip), detail: "بر اساس حد نصاب خرید در تنظیمات باشگاه" },
    { label: "پاداش استفاده‌نشده", value: number(s.unused), detail: "عضو فعال با پاداش معتبر و موجود" },
  ];
  return <div className="space-y-3"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(({ label, value, detail }) => <Card key={label}><CardContent className="p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-2 break-words text-xl font-bold">{value}</p><p className="mt-2 text-xs leading-6 text-muted-foreground">{detail}</p></CardContent></Card>)}</div><p className="text-xs leading-6 text-muted-foreground">گزارش از ابتدای سابقه با واحد پول فعلی است. سفارش لغوشده، پرداخت ناموفق، برگشت‌خورده و واحد پول دیگر محاسبه نمی‌شوند. خرید کاملاً رایگان، امتیاز یا مراجعهٔ جدید ایجاد نمی‌کند.</p></div>;
}

export function CustomerPurchaseDetails({ profile, format, slug }: { profile: NonNullable<Awaited<ReturnType<typeof getCustomerPurchaseProfile>>>; format: Format; slug: string }) {
  const { money, number, date } = customerReportFormatters(format);
  return <div className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-3">{[["میانگین خرید", money(profile.metrics.averagePurchase)], ["آخرین خرید", date(profile.metrics.lastPurchaseAt)], ["پاداش معتبر", number(profile.metrics.unusedRewards)]].map(([label, value]) => <div className="rounded-xl border bg-muted/20 p-3" key={label}><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 break-words text-sm font-semibold">{value}</p></div>)}</div>
    <section><h3 className="font-semibold">آیتم‌های محبوب</h3><p className="mt-1 text-xs leading-6 text-muted-foreground">۵ آیتم پرتکرار در سفارش‌های دارای پرداخت موفق؛ نام زمان سفارش حفظ می‌شود.</p>{profile.favorites.length ? <ul className="mt-3 divide-y rounded-xl border">{profile.favorites.map((item) => <li key={item.key} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><span>{item.name}</span><span className="text-muted-foreground">{number(item.quantity)} عدد در {number(item.orders)} سفارش</span></li>)}</ul> : <p className="mt-3 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">هنوز آیتمی در خرید موفق این مشتری ثبت نشده است.</p>}</section>
    <section><h3 className="font-semibold">آخرین ۱۰ سفارش</h3>{profile.recentOrders.length ? <ul className="mt-3 divide-y rounded-xl border">{profile.recentOrders.map((order) => <li key={order.id} className="flex flex-wrap items-start justify-between gap-3 p-3 text-sm"><div><Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/dashboard/${slug}/orders?search=${order.id}`}>سفارش #{number(order.orderNumber)}</Link><p className="mt-1 text-xs text-muted-foreground">{date(order.createdAt)} · {formatDisplayLabel(order.status)}</p></div><div><p>{money(order.totalInCents)}</p><p className="mt-1 text-xs text-muted-foreground">{order.settled && order.totalInCents === 0 ? "تسویهٔ بدون دریافت وجه" : `پرداخت موفق: ${money(order.paid)}`}</p></div></li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">سفارشی برای این مشتری ثبت نشده است.</p>}</section>
  </div>;
}
