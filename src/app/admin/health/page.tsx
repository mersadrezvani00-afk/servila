import Link from "next/link";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";
import { getOperationsHealth } from "@/lib/operations-health";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatLocalizedDateTime } from "@/lib/localization";
export const dynamic = "force-dynamic";
const labels = { OK: "سالم", DEGRADED: "نیازمند بررسی", DOWN: "اختلال", NOT_CONFIGURED: "پیکربندی نشده" };
const names: Record<string, string> = { "customer-campaigns": "زمان‌بند پیامک مشتریان", operations: "پایش خطاها و هشدارها", backup: "پشتیبان‌گیری دیتابیس", "restore-check": "آزمون بازیابی نسخهٔ پشتیبان" };
export default async function AdminHealthPage() {
  await requireAdminCrossTenantAccess("View platform dependency and scheduled-job health");
  const health = await getOperationsHealth();
  const date = (value: string | null) => value ? formatLocalizedDateTime(value, { locale: "fa-IR", timeZone: "Asia/Tehran" }) : "هنوز ثبت نشده";
  return <div className="space-y-6" dir="rtl"><header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold">سلامت عملیاتی</h1><p className="mt-2 text-sm text-muted-foreground">بررسی اتصال واقعی و آخرین اجرای موفق؛ ذخیرهٔ تنظیمات به معنی اجرای زمان‌بند یا داشتن بکاپ نیست.</p></div><Button asChild variant="outline" className="min-h-11"><a href="/admin/health">بررسی دوباره</a></Button></header>
    <div className="grid gap-4 sm:grid-cols-2">{[["database", "PostgreSQL"], ["redis", "Redis"]].map(([key, label]) => { const item = health[key as "database" | "redis"]; return <Card key={key}><CardHeader><CardTitle>{label}</CardTitle></CardHeader><CardContent><Badge variant={item.status === "OK" ? "default" : "secondary"}>{labels[item.status]}</Badge><p className="mt-3 text-sm">زمان پاسخ: {item.latencyMs.toLocaleString("fa-IR")} میلی‌ثانیه</p></CardContent></Card>; })}</div>
    <Card><CardHeader><CardTitle>زمان‌بند و پشتیبان</CardTitle><CardDescription>برای هر کار باید اجرای دوره‌ای روی هاست تنظیم شود. وضعیت نامشخص یا بدون سابقه، سالم نمایش داده نمی‌شود.</CardDescription></CardHeader><CardContent><div className="overflow-x-auto"><table className="w-full text-right text-sm"><caption className="sr-only">آخرین اجرای موفق کارهای عملیاتی</caption><thead><tr>{["کار", "وضعیت", "شروع اخیر", "پایان اخیر", "آخرین موفقیت"].map(t => <th scope="col" className="whitespace-nowrap p-3" key={t}>{t}</th>)}</tr></thead><tbody>{health.jobs.map(job => <tr className="border-t" key={job.name}><th scope="row" className="whitespace-nowrap p-3 font-medium">{names[job.name]}</th><td className="p-3"><Badge variant={job.status === "OK" ? "default" : "secondary"}>{labels[job.status]}</Badge></td><td className="whitespace-nowrap p-3">{date(job.lastStartedAt)}</td><td className="whitespace-nowrap p-3">{date(job.lastFinishedAt)}</td><td className="whitespace-nowrap p-3">{date(job.lastSucceededAt)}</td></tr>)}</tbody></table></div></CardContent></Card>
    <Card><CardContent className="space-y-3 p-5 text-sm leading-7"><p>بکاپ باید رمزنگاری‌شده و خارج از public و مخزن گیت نگه‌داری شود؛ نگه‌داشتن یک نسخه روی همان هاست کافی نیست. فایل‌های uploads و کلیدهای لازم برای رمزگشایی تنظیمات نیز باید در برنامهٔ بازیابی مستقل لحاظ شوند.</p><p>آزمون بازیابی فقط در دیتابیس خالیِ مجزا مجاز است؛ هیچ reset یا restore روی دیتابیس اصلی از این صفحه انجام نمی‌شود.</p><Link className="text-primary underline" href="/admin/alerts">مشاهدهٔ هشدارهای ثبت‌شده</Link></CardContent></Card>
  </div>;
}
