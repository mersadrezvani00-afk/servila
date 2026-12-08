import Link from "next/link";
import { notFound } from "next/navigation";

import { FeatureGate } from "@/components/dashboard/feature-gate";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { ImageUploadField } from "@/components/ui/image-upload-field";
import { Label } from "@/components/ui/label";
import { itemGallerySlots, menuMediaFormats, type MenuMediaKind } from "@/lib/menu-media";
import { prisma } from "@/lib/prisma";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { requireRestaurantOwner } from "@/lib/tenant";
import { SectionHeading } from "../../_components/restaurant-ui";
import { saveItemGallery } from "./actions";
import { MediaFileField } from "./media-file-field";

export default async function MenuMediaPage({ params, searchParams }: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams: Promise<{ item?: string | string[] }>;
}) {
  const [{ restaurantSlug }, { item }] = await Promise.all([params, searchParams]);
  const itemId = typeof item === "string" && item ? item : null;
  const { restaurant } = itemId ? await requireStaffFeatureAccess(restaurantSlug, "menu") : await requireRestaurantOwner(restaurantSlug);
  return <FeatureGate feature="menuSettings" restaurantId={restaurant.id} restaurantSlug={restaurant.slug}>
    <MediaSettings restaurantId={restaurant.id} slug={restaurant.slug} itemId={itemId} />
  </FeatureGate>;
}

async function MediaSettings({ restaurantId, slug, itemId }: { restaurantId: string; slug: string; itemId: string | null }) {
  const [item, assets] = await Promise.all([
    itemId ? prisma.menuItem.findFirst({ where: { id: itemId, restaurantId }, select: { id: true, name: true, imageUrl: true, galleryImageUrls: true } }) : null,
    prisma.menuMediaAsset.findMany({ where: { restaurantId, itemId }, select: { id: true, kind: true, sizeBytes: true } }),
  ]);
  if (itemId && !item) notFound();
  const kinds: MenuMediaKind[] = item ? Object.keys(menuMediaFormats) as MenuMediaKind[] : ["VIDEO"];

  return (
    <div className="space-y-6">
      <SectionHeading title={item ? `رسانهٔ ${item.name}` : "ویدیوی صفحهٔ ورود"} description={item ? "عکس‌ها با ذخیرهٔ گالری و فایل‌های ویدیو و مدل با بارگذاری منتشر می‌شوند." : "ویدیو با انتخاب مهمان پخش می‌شود. کاور از تنظیمات پروفایل خوانده می‌شود."} action={
        <Button asChild variant="outline"><Link href={`/dashboard/${slug}/${item ? "menu" : "settings"}`}>بازگشت</Link></Button>
      } />
      {item ? (
        <ActionForm key={JSON.stringify([item.imageUrl, item.galleryImageUrls])} action={saveItemGallery.bind(null, slug, item.id, item.galleryImageUrls, item.imageUrl)} className="space-y-4">
          <h2 className="font-semibold">گالری عکس</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {Array.from({ length: itemGallerySlots }, (_, index) => (
              <div className="space-y-2 rounded-xl border p-4" key={index}>
                <ImageUploadField name={`gallery-${index}`} label={`عکس ${index + 1}`} restaurantSlug={slug} defaultValue={item.galleryImageUrls[index]} />
                <Label htmlFor={`gallery-order-${index}`}>ترتیب نمایش عکس {index + 1}</Label>
                <select id={`gallery-order-${index}`} name={`position-${index}`} className="min-h-11 w-full rounded-md border bg-background px-3" defaultValue={index + 1}>
                  {Array.from({ length: itemGallerySlots }, (_, position) => <option key={position} value={position + 1}>{position + 1}</option>)}
                </select>
              </div>
            ))}
          </div>
          <div className="max-w-sm space-y-2"><Label htmlFor="primary-menu-photo">تصویر اصلی کارت</Label>
            <select id="primary-menu-photo" name="primaryPhoto" defaultValue="keep" className="min-h-11 w-full rounded-md border bg-background px-3">
              <option value="keep">تصویر فعلی یا اولین عکس گالری</option>
              {Array.from({ length: itemGallerySlots }, (_, index) => <option key={index} value={index}>عکس {index + 1}</option>)}
            </select>
          </div>
          <Button type="submit">ذخیرهٔ گالری</Button>
        </ActionForm>
      ) : null}
      <section className="grid gap-4 lg:grid-cols-2" aria-label="فایل‌های رسانه">
        {kinds.map(kind => <MediaFileField key={kind} slug={slug} itemId={item?.id} kind={kind} existing={assets.find(asset => asset.kind === kind)} />)}
      </section>
    </div>
  );
}
