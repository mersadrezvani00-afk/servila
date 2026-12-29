import {SupportContact} from "@/components/support-contact";
import type { Metadata } from "next";
import Link from "next/link";
import { Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { resolveDefaultSubscriptionPlan } from "@/lib/default-plan";
import { formatLocalizedNumber, formatMoneyFromMinorUnits } from "@/lib/localization";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = { title: "تعرفه‌ها", description: "قیمت و امکانات پلن‌های عمومی سرویلا را مقایسه کنید." };
export const dynamic = "force-dynamic";

const planFeatures = [
  ["allowMenuManagement", "مدیریت منوی دیجیتال"],
  ["allowQRCode", "کد QR منو"],
  ["allowOrdering", "سفارش‌گیری"],
  ["allowPayments", "پرداخت آنلاین"],
  ["allowTableManagement", "مدیریت میزها"],
  ["allowCustomTheme", "شخصی‌سازی ظاهر"],
  ["allowMultiLanguage", "منوی دوزبانه"],
  ["allowStaffAccounts", "حساب کارکنان"],
  ["allowAnalytics", "گزارش فروش"],
  ["smsEnabled", "پیامک"],
] as const;

export default async function PricingPage() {
  const [plans, defaultPlan] = await Promise.all([
    prisma.subscriptionPlan.findMany({
      where: { isActive: true, publiclyListed: true },
      orderBy: [{ interval: "asc" }, { currency: "asc" }, { priceInCents: "asc" }, { name: "asc" }],
      select: {
        id: true, name: true, description: true, priceInCents: true, currency: true, interval: true,
        maxStaffUsers:true, smsLimitPerMonth:true, maxMenuItems: true, maxTables: true, allowMenuManagement: true, allowQRCode: true, allowOrdering: true,
        allowPayments: true, allowTableManagement: true, allowCustomTheme: true, allowMultiLanguage: true,
        allowStaffAccounts: true, allowAnalytics: true, smsEnabled: true,
      },
    }),
    resolveDefaultSubscriptionPlan(prisma),
  ]);
  const trial = plans.find(plan => plan.id === defaultPlan?.id && defaultPlan.signupTrialDays > 0);

  return (
    <main className="mx-auto w-full max-w-6xl space-y-8 px-4 py-8 sm:px-8 sm:py-12">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="inline-flex min-h-11 items-center text-lg font-semibold">سرویلا</Link>
        <Button asChild variant="outline" className="min-h-11"><Link href="/sign-in">ورود</Link></Button>
      </header>
      <section aria-labelledby="public-pricing-title" className="space-y-3">
        <h1 id="public-pricing-title" className="text-3xl font-bold sm:text-4xl">تعرفه‌های سرویلا</h1>
        {trial && defaultPlan ? (
          <p className="leading-7 text-muted-foreground">با ثبت‌نام جدید، پلن «{trial.name}» را {formatLocalizedNumber(defaultPlan.signupTrialDays)} روز بدون پرداخت امتحان کنید.</p>
        ) : null}
        {plans.length ? <p className="text-sm leading-7 text-muted-foreground">مالک از تنظیمات اشتراک، پلن را فعال یا تمدید می‌کند. دسترسی آزمایشی با پایان دوره متوقف می‌شود. {plans.some(p=>p.priceInCents===0) ? "در پلن رایگان، آیتم و میز را تا سقف پلن بدون حذف سابقه انتخاب کنید." : ""}</p> : null}
      </section>
      {plans.length ? (
        <section aria-label="پلن‌های عمومی" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map(plan => (
            <Card key={plan.id}>
              <CardHeader>
                <CardTitle>{plan.name}</CardTitle>
                {plan.description ? <CardDescription className="leading-7">{plan.description}</CardDescription> : null}
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <strong className="text-xl">{plan.priceInCents === 0 ? "رایگان" : formatMoneyFromMinorUnits(plan.priceInCents, { currency: plan.currency })}</strong>
                  {plan.priceInCents > 0 ? <span className="text-sm text-muted-foreground">{plan.interval === "MONTHLY" ? "ماهانه" : "سالانه"}</span> : null}
                </p>
                <ul className="space-y-2 text-sm">
                  {planFeatures.filter(([key]) => plan[key]).map(([key, label]) => (
                    <li className="flex items-center gap-2" key={key}><Check aria-hidden="true" className="size-4 shrink-0 text-primary" />{label}</li>
                  ))}
                  {plan.allowMenuManagement ? <li className="text-muted-foreground">{plan.maxMenuItems === null ? "آیتم نامحدود" : `تا ${formatLocalizedNumber(plan.maxMenuItems)} آیتم`}</li> : null}
                  {plan.allowTableManagement ? <li className="text-muted-foreground">{plan.maxTables === null ? "میز نامحدود" : `تا ${formatLocalizedNumber(plan.maxTables)} میز`}</li> : null}
                  {plan.allowStaffAccounts && <li>{plan.maxStaffUsers===null?"کارکنان نامحدود":"سقف کارکنان "+formatLocalizedNumber(plan.maxStaffUsers)+" نفر"}</li>}
                  {plan.allowOrdering && <li className="leading-7">صندوق، آشپزخانه، انبار، مشتریان، کیف پول، رزرو و پیک با توجه به مجوز و تنظیمات مجموعه</li>}
                  {plan.smsEnabled && <li className="leading-7">{plan.smsLimitPerMonth===null?"بدون سقف ماهانهٔ پلن":"سقف ماهانهٔ پیامک "+formatLocalizedNumber(plan.smsLimitPerMonth)}؛ هزینهٔ ارسال به سرویس‌دهنده و اعتبار پیامک وابسته است.</li>}
                </ul>
              </CardContent>
            </Card>
          ))}
        </section>
      ) : <p role="status" className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">فعلاً پلن عمومی منتشر نشده است.</p>}
      <Button asChild className="min-h-11"><Link href="/register?source=pricing">{trial ? "شروع دورهٔ آزمایشی" : "ساخت حساب رستوران"}</Link></Button>
      <SupportContact/>
    </main>
  );
}
