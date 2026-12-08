import "server-only";
import { planEntitlementWhere } from "@/lib/subscriptions";

import { paymentProviderIsConfigured } from "@/lib/payments/provider-registry";
import { prisma } from "@/lib/prisma";
import { buildPublicOrderPath } from "@/lib/public-order";
import { defaultRestaurantOperations, orderingAvailability, restaurantOperationsSchema } from "@/lib/restaurant-operation-options";

type LaunchLink = { href: string; label: string; external?: boolean };
type LaunchStep = { id: string; label: string; state: "ready" | "next" | "waiting" | "blocked" | "optional"; detail: string; link?: LaunchLink };

export async function getRestaurantLaunchProgress(restaurantId: string) {
  const [restaurant, platform] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({
      where: { id: restaurantId },
      select: {
        slug: true, status: true, currency: true, timezone: true, orderMode: true, orderingMode: true, paymentMode: true, operationsSettings: true,
        categories: { where: { isActive: true }, take: 1, select: { id: true } },
        menuItems: { where: { isAvailable: true, category: { isActive: true, restaurantId } }, take: 1, select: { id: true } },
        tables: { where: { status: "ACTIVE", publicToken: { not: "" } }, orderBy: [{ code: "asc" }, { id: "asc" }], take: 1, select: { id: true, name: true } },
        subscriptions: {
          where: planEntitlementWhere(), orderBy: { createdAt: "desc" }, take: 1,
          select: { plan: { select: { allowMenuManagement: true, allowTableManagement: true, allowQRCode: true, allowOrdering: true, allowPayments: true } } },
        },
      },
    }),
    prisma.platformSetting.findUnique({ where: { key: "platform" }, select: { enablePublicMenus: true, enableOrdering: true, enablePayments: true, maintenanceMode: true } }),
  ]);
  const dashboard = `/dashboard/${restaurant.slug}`;
  const plan = restaurant.subscriptions[0]?.plan;
  const planLink: LaunchLink = { href: `${dashboard}/billing`, label: "مشاهدهٔ پلن" };
  const menuLink: LaunchLink = { href: `${dashboard}/menu`, label: "مدیریت آیتم‌های منو" };
  const categoriesLink: LaunchLink = { href: `${dashboard}/categories`, label: "مدیریت دسته‌ها" };
  const tablesLink: LaunchLink = { href: `${dashboard}/tables`, label: "مدیریت میزها" };
  const previewLink: LaunchLink = { href: `${buildPublicOrderPath(restaurant.slug)}?skipTable=1`, label: "باز کردن منوی مشتری", external: true };
  const firstTable = restaurant.tables[0];
  const categoryReady = restaurant.categories.length > 0, itemReady = restaurant.menuItems.length > 0;
  const tableRequired = restaurant.orderMode === "TABLE";
  const publicationEnabled = restaurant.status === "ACTIVE" && !platform?.maintenanceMode && platform?.enablePublicMenus !== false;
  const publicReady = publicationEnabled && itemReady;
  const publicIssue = !itemReady ? "ابتدا آیتمِ موجود را در یک دستهٔ فعال قرار دهید."
    : platform?.maintenanceMode ? "پلتفرم در حالت نگهداری است."
      : "نمایش منوهای عمومی در پلتفرم غیرفعال است.";
  const printReady = publicReady && plan?.allowQRCode === true && (tableRequired
    ? Boolean(firstTable && plan.allowTableManagement) : plan.allowMenuManagement);
  const printLink: LaunchLink = tableRequired && firstTable
    ? { href: `${dashboard}/tables?printTable=${encodeURIComponent(firstTable.id)}#table-qr-print`, label: "چاپ QR میز" }
    : { href: `${dashboard}/menu#main-menu-qr`, label: "چاپ QR منوی عمومی" };

  const steps: LaunchStep[] = [
    categoryReady
      ? { id: "category", label: "دستهٔ اول", state: "ready", detail: "دستهٔ فعال در منو دارید.", link: plan?.allowMenuManagement ? categoriesLink : undefined }
      : { id: "category", label: "دستهٔ اول", state: plan?.allowMenuManagement ? "next" : "blocked", detail: plan?.allowMenuManagement ? "یک دسته بسازید یا دستهٔ موجود را فعال کنید." : "مدیریت منو در پلن فعلی فعال نیست.", link: plan?.allowMenuManagement ? categoriesLink : planLink },
    itemReady
      ? { id: "item", label: "آیتم اول", state: "ready", detail: "آیتم موجود در دستهٔ فعال ثبت شده است.", link: plan?.allowMenuManagement ? menuLink : undefined }
      : { id: "item", label: "آیتم اول", state: !categoryReady ? "waiting" : plan?.allowMenuManagement ? "next" : "blocked", detail: categoryReady ? "یک آیتم موجود به دستهٔ فعال اضافه کنید." : "ابتدا یک دسته را فعال کنید.", link: categoryReady ? plan?.allowMenuManagement ? menuLink : planLink : undefined },
    firstTable
      ? { id: "table", label: "میز اول", state: "ready", detail: `میز «${firstTable.name}» برای پیوند QR فعال است.`, link: plan?.allowTableManagement ? tablesLink : undefined }
      : { id: "table", label: "میز اول", state: !tableRequired ? "optional" : plan?.allowTableManagement ? "next" : "blocked", detail: !tableRequired ? "در این شیوهٔ سفارش‌گیری، می‌توانید منو را بدون میز استفاده کنید." : plan?.allowTableManagement ? "یک میز بسازید یا یکی از میزها را فعال کنید." : "مدیریت میز در پلن فعلی فعال نیست.", link: plan?.allowTableManagement ? tablesLink : planLink },
    { id: "preview", label: "پیش‌نمایش موبایل", state: publicReady ? "ready" : itemReady ? "blocked" : "waiting", detail: publicReady ? "منوی منتشرشده را در نمای مشتری بررسی کنید." : publicIssue, link: publicReady ? previewLink : undefined },
    { id: "qr", label: "QR قابل چاپ", state: printReady ? "ready" : !publicReady || (tableRequired && !firstTable) ? "waiting" : "blocked", detail: printReady
      ? "فایل چاپی و پیش‌نمایش QR آماده‌اند."
      : !publicReady ? "ابتدا منوی عمومی را آماده کنید."
        : tableRequired && !firstTable ? "برای چاپ QR میز، یک میز را فعال کنید."
          : "چاپ QR یا دسترسی به صفحهٔ چاپ در پلن فعلی فعال نیست.", link: printReady ? printLink : publicReady && (!tableRequired || firstTable) ? planLink : undefined },
  ];

  const operations = restaurantOperationsSchema.safeParse(restaurant.operationsSettings ?? defaultRestaurantOperations());
  const hours = operations.success ? orderingAvailability(operations.data, restaurant.timezone) : { available: false, reason: "تنظیمات ساعت سفارش‌گیری نیازمند بررسی است." };
  let ordering = "تنظیمات سفارش‌گیری فعال است.";
  if (!publicReady) ordering = "برای سفارش‌گیری ابتدا منوی عمومی را آماده کنید.";
  else if (!plan?.allowOrdering) ordering = "سفارش‌گیری در پلن فعلی فعال نیست.";
  else if (platform?.enableOrdering === false) ordering = "سفارش‌گیری در پلتفرم غیرفعال است.";
  else if (restaurant.orderingMode !== "ORDER_ACTIVE") ordering = "منو در حالت مشاهده است. سفارش‌گیری را در تنظیمات فعال کنید.";
  else if (tableRequired && !firstTable) ordering = "سفارش در محل به میز فعال و اسکن QR آن نیاز دارد.";
  else if (!hours.available) ordering = hours.reason || "ساعت سفارش‌گیری رستوران به پایان رسیده است.";
  else if (restaurant.paymentMode === "ONLINE_ONLY" && (platform?.enablePayments === false || !plan.allowPayments ||
    !["IRR", "TOMAN"].includes(restaurant.currency.toUpperCase()) || !(await paymentProviderIsConfigured(restaurantId)))) {
    ordering = "روش پرداخت فقط آنلاین است. درگاه را در تنظیمات بررسی کنید.";
  }

  const next = steps.find(step => step.state === "next" || step.state === "blocked");
  const orderingLink = plan?.allowOrdering ? { href: `${dashboard}/settings#customer-order-settings`, label: "تنظیمات سفارش‌گیری" } : planLink;
  return { steps, next, publicReady, ordering, orderingLink };
}
