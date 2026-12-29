import { PublicGuide } from "@/components/public-guide";
import { publicUrl } from "@/lib/public-links";
import Link from "next/link";

export const dynamic = "force-dynamic";
export const metadata = { title: "نصب سرویلا همراه" };
export default function StaffAppEntry() {
  const web = publicUrl(process.env.STAFF_APP_URL),
    android = publicUrl(process.env.STAFF_ANDROID_APK_URL);
  return (
    <PublicGuide title="نصب سرویلا همراه">
      <p>
        برای مدیر و کارکنان مجموعه. با ایمیل و رمز حساب کارکنان و دسترسی فعال وارد شوید. اولین ورود و دریافت فهرست شیفت
        به اینترنت نیاز دارد.
      </p>
      {process.env.STAFF_APP_VERSION && <p>نسخهٔ منتشرشده {process.env.STAFF_APP_VERSION}</p>}
      <div className="flex flex-wrap gap-4">
        {web && (
          <a className="rounded-xl border px-4 py-2" href={web.href}>
            باز کردن نسخهٔ وب همراه
          </a>
        )}
        {android && (
          <a className="rounded-xl border px-4 py-2" href={android.href}>
            دریافت نسخهٔ اندروید
          </a>
        )}
        {!web && !android && (
          <p role="status">
            لینک نصب عمومی هنوز منتشر نشده است. فعلاً از <Link href="/sign-in">پنل تحت وب</Link> وارد شوید یا لینک نصب
            را از مدیر مجموعه بگیرید.
          </p>
        )}
      </div>
      <h2>نصب نسخهٔ وب</h2>
      <p>
        در اندروید، پیوند نسخهٔ وب همراه را در Chrome باز کنید و از منوی مرورگر نصب برنامه یا افزودن به صفحهٔ اصلی را
        انتخاب کنید. در آیفون همان پیوند را در Safari باز کنید و از منوی اشتراک‌گذاری، Add to Home Screen را بزنید.
      </p>
      <h2>اگر اینترنت قطع شد</h2>
      <p>
        در صورت دریافت مجوز آفلاین شیفت، فقط فروش نقدی داخل سالن تا پایان اعتبار مجوز (حداکثر چهار ساعت) در صف دستگاه
        ثبت می‌شود. سفارش را با شمارهٔ رسید به آشپزخانه اطلاع دهید. پرداخت کارتی، ارسال خودکار به آشپزخانه و پیک در این
        حالت تضمین نمی‌شوند. تا همگام‌سازی و بررسی اختلاف‌ها، دادهٔ برنامه را پاک نکنید.
      </p>
    </PublicGuide>
  );
}
