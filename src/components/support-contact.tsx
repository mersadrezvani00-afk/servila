import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { toLatinDigits } from "@/lib/mobile-phone";

export async function SupportContact() {
  const config = await prisma.platformSetting.findUnique({
    where: { key: "platform" },
    select: { supportEmail: true, supportPhone: true },
  });
  const email = config?.supportEmail?.trim();
  const phone = toLatinDigits(config?.supportPhone ?? "").replace(/[^+0-9]/g, "");
  return (
    <aside aria-label="راه‌های تماس" className="space-y-2 rounded-xl border bg-card p-4 text-sm leading-7">
      <h2 className="font-semibold">پشتیبانی سرویلا</h2>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-primary underline">
        {phone && (
          <a dir="ltr" href={"tel:" + phone}>
            {phone}
          </a>
        )}
        {email && (
          <a dir="ltr" className="break-all" href={"mailto:" + email}>
            {email}
          </a>
        )}
        <Link href="/guide">راهنمای راه‌اندازی</Link>
      </div>
      {process.env.SUPPORT_HOURS && <p>زمان پاسخ‌گویی {process.env.SUPPORT_HOURS}</p>}
      {!email && !phone && <p>اطلاعات تماس عمومی منتشر نشده است. برای دسترسی کارکنان از مدیر مجموعه کمک بگیرید.</p>}
    </aside>
  );
}
