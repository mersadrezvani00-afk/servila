import { planEntitlementWhere } from "@/lib/subscriptions";
import { headers } from "next/headers";
import { Plus } from "lucide-react";
import Link from "next/link";

import { ActionModal } from "@/components/ui/action-modal";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState as SharedEmptyState } from "@/components/ui/empty-state";
import { ExportCsvButton } from "@/components/dashboard/export-csv-button";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { MainMenuQrStudio } from "@/components/qr-print/main-menu-qr-studio";
import { prisma } from "@/lib/prisma";
import { buildPublicOrderPath, buildPublicOrderUrl } from "@/lib/public-order";
import { qrCodeDataUrl } from "@/lib/qr-code-image";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { saveCategory, saveMenuItem } from "../actions";
import { EmptyState, MenuItemForm, MenuItemRow, SectionHeading } from "../_components/restaurant-ui";

export default async function RestaurantMenuPage({
  params,
  searchParams,
}: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams: Promise<{ search?: string | string[] }>;
}) {
  const [{ restaurantSlug }, { search }] = await Promise.all([params, searchParams]);
  const query = typeof search === "string" ? search.trim().slice(0, 160) : "";
  const access = await requireStaffFeatureAccess(restaurantSlug, "menu");

  return (
    <FeatureGate
      feature="menuSettings"
      restaurantId={access.restaurant.id}
      restaurantSlug={restaurantSlug}
    >
      <RestaurantMenuContent restaurantId={access.restaurant.id} query={query} canTranslate={access.role === "RESTAURANT_OWNER" || access.isSuperAdmin} />
    </FeatureGate>
  );
}

async function RestaurantMenuContent({
  restaurantId,
  query,
  canTranslate,
}: {
  restaurantId: string;
  query: string;
  canTranslate: boolean;
}) {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "127.0.0.1:3101";
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
  const baseUrl = `${protocol}://${host}`;

  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: restaurantId },
    select: {
      name: true,
      logoUrl: true,
      slug: true,
      currency: true,
      locale: true,
      subscriptions: {
        where: {
          ...planEntitlementWhere(),
        },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          plan: {
            select: { allowQRCode: true },
          },
        },
      },
      categories: {
        omit: { menuTranslations: true },
        include: {
          _count: { select: { menuItems: true } },
          menuItems: {
            omit: { menuTranslations: true },
            orderBy: { sortOrder: "asc" },
            ...(query ? { where: { name: { contains: query, mode: "insensitive" as const } } } : {}),
          },
        },
        orderBy: { sortOrder: "asc" },
      },
    },
  });

  const categoryOptions = restaurant.categories;
  const visibleCategories = query ? categoryOptions.filter((category) => category.menuItems.length > 0) : categoryOptions;
  const uncategorized = categoryOptions.find(
    (category) => category.slug === "uncategorized",
  );
  const canUseQr = restaurant.subscriptions[0]?.plan.allowQRCode === true;
  const mainMenuUrl = buildPublicOrderUrl(baseUrl, restaurant.slug);
  const mainMenuQrCodeUrl = canUseQr ? await qrCodeDataUrl(`${mainMenuUrl}?src=qr`) : "";

  return (
    <div className="space-y-8">
      <SectionHeading
        title="مدیریت منو"
        description="آیتم‌های منو را بر اساس دسته مدیریت کنید."
        action={
          <div className="flex flex-wrap gap-2">
            <ExportCsvButton href={`/api/dashboard/${restaurant.slug}/exports/menu`} />
            <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/menu/import`}>ورود گروهی منو</Link></Button>
            <Button asChild variant="outline"><Link href={`/menu-print/${restaurant.slug}`}>نسخهٔ چاپی منو</Link></Button>
            <Button asChild variant="outline"><a href={`${buildPublicOrderPath(restaurant.slug)}?display=tv`} target="_blank" rel="noopener noreferrer">نمایش تلویزیونی</a></Button>
            <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/menu/banners`}>بنرهای منو</Link></Button>
            <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/menu/catalogs`}>منوهای مجموعه</Link></Button>
            <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/menu/price-command`}>فرمان تغییر قیمت</Link></Button>
            {canTranslate&&<Button asChild variant="outline"><Link href={"/dashboard/"+restaurant.slug+"/menu/branches"}>منوی شعب</Link></Button>}
            {canTranslate ? <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/menu/reviews`}>نظرهای مشتریان</Link></Button> : null}
            {canTranslate ? <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/menu/gallery`}>گالری مشتریان</Link></Button> : null}
            {canTranslate ? <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/menu/translations`}>ترجمهٔ منو</Link></Button> : null}
            {categoryOptions.length > 0 ? (
              <ActionModal
                title={"\u0627\u06cc\u062c\u0627\u062f \u0622\u06cc\u062a\u0645 \u0645\u0646\u0648"}
                description={"\u0627\u0637\u0644\u0627\u0639\u0627\u062a \u0622\u06cc\u062a\u0645 \u062f\u0631 \u0686\u0646\u062f \u0628\u062e\u0634 \u06a9\u0648\u062a\u0627\u0647 \u06af\u0631\u0648\u0647\u200c\u0628\u0646\u062f\u06cc \u0634\u062f\u0647 \u0627\u0633\u062a."}
                size="xl"
                trigger={
                  <>
                    <Plus className="size-4" /> {"\u0627\u06cc\u062c\u0627\u062f \u0622\u06cc\u062a\u0645"}
                  </>
                }
                triggerVariant="default"
              >
                <MenuItemForm categories={categoryOptions} restaurantSlug={restaurant.slug} onSubmitAction={saveMenuItem} />
              </ActionModal>
            ) : null}
          </div>
        }
      />


      <div className="scroll-mt-20" id="main-menu-qr"><MainMenuQrStudio
        canUseQr={canUseQr}
        menuUrl={mainMenuUrl}
        qrCodeUrl={mainMenuQrCodeUrl}
        restaurant={{
          logoUrl: restaurant.logoUrl,
          name: restaurant.name,
          slug: restaurant.slug,
        }}
      /></div>
      {categoryOptions.length === 0 ? (
        <SharedEmptyState
          action={
            <ActionForm action={saveCategory}>
              <input
                name="restaurantSlug"
                type="hidden"
                value={restaurant.slug}
              />
              <input name="name" type="hidden" value="بدون دسته‌بندی" />
              <input name="slug" type="hidden" value="uncategorized" />
              <input name="sortOrder" type="hidden" value="0" />
              <input name="isActive" type="hidden" value="on" />
              <Button type="submit">
                ایجاد دسته پیش‌فرض
              </Button>
            </ActionForm>
          }
          title="برای شروع یک دسته بسازید"
          description="برای آیتم‌های بدون دسته، دسته پیش‌فرض «بدون دسته‌بندی» ایجاد می‌شود."
        />
      ) : (
        <div className="space-y-4">
          {!uncategorized ? (
            <ActionForm
              action={saveCategory}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed bg-muted/20 p-4"
            >
              <input
                name="restaurantSlug"
                type="hidden"
                value={restaurant.slug}
              />
              <input name="name" type="hidden" value="بدون دسته‌بندی" />
              <input name="slug" type="hidden" value="uncategorized" />
              <input
                name="sortOrder"
                type="hidden"
                value={categoryOptions.length}
              />
              <input name="isActive" type="hidden" value="on" />
              <p className="text-sm text-muted-foreground">
                برای آیتم‌هایی که دسته مشخصی ندارند، دسته پیش‌فرض بسازید.
              </p>
              <Button size="sm" type="submit" variant="outline">
                افزودن «بدون دسته‌بندی»
              </Button>
            </ActionForm>
          ) : null}
          {query ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p className="break-all text-muted-foreground">نتیجهٔ جست‌وجو برای «{query}»</p>
              <Button asChild size="sm" variant="outline"><Link href={"/dashboard/" + restaurant.slug + "/menu"}>نمایش همهٔ آیتم‌ها</Link></Button>
            </div>
          ) : null}
          {query && visibleCategories.length === 0 ? <EmptyState title="آیتمی پیدا نشد" description="نام دیگری را جست‌وجو کنید یا همهٔ آیتم‌ها را ببینید." /> : null}
          {visibleCategories.map((category) => (
            <Card key={category.id}>
              <CardHeader className="border-b">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <CardTitle>{category.name}</CardTitle>
                    <CardDescription>{query ? category.menuItems.length : category._count.menuItems} آیتم</CardDescription>
                  </div>
                  <Badge variant={category.isActive ? "default" : "outline"}>{category.isActive ? "فعال" : "مخفی"}</Badge>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {category.menuItems.length > 0 ? (
                  <div className="divide-y">
                    {category.menuItems.map((item) => (
                      <MenuItemRow
                        categories={categoryOptions}
                        currency={restaurant.currency}
                        item={item}
                        key={item.id}
                        locale={restaurant.locale}
                        restaurantSlug={restaurant.slug}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="p-5">
                    <EmptyState title="آیتمی در این دسته نیست" description="از دکمه ایجاد آیتم برای اضافه کردن اولین آیتم استفاده کنید." />
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
