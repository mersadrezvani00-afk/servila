import {planEntitlementWhere} from "@/lib/subscriptions";
import Link from "next/link";
import { Plus, Search } from "lucide-react";

import { FlashBanner } from "@/components/admin/flash-banner";
import { ActionForm } from "@/components/ui/action-form";
import { RestaurantDirectoryTable, type RestaurantDirectoryItem } from "@/components/admin/restaurant-directory-table";
import { Button } from "@/components/ui/button";
import { CurrencySelect } from "@/components/ui/currency-select";
import { ImageUploadField } from "@/components/ui/image-upload-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDisplayLabel } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";
import { saveRestaurant } from "../actions";

type RestaurantSearchParams = Promise<{
  q?: string;
  status?: string;
  plan?: string;
  from?: string;
  to?: string;
  sort?: string;
  page?: string;
  flashType?: "success" | "error" | "info";
  flashMessage?: string;
}>;

const pageSize = 10;

export default async function AdminRestaurantsPage({
  searchParams,
}: {
  searchParams: RestaurantSearchParams;
}) {
  await requireAdminCrossTenantAccess("View platform-wide restaurant directory");
  const params = await searchParams;
  const query = params.q?.trim() ?? "";
  const status = params.status ?? "all";
  const plan = params.plan ?? "all";
  const sort = params.sort ?? "newest";
  const page = Math.max(Number.parseInt(params.page ?? "1", 10) || 1, 1);
  const from = params.from ? new Date(params.from) : null;
  const to = params.to ? new Date(params.to) : null;

  const restaurants = await prisma.restaurant.findMany({
    where: {
      ...(status !== "all" ? { status: status as "ACTIVE" | "ARCHIVED" | "SUSPENDED" } : {}),
      ...(query
        ? {
            OR: [
              { name: { contains: query, mode: "insensitive" } },
              { slug: { contains: query, mode: "insensitive" } },
              {
                users: {
                  some: {
                    user: {
                      OR: [
                        { name: { contains: query, mode: "insensitive" } },
                        { email: { contains: query, mode: "insensitive" } },
                      ],
                    },
                  },
                },
              },
            ],
          }
        : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: from } : {}),
              ...(to ? { lte: to } : {}),
            },
          }
        : {}),
      ...(plan !== "all"
        ? {
            subscriptions: {
              some: {
                planId: plan,
                ...planEntitlementWhere(),
              },
            },
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    include: {
      users: {
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      },
      categories: { select: { id: true } },
      menuItems: { select: { id: true } },
      tables: { select: { id: true } },
      subscriptions: {
        where: planEntitlementWhere(),
        orderBy: { createdAt: "desc" },
        take: 1,
        include: { plan: true },
      },
      _count: { select: { orders: true, payments: true } },
    },
  });

  const restaurantIds = restaurants.map((restaurant) => restaurant.id);
  const [orderGroups, paymentGroups, plans] = await Promise.all([
    prisma.order.groupBy({
      by: ["restaurantId"],
      where: { restaurantId: { in: restaurantIds } },
      _count: { _all: true },
    }),
    prisma.payment.groupBy({
      by: ["restaurantId"],
      where: { restaurantId: { in: restaurantIds }, status: "SUCCEEDED" },
      _sum: { amountInCents: true },
    }),
    prisma.subscriptionPlan.findMany({
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true },
    }),
  ]);

  const orderCounts = new Map(orderGroups.map((group) => [group.restaurantId, group._count._all]));
  const revenueCounts = new Map(paymentGroups.map((group) => [group.restaurantId, group._sum.amountInCents ?? 0]));
  const planMap = new Map(plans.map((planRecord) => [planRecord.id, planRecord.name]));

  const directoryRows: RestaurantDirectoryItem[] = restaurants.map((restaurant) => {
    const currentSubscription = restaurant.subscriptions[0];
    const ownerMemberships = restaurant.users.filter((membership) => membership.role === "RESTAURANT_OWNER");
    const ownerSummary =
      ownerMemberships
        .map((membership) => membership.user.name ?? membership.user.email)
        .join(", ") || "No owner assigned";
    const planName = currentSubscription?.plan ? currentSubscription.plan.name : "No plan";
    const warnings = getPlanWarnings(restaurant, currentSubscription?.plan);

    return {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      status: restaurant.status,
      createdAt: restaurant.createdAt.toISOString(),
      ownerSummary,
      ownerEmails: ownerMemberships.map((membership) => membership.user.email),
      planName,
      planStatus: currentSubscription ? `${formatDisplayLabel(currentSubscription.status)} · ${planMap.get(currentSubscription.planId) ?? currentSubscription.plan.name}` : "بدون اشتراک",
      categoriesCount: restaurant.categories.length,
      menuItemsCount: restaurant.menuItems.length,
      tablesCount: restaurant.tables.length,
      usersCount: restaurant.users.length,
      ordersCount: orderCounts.get(restaurant.id) ?? restaurant._count.orders,
      revenueInCents: revenueCounts.get(restaurant.id) ?? 0,
      warnings,
    };
  });

  const sortedRows = sortRestaurants(directoryRows, sort);
  const total = sortedRows.length;
  const pageCount = Math.max(Math.ceil(total / pageSize), 1);
  const currentPage = Math.min(page, pageCount);
  const paginatedRows = sortedRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="w-full space-y-8">
      <FlashBanner type={params.flashType} message={params.flashMessage} />

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Operations</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">مدیریت رستوران‌ها</h1>
          <p className="mt-2 max-w-2xl text-sm leading-7 text-muted-foreground">
            فهرست رستوران‌ها در کنار پنل ایجاد، بدون ترکیب فرم‌های سنگین با محتوای عملیاتی.
          </p>
        </div>
        <Button asChild className="rounded-xl bg-primary text-primary-foreground hover:opacity-90">
          <Link href="#create-restaurant">
            <Plus className="size-4" />
            ایجاد رستوران
          </Link>
        </Button>
      </header>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(22rem,0.65fr)]" dir="ltr">
        <section className="min-w-0 rounded-xl border border-border bg-card p-5 shadow-sm sm:p-6" dir="rtl">
          <form className="mb-6 grid gap-3 border-b border-border pb-6 md:grid-cols-2 xl:grid-cols-4 xl:items-end">
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="q">جست‌وجو</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground/70" />
                <Input
                  className="h-10 rounded-xl border-border bg-muted/40 pr-9 shadow-none focus-visible:ring-primary/20"
                  defaultValue={query}
                  id="q"
                  name="q"
                  placeholder="نام، اسلاگ یا مالک"
                />
              </div>
            </div>
            <SelectField label="وضعیت" name="status" value={status} options={["all", "ACTIVE", "SUSPENDED", "ARCHIVED"]} labels={["همه", "فعال", "تعلیق‌شده", "آرشیوشده"]} />
            <SelectField label="پلن" name="plan" value={plan} options={["all", ...plans.map((planRecord) => planRecord.id)]} labels={["همه پلن‌ها", ...plans.map((planRecord) => planRecord.name)]} />
            <SelectField label="مرتب‌سازی" name="sort" value={sort} options={["newest", "oldest", "name_asc", "most_orders", "most_revenue"]} labels={["جدیدترین", "قدیمی‌ترین", "نام A-Z", "بیشترین سفارش", "بیشترین درآمد"]} />
            <div className="flex gap-2 xl:col-span-3 xl:justify-end">
              <Button className="rounded-xl bg-foreground text-background hover:opacity-90" type="submit">
                اعمال فیلتر
              </Button>
              <Button asChild className="rounded-xl" variant="ghost">
                <Link href="/admin/restaurants">پاک‌کردن</Link>
              </Button>
            </div>
          </form>

          <RestaurantDirectoryTable page={currentPage} pageCount={pageCount} restaurants={paginatedRows} total={total} />

          <div className="mt-6 flex items-center justify-between gap-3 border-t border-border pt-5">
            <PaginationLink currentPage={currentPage} disabled={currentPage <= 1} direction="prev" searchParams={params} />
            <PaginationLink currentPage={currentPage} disabled={currentPage >= pageCount} direction="next" searchParams={params} />
          </div>
        </section>

        <aside
          className="scroll-mt-24 rounded-xl border border-border bg-card p-5 shadow-sm sm:p-6 xl:sticky xl:top-24"
          dir="rtl"
          id="create-restaurant"
        >
          <div className="mb-6">
            <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
              <Plus className="size-4" />
            </span>
            <h2 className="mt-4 text-lg font-semibold text-foreground">ایجاد رستوران</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">اطلاعات پایه را وارد کنید. تنظیمات تکمیلی بعداً قابل ویرایش است.</p>
          </div>
          <ActionForm action={saveRestaurant} className="grid gap-4">
            <input name="returnTo" type="hidden" value="/admin/restaurants" />
            <Field label="نام" name="name" />
            <Field label="اسلاگ" name="slug" />
            <CurrencySelect defaultValue="TOMAN" id="restaurant-currency-new" />
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
              <Field label="زبان/منطقه" name="locale" defaultValue="fa-IR" />
              <Field label="منطقه زمانی" name="timezone" defaultValue="Asia/Tehran" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="status">وضعیت</Label>
              <select className="h-10 w-full rounded-xl border border-border bg-muted/40 px-3 text-sm" defaultValue="ACTIVE" id="status" name="status">
                <option value="ACTIVE">فعال</option>
                <option value="SUSPENDED">تعلیق‌شده</option>
                <option value="ARCHIVED">آرشیوشده</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">توضیحات</Label>
              <textarea className="min-h-20 w-full rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm outline-none focus:border-primary" id="description" name="description" />
            </div>
            <Field label="تلفن" name="phone" />
            <Field label="آدرس" name="address" />
            <details className="rounded-xl border border-border bg-muted/40 p-4">
              <summary className="cursor-pointer text-sm font-medium">تصاویر اختیاری</summary>
              <div className="mt-4 grid gap-4">
                <ImageUploadField label="لوگو" name="logoUrl" />
                <ImageUploadField label="کاور" name="coverUrl" />
              </div>
            </details>
            <Button className="h-11 w-full rounded-xl bg-primary text-primary-foreground hover:opacity-90" type="submit">
              <Plus className="size-4" />
              ایجاد رستوران
            </Button>
          </ActionForm>
        </aside>
      </div>
    </div>
  );
}

function Field({
  label,
  name,
  defaultValue,
  type = "text",
}: {
  label: string;
  name: string;
  defaultValue?: string;
  type?: string;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input className="h-10 rounded-xl border-border bg-muted/40 shadow-none focus-visible:ring-primary/20" defaultValue={defaultValue} id={name} name={name} type={type} />
    </div>
  );
}

function SelectField({
  label,
  name,
  value,
  options,
  labels,
}: {
  label: string;
  name: string;
  value: string;
  options: string[];
  labels?: string[];
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <select className="h-10 w-full rounded-xl border border-border bg-muted/40 px-3 text-sm" defaultValue={value} id={name} name={name}>
        {options.map((option, index) => (
          <option key={option} value={option}>
            {labels?.[index] ?? option}
          </option>
        ))}
      </select>
    </div>
  );
}

function PaginationLink({
  currentPage,
  disabled,
  direction,
  searchParams,
}: {
  currentPage: number;
  disabled: boolean;
  direction: "prev" | "next";
  searchParams: Record<string, string | undefined>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (value) params.set(key, value);
  }
  params.set("page", String(direction === "prev" ? currentPage - 1 : currentPage + 1));
  return (
    <Button asChild disabled={disabled} variant="outline">
      <Link href={`/admin/restaurants?${params.toString()}`}>{direction === "prev" ? "قبلی" : "بعدی"}</Link>
    </Button>
  );
}

function sortRestaurants(restaurants: RestaurantDirectoryItem[], sort: string) {
  return [...restaurants].sort((left, right) => {
    switch (sort) {
      case "oldest":
        return new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
      case "name_asc":
        return left.name.localeCompare(right.name);
      case "most_orders":
        return right.ordersCount - left.ordersCount;
      case "most_revenue":
        return right.revenueInCents - left.revenueInCents;
      case "newest":
      default:
        return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
    }
  });
}

function getPlanWarnings(
  restaurant: {
    categories: { id: string }[];
    menuItems: { id: string }[];
    tables: { id: string }[];
    users: { id: string }[];
  },
  plan?: {
    maxCategories: number | null;
    maxMenuItems: number | null;
    maxTables: number | null;
    maxStaffUsers: number | null;
  } | null,
) {
  if (!plan) return [];
  const warnings: string[] = [];
  if (plan.maxCategories !== null && restaurant.categories.length > plan.maxCategories) warnings.push(`Categories exceed ${plan.maxCategories}`);
  if (plan.maxMenuItems !== null && restaurant.menuItems.length > plan.maxMenuItems) warnings.push(`آیتم‌ها از سقف ${plan.maxMenuItems} بیشتر شده‌اند`);
  if (plan.maxTables !== null && restaurant.tables.length > plan.maxTables) warnings.push(`میزها از سقف ${plan.maxTables} بیشتر شده‌اند`);
  if (plan.maxStaffUsers !== null && restaurant.users.length > plan.maxStaffUsers) warnings.push(`Staff exceed ${plan.maxStaffUsers}`);
  return warnings;
}
