import Link from "next/link";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner } from "@/lib/tenant";
import { changeReviewPublication } from "./actions";

export default async function ReviewModerationPage({ params, searchParams }: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams: Promise<{ view?: string; page?: string }>;
}) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const { restaurant } = await requireRestaurantOwner(restaurantSlug);
  const base = `/dashboard/${restaurant.slug}/menu/reviews`;
  const views = [{ id: "pending", label: "در انتظار انتشار" }, { id: "published", label: "منتشرشده" }, { id: "private", label: "خصوصی" }] as const;
  const view = views.find(entry => entry.id === query.view)?.id ?? "pending";
  const requested = Number(query.page);
  const page = Number.isInteger(requested) ? Math.min(1000, Math.max(1, requested)) : 1;
  const [rows, settings] = await Promise.all([prisma.orderFeedback.findMany({
    where: { restaurantId: restaurant.id, comment: { not: null }, allowPublication: view !== "private", publishedAt: view === "published" ? { not: null } : null },
    orderBy: [{ createdAt: "desc" }, { orderId: "desc" }],
    skip: (page - 1) * 25, take: 26,
    select: { orderId: true, comment: true, serviceRating: true, createdAt: true },
  }), prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { timezone: true } })]);
  const date = new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeZone: settings.timezone });
  return (
    <div dir="rtl" className="max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold">نظرهای مشتریان</h1>
        <Link className="text-sm text-primary underline" href={`/m/${restaurant.slug}/reviews`}>صفحهٔ عمومی نظرها</Link>
      </div>
      <nav className="flex flex-wrap gap-2" aria-label="وضعیت نظر">
        {views.map(entry => <Button asChild size="sm" variant={entry.id === view ? "default" : "outline"} key={entry.id}>
          <Link href={`${base}?view=${entry.id}`} aria-current={entry.id === view ? "page" : undefined}>{entry.label}</Link>
        </Button>)}
      </nav>
      {view === "pending" ? <p className="text-sm text-muted-foreground">پیش از انتشار، متن را از نظر اطلاعات شخصی بررسی کنید.</p> : null}
      {rows.length ? <ul className="space-y-3">
        {rows.slice(0, 25).map(row => <li key={row.orderId} className="space-y-3 rounded-xl border bg-card p-4">
          <p className="whitespace-pre-wrap wrap-anywhere" dir="auto">{row.comment}</p>
          <p className="text-sm text-muted-foreground">{date.format(row.createdAt)}{row.serviceRating ? ` · زمان سرو یا تحویل ${row.serviceRating.toLocaleString("fa-IR")} از ۵` : ""}</p>
          {view !== "private" ? <form action={changeReviewPublication.bind(null, restaurant.slug, row.orderId, view === "pending")}>
            <Button type="submit" variant="outline" size="sm">{view === "pending" ? "انتشار نظر" : "لغو انتشار"}</Button>
          </form> : null}
        </li>)}
      </ul> : <p className="text-sm text-muted-foreground">نظری در این بخش وجود ندارد.</p>}
      <nav className="flex gap-4 text-sm" aria-label="صفحه‌های نظر">
        {page > 1 ? <Link className="underline" href={`${base}?view=${view}&page=${page - 1}`}>صفحهٔ قبل</Link> : null}
        {rows.length > 25 && page < 1000 ? <Link className="underline" href={`${base}?view=${view}&page=${page + 1}`}>صفحهٔ بعد</Link> : null}
      </nav>
    </div>
  );
}
