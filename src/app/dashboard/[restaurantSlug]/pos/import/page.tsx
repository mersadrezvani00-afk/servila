import Link from "next/link";
import { requireRestaurantOwner } from "@/lib/tenant";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { ImportForm } from "./import-form";

export default async function Page({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug: slug } = await params;
  const access = await requireRestaurantOwner(slug);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
  const items = await prisma.menuItem.findMany({
    where: { restaurantId: access.restaurant.id, isAvailable: true, category: { isActive: true } },
    select: { name: true, slug: true, priceInCents: true },
    orderBy: { name: "asc" },
  });
  return (
    <main className="mx-auto grid max-w-3xl gap-5">
      <Link href={"/dashboard/" + slug + "/pos"} className="text-primary">
        بازگشت به صندوق
      </Link>
      <h1 className="text-2xl font-bold">ورود یک سفارش بیرون‌بر از فایل</h1>
      <p className="text-sm leading-7">
        فایل مجاز را با شناسهٔ آیتم منوی همین شعبه، تعداد و قیمت واحد به کوچک‌ترین واحد پول منو آماده کنید. شناسهٔ مرجع
        باید برای هر کانال یکتا باشد. ثبت، یک سفارش واقعی و پرداخت‌نشده می‌سازد. فقط آیتم ساده یا گزینه‌های پیش‌فرض
        پذیرفته می‌شوند. برای سفارش‌هایی که قبلاً تسویه شده‌اند استفاده نکنید.
      </p>
      <ImportForm slug={slug} items={items} />
      <Link className="text-primary underline" href={"/dashboard/" + slug + "/orders"}>
        تغییر وضعیت یا لغو در سفارش‌ها
      </Link>
      <p className="text-xs">وضعیت و لغو در سامانهٔ مبدأ باید جداگانه تطبیق داده شود.</p>
    </main>
  );
}
