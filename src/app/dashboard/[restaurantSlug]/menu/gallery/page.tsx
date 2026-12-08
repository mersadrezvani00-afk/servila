import Image from "next/image";
import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { galleryReasons } from "@/lib/customer-gallery";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner } from "@/lib/tenant";
import { moderateGallery } from "./actions";

const views = { pending: "صف بررسی", published: "منتشرشده", reports: "گزارش‌های باز", closed: "ردشده و حذف‌شده" };

export default async function GalleryModerationPage({ params, searchParams }: { params: Promise<{ restaurantSlug: string }>; searchParams: Promise<{ view?: string; page?: string }> }) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const { restaurant } = await requireRestaurantOwner(restaurantSlug);
  const base = `/dashboard/${restaurant.slug}/menu/gallery`;
  const view = (Object.keys(views) as (keyof typeof views)[]).find(key => key === query.view) ?? "pending";
  const requested = Number(query.page);
  const page = Number.isInteger(requested) ? Math.min(500, Math.max(1, requested)) : 1;
  const photos = await prisma.customerGalleryPhoto.findMany({
    where: { restaurantId: restaurant.id,
      status: view === "pending" ? "PENDING" : view === "closed" ? { in: ["REMOVED", "REJECTED"] } : "PUBLISHED",
      ...(view === "reports" ? { responses: { some: { reportAt: { not: null }, reportResolvedAt: null } } } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 13, skip: (page - 1) * 12,
    select: {
      id: true, caption: true, status: true, createdAt: true, moderatedAt: true,
      responses: { where: { OR: [{ reportAt: { not: null }, reportResolvedAt: null }, { comment: { not: null } }] }, orderBy: { updatedAt: "desc" }, take: 100,
        select: { browserKey: true, comment: true, commentPublishedAt: true, reportReason: true, reportAt: true, reportResolvedAt: true },
      },
    },
  });
  const date = (value: Date) => new Intl.DateTimeFormat("fa-IR", { dateStyle: "short", timeStyle: "short" }).format(value);
  return <div className="max-w-4xl space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">گالری مشتریان</h1>
      <Link className="text-primary underline" href={`/m/${restaurant.slug}/gallery`}>گالری عمومی</Link>
    </div>
    <nav className="flex flex-wrap gap-2" aria-label="وضعیت بررسی گالری">
      {Object.entries(views).map(([key, label]) => <Button key={key} size="sm" variant={key === view ? "default" : "outline"} asChild>
        <Link aria-current={key === view ? "page" : undefined} href={`${base}?view=${key}`}>{label}</Link>
      </Button>)}
    </nav>
    {photos.length ? photos.slice(0, 12).map(photo => <section key={photo.id} className="space-y-3 rounded-xl border bg-card p-4">
      {photo.status === "PENDING" || photo.status === "PUBLISHED" ? <div className="relative aspect-video max-w-sm rounded-lg bg-muted">
        <Image src={`/api/dashboard/${restaurant.slug}/gallery/${photo.id}`} alt={photo.caption || "عکس ارسالی"} fill sizes="384px" className="object-contain" unoptimized />
      </div> : null}
      <p className="whitespace-pre-wrap wrap-anywhere" dir="auto">{photo.caption}</p>
      <p className="text-sm text-muted-foreground">ثبت {date(photo.createdAt)}{photo.moderatedAt ? ` · بررسی ${date(photo.moderatedAt)}` : ""}</p>
      {photo.status === "PENDING" ? <div className="flex flex-wrap gap-2">
        <ModerationButton slug={restaurant.slug} id={photo.id} op="publish" label="انتشار عکس" />
        <ModerationButton slug={restaurant.slug} id={photo.id} op="reject" label="رد و حذف فایل" destructive />
      </div> : null}
      {photo.status === "PUBLISHED" ? <>
        <ModerationButton slug={restaurant.slug} id={photo.id} op="remove" label="حذف عکس از گالری" destructive />
        {photo.responses.map(response => <div key={response.browserKey} className="space-y-2 rounded-lg border p-3 text-sm">
          {response.reportAt && !response.reportResolvedAt ? <>
            <p>گزارش {galleryReasons[response.reportReason as keyof typeof galleryReasons] ?? "دلیل دیگر"} · {date(response.reportAt)}</p>
            <ModerationButton slug={restaurant.slug} id={photo.id} browserKey={response.browserKey} op="resolve-report" label="بستن گزارش" />
          </> : null}
          {response.comment ? <>
            <p className="whitespace-pre-wrap wrap-anywhere" dir="auto">{response.comment}</p>
            <ModerationButton slug={restaurant.slug} id={photo.id} browserKey={response.browserKey} op={response.commentPublishedAt ? "hide-comment" : "publish-comment"} label={response.commentPublishedAt ? "لغو انتشار نظر" : "انتشار نظر"} />
          </> : null}
        </div>)}
      </> : null}
    </section>) : <p className="text-sm text-muted-foreground">عکسی در این بخش نیست.</p>}
    <nav aria-label="صفحه‌های گالری" className="flex gap-3 text-sm">
      {page > 1 ? <Link className="text-primary underline" href={`${base}?view=${view}&page=${page - 1}`}>صفحهٔ قبل</Link> : null}
      {page < 500 && photos.length > 12 ? <Link className="text-primary underline" href={`${base}?view=${view}&page=${page + 1}`}>صفحهٔ بعد</Link> : null}
    </nav>
  </div>;
}

function ModerationButton({ slug, id, op, label, browserKey, destructive }: { slug: string; id: string; op: string; label: string; browserKey?: string; destructive?: boolean }) {
  return <ActionForm action={moderateGallery.bind(null, slug, id)}>
    <input type="hidden" name="operation" value={op} />
    {browserKey ? <input type="hidden" name="browserKey" value={browserKey} /> : null}
    <Button size="sm" type="submit" variant={destructive ? "destructive" : "outline"}>{label}</Button>
  </ActionForm>;
}
