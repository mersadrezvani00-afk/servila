import {
  BellRing,
  Check,
  ChefHat,
  Clock3,
  QrCode,
  ReceiptText,
  Utensils,
} from "lucide-react";
import Link from "next/link";

export function AuthProductVisual() {
  return (
    <section className="relative hidden min-h-screen overflow-hidden bg-[#171717] p-10 text-white lg:flex lg:flex-col lg:justify-between">
      <div className="pointer-events-none absolute -left-24 top-10 size-80 rounded-full bg-[#e75c00]/20 blur-[90px]" />
      <div className="pointer-events-none absolute -right-16 bottom-16 size-72 rounded-full bg-[#e75c00]/10 blur-[100px]" />

      <Link className="relative z-10 flex w-fit items-center gap-3 text-lg font-semibold" href="/">
        <span className="grid size-10 place-items-center rounded-[14px] bg-[#e75c00] text-white">
          <Utensils className="size-5" />
        </span>
        میزینو
      </Link>

      <div className="relative z-10 mx-auto w-full max-w-xl">
        <div className="auth-float-slow rounded-[20px] border border-white/10 bg-white/[0.07] p-3 shadow-2xl shadow-black/20 backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-white/10 px-3 pb-3">
            <div>
              <p className="text-sm font-semibold">آشپزخانه مرکزی</p>
              <p className="mt-1 text-xs text-white/45">سفارش‌ها در لحظه همگام می‌شوند</p>
            </div>
            <span className="flex items-center gap-2 rounded-full bg-[#e75c00]/15 px-3 py-1.5 text-xs text-[#ffb27d]">
              <span className="size-1.5 animate-pulse rounded-full bg-[#e75c00]" />
              سیستم آنلاین
            </span>
          </div>

          <div className="grid gap-3 p-3 sm:grid-cols-3">
            {[
              { id: "#2049", item: "برگر مخصوص × ۲", status: "جدید", active: true },
              { id: "#2048", item: "پاستا آلفردو", status: "در حال آماده‌سازی" },
              { id: "#2047", item: "سالاد سزار × ۲", status: "آماده تحویل" },
            ].map((order) => (
              <div
                className="rounded-2xl border border-white/10 bg-white/[0.06] p-4"
                key={order.id}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs text-white/45">{order.id}</span>
                  <span
                    className={
                      order.active
                        ? "rounded-full bg-[#e75c00] px-2 py-1 text-[10px] font-medium"
                        : "rounded-full bg-white/10 px-2 py-1 text-[10px] text-white/65"
                    }
                  >
                    {order.status}
                  </span>
                </div>
                <ChefHat className="mt-7 size-5 text-[#e75c00]" />
                <p className="mt-3 text-sm font-medium">{order.item}</p>
                <div className="mt-4 flex items-center gap-1.5 text-[11px] text-white/40">
                  <Clock3 className="size-3" />
                  {order.active ? "همین حالا" : "۴ دقیقه قبل"}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="auth-float-fast absolute -right-7 -top-16 w-48 rounded-2xl border border-white/10 bg-[#242424]/90 p-4 shadow-2xl backdrop-blur-xl">
          <span className="grid size-9 place-items-center rounded-xl bg-[#e75c00]/15 text-[#e75c00]">
            <QrCode className="size-4" />
          </span>
          <p className="mt-4 text-xs text-white/45">سفارش QR جدید</p>
          <p className="mt-1 text-sm font-semibold">میز شماره ۸</p>
        </div>

        <div className="auth-float-medium absolute -bottom-16 left-4 w-56 rounded-2xl border border-white/10 bg-[#242424]/90 p-4 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center gap-3">
            <span className="relative grid size-10 place-items-center rounded-xl bg-[#e75c00]/15 text-[#e75c00]">
              <BellRing className="size-4" />
              <span className="absolute -left-0.5 -top-0.5 size-2 animate-ping rounded-full bg-[#e75c00]" />
            </span>
            <div>
              <p className="text-sm font-semibold">درخواست گارسون</p>
              <p className="mt-1 text-xs text-white/45">میز ۱۲ · همین حالا</p>
            </div>
          </div>
        </div>

        <div className="auth-float-slow absolute -bottom-10 -right-3 grid size-14 place-items-center rounded-2xl bg-[#e75c00] shadow-xl shadow-[#e75c00]/20">
          <ReceiptText className="size-6" />
        </div>
      </div>

      <div className="relative z-10 max-w-xl">
        <div className="mb-5 flex items-center gap-2 text-sm text-white/55">
          <span className="grid size-6 place-items-center rounded-full bg-[#e75c00]">
            <Check className="size-3.5" />
          </span>
          QR Ordering · Realtime KDS · Waiter Call
        </div>
        <h2 className="text-3xl font-semibold leading-[1.65]">
          تمام عملیات رستوران،
          <br />
          در یک فضای کاری زنده
        </h2>
        <p className="mt-4 max-w-lg text-sm leading-7 text-white/50">
          سفارش، آشپزخانه و تیم سالن را بدون تأخیر و از یک پنل مدیریت کنید.
        </p>
      </div>
    </section>
  );
}
