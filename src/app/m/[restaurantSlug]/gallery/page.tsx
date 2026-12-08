import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { galleryReasons, publicGalleryRestaurant } from "@/lib/customer-gallery";
import { prisma } from "@/lib/prisma";
import { buildPublicOrderPath } from "@/lib/public-order";
import { GalleryReactions } from "./gallery-reactions";

export const dynamic = "force-dynamic";
export const metadata = { title: "گالری مشتریان" };

export default async function PublicGalleryPage({ params, searchParams }: { params: Promise<{ restaurantSlug: string }>; searchParams: Promise<{ page?: string }> }) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const restaurant = await publicGalleryRestaurant(restaurantSlug);
  if (!restaurant) notFound();
  const route = `/m/${restaurant.slug}/gallery`;
  if (restaurant.slug !== restaurantSlug) redirect(route);
  const requested = Number(query.page);
  const page = Number.isInteger(requested) ? Math.max(1, Math.min(requested, 500)) : 1;
  const photos = await prisma.customerGalleryPhoto.findMany({
    where: { restaurantId: restaurant.id, status: "PUBLISHED" },
    orderBy: [{ moderatedAt: "desc" }, { id: "desc" }], take: 13, skip: (page - 1) * 12,
    select: { id: true, caption: true, _count: { select: { responses: { where: { liked: true } } } },
      responses: { where: { commentPublishedAt: { not: null } }, select: { comment: true }, orderBy: { commentPublishedAt: "desc" }, take: 5 },
    },
  });
  return <main dir="rtl" className="mx-auto max-w-5xl space-y-6 p-5 sm:py-10">
    <Link className="inline-flex min-h-11 items-center text-primary underline" href={buildPublicOrderPath(restaurant.slug)}>بازگشت به منو</Link>
    <h1 className="text-3xl font-bold">گالری مشتریان {restaurant.name}</h1>
    {photos.length ? <ul className="grid items-start gap-5 sm:grid-cols-2">
      {photos.slice(0, 12).map(photo => <li key={photo.id} className="overflow-hidden rounded-xl border bg-card">
        <div className="relative aspect-[4/3] bg-muted">
          <Image alt={photo.caption || "عکس ارسالی مشتری"} fill className="object-contain" sizes="(max-width: 640px) 100vw, 50vw" src={`/api/public/${restaurant.slug}/gallery/${photo.id}`} unoptimized />
        </div>
        <div className="space-y-3 p-4">
          {photo.caption ? <p className="whitespace-pre-wrap wrap-anywhere" dir="auto">{photo.caption}</p> : null}
          {photo.responses.length ? <ul className="space-y-2 text-sm">
            {photo.responses.map(({ comment }, index) => <li className="border-s ps-2 wrap-anywhere" dir="auto" key={index}>{comment}</li>)}
          </ul> : null}
          <GalleryReactions slug={restaurant.slug} photoId={photo.id} likes={photo._count.responses} reasons={galleryReasons} />
        </div>
      </li>)}
    </ul> : <p className="text-sm text-muted-foreground">هنوز عکسی در این صفحه منتشر نشده است.</p>}
    <nav aria-label="صفحه‌های گالری" className="flex gap-3 text-sm">
      {page > 1 ? <Link className="text-primary underline" href={`${route}?page=${page - 1}`}>صفحهٔ قبل</Link> : null}
      {page < 500 && photos.length > 12 ? <Link className="text-primary underline" href={`${route}?page=${page + 1}`}>صفحهٔ بعد</Link> : null}
    </nav>
  </main>;
}
