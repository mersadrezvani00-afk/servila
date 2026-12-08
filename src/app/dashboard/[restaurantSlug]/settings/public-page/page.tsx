import Link from "next/link";

import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ImageUploadField } from "@/components/ui/image-upload-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { prisma } from "@/lib/prisma";
import { publicPageGallerySize, publicPageLinks, publicRestaurantPagePath } from "@/lib/restaurant-public-page";
import { requireRestaurantAccess, RESTAURANT_OWNER_ROLES } from "@/lib/tenant";
import { SectionHeading } from "../../_components/restaurant-ui";
import { savePublicRestaurantPage } from "./actions";

export default async function PublicRestaurantPageSettings({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const { restaurant } = await requireRestaurantAccess(restaurantSlug, RESTAURANT_OWNER_ROLES);
  const page = await prisma.restaurantPublicPage.findUnique({ where: { restaurantId: restaurant.id } });

  return (
    <div className="space-y-6">
      <SectionHeading title="صفحهٔ معرفی مجموعه" description="نام، نشانی، تلفن و ساعت سفارش‌گیری از تنظیمات فعلی رستوران خوانده می‌شوند." action={
        page?.isPublished ? <Button asChild variant="outline"><Link href={publicRestaurantPagePath(restaurant.slug)}>مشاهدهٔ صفحهٔ منتشرشده</Link></Button> : null
      } />
      <Card>
        <CardContent className="pt-6">
          <ActionForm action={savePublicRestaurantPage.bind(null, restaurant.slug)} className="space-y-6">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2"><Label htmlFor="public-page-introduction">معرفی مجموعه</Label><textarea name="introduction" id="public-page-introduction" className="w-full rounded-md border border-input bg-background p-3" rows={5} maxLength={1600} defaultValue={page?.introduction} /></div>
              <div className="space-y-2"><Label htmlFor="public-page-services">خدمات مجموعه، هر خدمت در یک خط</Label><textarea name="services" id="public-page-services" className="w-full rounded-md border border-input bg-background p-3" rows={5} maxLength={650} defaultValue={page?.services.join("\n")} /></div>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {(Object.keys(publicPageLinks) as (keyof typeof publicPageLinks)[]).map(key => (
                <div className="space-y-2" key={key}><Label htmlFor={`public-page-${key}`}>{publicPageLinks[key]}</Label><Input id={`public-page-${key}`} name={key} type="url" dir="ltr" maxLength={500} defaultValue={page?.[key] ?? ""} /></div>
              ))}
            </div>
            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-medium">گالری محیط</legend>
              {Array.from({ length: publicPageGallerySize }, (_, index) => <ImageUploadField key={index} name={`gallery-${index}`} restaurantSlug={restaurant.slug} label={`عکس ${index + 1}`} defaultValue={page?.gallery[index]} />)}
            </fieldset>
            <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="isPublished" defaultChecked={page?.isPublished} />نمایش عمومی صفحه</label>
            <Button type="submit">ذخیرهٔ صفحهٔ معرفی</Button>
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
