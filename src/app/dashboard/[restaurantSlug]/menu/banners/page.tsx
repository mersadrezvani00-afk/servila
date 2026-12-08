import type { MenuBanner } from "@prisma/client";

import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { ImageUploadField } from "@/components/ui/image-upload-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PersianDatePicker } from "@/components/ui/persian-date-picker";
import { maxMenuBanners } from "@/lib/menu-banners";
import { prisma } from "@/lib/prisma";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { SectionHeading } from "../../_components/restaurant-ui";
import { removeMenuBanner, saveMenuBanner } from "./actions";

export default async function MenuBannersPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const { restaurant } = await requireStaffFeatureAccess(restaurantSlug, "menu");
  return (
    <FeatureGate feature="menuSettings" restaurantId={restaurant.id} restaurantSlug={restaurant.slug}>
      <MenuBannersSettings restaurantId={restaurant.id} slug={restaurant.slug} />
    </FeatureGate>
  );
}

async function MenuBannersSettings({ restaurantId, slug }: { restaurantId: string; slug: string }) {
  const [banners, categories] = await Promise.all([
    prisma.menuBanner.findMany({ where: { restaurantId }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    prisma.category.findMany({ where: { restaurantId }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, isActive: true } }),
  ]);
  return (
    <div className="space-y-5">
      <SectionHeading title="بنرهای منو" description="برای نمایش در منوی مشتری، بنر را فعال کنید. تاریخ شروع و پایان بر اساس ساعت محلی رستوران حساب می‌شوند." />
      {banners.map(banner => (
        <details key={`${banner.id}-${banner.updatedAt.toISOString()}`} className="rounded-xl border bg-card p-5">
          <summary className="cursor-pointer font-medium">{banner.title} · {banner.isActive ? "فعال" : "خاموش"}</summary>
          <div className="space-y-4 pt-5">
            <BannerForm slug={slug} categories={categories} banner={banner} />
            <ActionForm action={removeMenuBanner.bind(null, slug, banner.id, banner.updatedAt.toISOString())}>
              <Button type="submit" variant="outline">حذف بنر</Button>
            </ActionForm>
          </div>
        </details>
      ))}
      {banners.length < maxMenuBanners ? <Card key={`new-${banners.length}`}>
        <CardHeader><CardTitle>بنر جدید</CardTitle></CardHeader>
        <CardContent><BannerForm slug={slug} categories={categories} /></CardContent>
      </Card> : <p className="text-sm text-muted-foreground">سقف شش بنر تکمیل شده است.</p>}
    </div>
  );
}

function BannerForm({ slug, categories, banner }: {
  slug: string;
  categories: { id: string; name: string; isActive: boolean }[];
  banner?: MenuBanner;
}) {
  const prefix = `banner-${banner?.id ?? "new"}`;
  return (
    <ActionForm action={saveMenuBanner.bind(null, slug, banner?.id ?? null, banner?.updatedAt.toISOString() ?? null)} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2"><Label htmlFor={`${prefix}-title`}>عنوان بنر</Label><Input id={`${prefix}-title`} name="title" required maxLength={80} defaultValue={banner?.title} /></div>
        <div className="space-y-2"><Label htmlFor={`${prefix}-rank`}>ترتیب نمایش</Label><Input id={`${prefix}-rank`} name="sortOrder" type="number" min={0} max={999} defaultValue={banner?.sortOrder ?? 0} /></div>
        <div className="space-y-2"><Label htmlFor={`${prefix}-start`}>تاریخ شروع (اختیاری)</Label><PersianDatePicker id={`${prefix}-start`} name="startDate" defaultValue={banner?.startDate ?? ""} /></div>
        <div className="space-y-2"><Label htmlFor={`${prefix}-end`}>تاریخ پایان (اختیاری)</Label><PersianDatePicker id={`${prefix}-end`} name="endDate" defaultValue={banner?.endDate ?? ""} /></div>
        <div className="space-y-2"><Label htmlFor={`${prefix}-category`}>دستهٔ مقصد</Label><select id={`${prefix}-category`} name="categoryId" defaultValue={banner?.categoryId ?? ""} className="min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="">انتخاب نشده</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}{category.isActive ? "" : " (غیرفعال)"}</option>)}</select></div>
        <div className="space-y-2"><Label htmlFor={`${prefix}-url`}>پیوند بیرونی (از جمله رزرو)</Label><Input id={`${prefix}-url`} name="destinationUrl" type="url" dir="ltr" maxLength={500} defaultValue={banner?.destinationUrl ?? ""} /></div>
      </div>
      <p className="text-sm text-muted-foreground">یک دسته یا یک پیوند بیرونی انتخاب کنید. بنر بدون مقصد فقط نمایش داده می‌شود.</p>
      <ImageUploadField name="imageUrl" label="تصویر بنر (اختیاری)" restaurantSlug={slug} defaultValue={banner?.imageUrl} />
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="isActive" defaultChecked={banner?.isActive} />فعال در منوی مشتری</label>
      <Button type="submit">ذخیرهٔ بنر</Button>
    </ActionForm>
  );
}
