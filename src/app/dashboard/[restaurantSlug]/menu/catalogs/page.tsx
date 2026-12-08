import type { RestaurantMenu } from "@prisma/client";
import Image from "next/image";
import Link from "next/link";
import { headers } from "next/headers";

import { FeatureGate } from "@/components/dashboard/feature-gate";
import { ActionForm } from "@/components/ui/action-form";
import { ActionModal } from "@/components/ui/action-modal";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getRestaurantPlanFeatureState } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { qrCodeDataUrl } from "@/lib/qr-code-image";
import { namedMenuPath, namedMenuWeekdays } from "@/lib/restaurant-menus";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { SectionHeading } from "../../_components/restaurant-ui";
import { removeRestaurantMenu, saveRestaurantMenu } from "./actions";

export default async function NamedMenusPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const { restaurant } = await requireStaffFeatureAccess(restaurantSlug, "menu");
  return <FeatureGate feature="menuSettings" restaurantId={restaurant.id} restaurantSlug={restaurant.slug}>
    <NamedMenusSettings restaurantId={restaurant.id} slug={restaurant.slug} />
  </FeatureGate>;
}

async function NamedMenusSettings({ restaurantId, slug }: { restaurantId: string; slug: string }) {
  const [menus, categories, qrFeature, requestHeaders] = await Promise.all([
    prisma.restaurantMenu.findMany({ where: { restaurantId }, orderBy: { name: "asc" } }),
    prisma.category.findMany({ where: { restaurantId }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, isActive: true } }),
    getRestaurantPlanFeatureState(prisma, restaurantId, "qr"), headers(),
  ]);
  const host = requestHeaders.get("host") ?? "localhost:3101";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
  const configured = process.env.APP_URL || process.env.AUTH_URL;
  const origin = configured && URL.canParse(configured) ? new URL(configured).origin : `${protocol}://${host}`;
  const codes = new Map(await Promise.all(menus.filter(menu => menu.isPublished && qrFeature.enabled).map(async menu => [menu.id, await qrCodeDataUrl(new URL(`${namedMenuPath(slug, menu.slug)}?src=qr`, origin).href)] as const)));

  return (
    <div className="space-y-5">
      <SectionHeading title="منوهای مجموعه" description="دسته‌های منوی فعلی را برای صبحانه، سالن یا رویداد انتخاب کنید. قیمت و موجودی آیتم‌ها مشترک‌اند." action={
        <Button asChild variant="outline"><Link href={`/dashboard/${slug}/menu`}>بازگشت به مدیریت منو</Link></Button>
      } />
      {menus.map(menu => (
        <details className="rounded-xl border bg-card p-5" key={`${menu.id}:${menu.updatedAt.toISOString()}`}>
          <summary className="cursor-pointer font-medium">{menu.name} · {menu.isPublished ? "منتشرشده" : "پیش‌نویس"}</summary>
          <div className="space-y-5 pt-5">
            {menu.isPublished ? <div className="flex flex-wrap items-center gap-4">
              <Button asChild variant="outline"><Link href={namedMenuPath(slug, menu.slug)}>لینک عمومی منو</Link></Button>
              {codes.get(menu.id) ? <a href={codes.get(menu.id)!} download={`menu-${menu.slug}.svg`} className="inline-flex items-center gap-3 underline">
                <Image src={codes.get(menu.id)!} width={96} height={96} unoptimized alt="" />دانلود QR منو
              </a> : null}
            </div> : null}
            <NamedMenuForm slug={slug} categories={categories} menu={menu} />
            <ActionModal size="md" title="حذف منوی مجموعه" description="این لینک و QR از دسترس خارج می‌شوند. منوی اصلی مجموعه در دسترس می‌ماند." trigger="حذف منو" triggerVariant="outline">
              <ActionForm action={removeRestaurantMenu.bind(null, slug, menu.id, menu.updatedAt.toISOString())}><Button type="submit" variant="destructive">حذف این منو</Button></ActionForm>
            </ActionModal>
          </div>
        </details>
      ))}
      {categories.length && menus.length < 20 ? <Card key={`new:${menus.length}`}>
        <CardHeader><CardTitle>منوی تازه</CardTitle></CardHeader>
        <CardContent><NamedMenuForm slug={slug} categories={categories} /></CardContent>
      </Card> : <p className="text-sm text-muted-foreground">{categories.length ? "سقف ۲۰ منوی مجموعه تکمیل شده است." : "برای ساخت منوی تازه، ابتدا یک دسته بسازید."}</p>}
    </div>
  );
}

function NamedMenuForm({ slug, categories, menu }: { slug: string; categories: { id: string; name: string; isActive: boolean }[]; menu?: RestaurantMenu }) {
  const prefix = `named-menu-${menu?.id ?? "new"}`;
  const expected = menu ? { id: menu.id, version: menu.updatedAt.toISOString() } : null;
  return (
    <ActionForm action={saveRestaurantMenu.bind(null, slug, expected)} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2"><Label htmlFor={`${prefix}-name`}>نام منو</Label><Input id={`${prefix}-name`} name="name" maxLength={80} required defaultValue={menu?.name} /></div>
        <div className="space-y-2"><Label htmlFor={`${prefix}-slug`}>شناسهٔ لینک</Label><Input id={`${prefix}-slug`} name="slug" dir="ltr" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={48} placeholder="breakfast" readOnly={Boolean(menu)} required defaultValue={menu?.slug} /></div>
      </div>
      <fieldset className="grid gap-2 sm:grid-cols-3">
        <legend className="mb-2 text-sm font-semibold">دسته‌های این منو</legend>
        {categories.map(category => <label key={category.id} className="flex min-h-11 items-center gap-2"><input type="checkbox" name="category" value={category.id} defaultChecked={menu?.categoryIds.includes(category.id)} />{category.name}{category.isActive ? "" : " (غیرفعال)"}</label>)}
      </fieldset>
      <fieldset>
        <legend className="text-sm font-semibold">زمان نمایش (اختیاری)</legend>
        <div className="flex flex-wrap gap-3">
          {[6, 0, 1, 2, 3, 4, 5].map(day => <label key={day} className="flex min-h-11 items-center gap-2"><input type="checkbox" name="day" value={day} defaultChecked={menu?.days.includes(day)} />{namedMenuWeekdays[day]}</label>)}
        </div>
        <div className="grid max-w-md gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor={`${prefix}-opens`}>ساعت شروع</Label><Input id={`${prefix}-opens`} name="opensAt" type="time" dir="ltr" defaultValue={menu?.opensAt ?? ""} /></div>
          <div className="space-y-2"><Label htmlFor={`${prefix}-closes`}>ساعت پایان</Label><Input id={`${prefix}-closes`} name="closesAt" type="time" dir="ltr" defaultValue={menu?.closesAt ?? ""} /></div>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">بدون انتخاب روز، بازه برای همهٔ روزها اعمال می‌شود. بازه بر اساس ساعت مجموعه است.</p>
      </fieldset>
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="isPublished" defaultChecked={menu?.isPublished} />انتشار منو</label>
      <Button type="submit">ذخیرهٔ منو</Button>
    </ActionForm>
  );
}
