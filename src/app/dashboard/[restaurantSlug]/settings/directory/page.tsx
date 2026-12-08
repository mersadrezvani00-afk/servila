import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { ImageUploadField } from "@/components/ui/image-upload-field";
import { Input } from "@/components/ui/input";
import { prisma } from "@/lib/prisma";
import { directoryVenueTypes } from "@/lib/restaurant-directory";
import { requireRestaurantOwner } from "@/lib/tenant";
import { saveRestaurantDirectory } from "./actions";

export default async function DirectorySettingsPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurant } = await requireRestaurantOwner((await params).restaurantSlug);
  const listing = await prisma.restaurantDirectoryListing.findUnique({ where: { restaurantId: restaurant.id } });
  const save = saveRestaurantDirectory.bind(null, restaurant.slug);
  return (
    <div className="max-w-2xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">فهرست عمومی مجموعه‌ها</h1>
        <Link className="text-sm text-primary underline" href="/restaurants">مشاهدهٔ فهرست</Link>
      </div>
      <ActionForm action={save} className="space-y-4 rounded-xl border bg-card p-5">
        <p className="font-semibold">{restaurant.name}</p>
        <label className="grid gap-1 text-sm">شهر<Input name="city" required minLength={2} maxLength={80} defaultValue={listing?.city} /></label>
        <label className="grid gap-1 text-sm">نوع مجموعه
          <select name="venueType" className="min-h-11 rounded-lg border bg-background px-3" defaultValue={listing?.venueType ?? "restaurant"}>
            {Object.entries(directoryVenueTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <ImageUploadField label="تصویر شاخص کارت" name="imageUrl" defaultValue={listing?.imageUrl} restaurantSlug={restaurant.slug} />
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="isPublished" defaultChecked={listing?.isPublished} />
          نام، شهر، نوع مجموعه، تصویر و پیوند منو در فهرست عمومی نمایش داده شوند.
        </label>
        <Button type="submit">ذخیرهٔ تنظیمات فهرست</Button>
      </ActionForm>
      {listing?.isPublished ? <ActionForm action={save}>
        <input type="hidden" name="operation" value="unpublish" />
        <Button type="submit" variant="outline">لغو انتشار</Button>
      </ActionForm> : null}
    </div>
  );
}
