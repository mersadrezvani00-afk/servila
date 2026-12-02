import type { ObservationSource } from "@/lib/operations-types";

export function ObservationStatus({ source }: { source: ObservationSource }) {
  return <div role="status" className="rounded-xl border bg-muted/30 p-4 text-sm leading-7">
    {!source.available ? "ذخیره‌سازی مشترک در دسترس نیست؛ فقط اطلاعات موقت همین پردازش نمایش داده می‌شود. تاریخچه و وضعیت رفع هشدارها ممکن است کامل نباشند. اتصال دیتابیس و migrationها را بررسی کنید." : "اطلاعات از ذخیره‌سازی مشترک PostgreSQL خوانده می‌شود و با راه‌اندازی مجدد برنامه حفظ می‌شود."}
    <p className="mt-1 text-muted-foreground">خطاها: ۳۰ روز اخیر، حداکثر ۱۰٬۰۰۰ رویداد؛ سیگنال سلامت: ۱۵ دقیقهٔ اخیر. تاریخچهٔ هشدارها پس از پایان بازه نیز حفظ می‌شود.</p>
    {source.truncated ? <p>حجم داده از سقف نمایش بیشتر است؛ نرخ‌های سلامت بر اساس دادهٔ محدودشده‌اند و نباید معیار حسابرسی باشند.</p> : null}
  </div>;
}
