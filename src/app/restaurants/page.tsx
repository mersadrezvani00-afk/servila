import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { directoryVenueTypes, publicRestaurantDirectory, type VenueType } from "@/lib/restaurant-directory";
import { buildPublicOrderPath } from "@/lib/public-order";
import { publicRestaurantPagePath } from "@/lib/restaurant-public-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "فهرست رستوران‌ها و کافه‌ها" };

export default async function RestaurantsDirectoryPage({ searchParams }: {
  searchParams: Promise<{ q?: string; type?: string; page?: string }>;
}) {
  const query = await searchParams;
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 100) : "";
  const type = (Object.keys(directoryVenueTypes) as VenueType[]).find(key => key === query.type) ?? "";
  const requested = Number(query.page);
  const page = Number.isInteger(requested) ? Math.min(500, Math.max(1, requested)) : 1;
  const listings = await publicRestaurantDirectory(q, type, page);
  function pageLink(next: number) {
    const params = new URLSearchParams({ page: String(next) });
    if (q) params.set("q", q);
    if (type) params.set("type", type);
    return `/restaurants?${params}`;
  }
  return (
    <main dir="rtl" className="mx-auto max-w-6xl space-y-6 p-5 sm:py-10">
      <Link className="inline-flex min-h-11 items-center text-sm text-primary underline" href="/">صفحهٔ اصلی سرویلا</Link>
      <h1 className="text-3xl font-bold">رستوران‌ها و کافه‌ها</h1>
      <form className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-48 flex-1 gap-1 text-sm">نام مجموعه یا شهر
          <Input name="q" type="search" maxLength={100} defaultValue={q} className="min-h-11" />
        </label>
        <label className="grid gap-1 text-sm">نوع مجموعه
          <select name="type" defaultValue={type} className="min-h-11 rounded-lg border bg-background px-3">
            <option value="">همهٔ مجموعه‌ها</option>
            {Object.entries(directoryVenueTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <Button type="submit" className="min-h-11">جست‌وجو</Button>
      </form>
      {listings.length ? <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {listings.slice(0, 24).map(entry => <li className="overflow-hidden rounded-xl border bg-card" key={entry.slug}>
          <div className="relative aspect-video bg-muted">
            <Image src={entry.imageUrl} alt="" fill sizes="(max-width:640px) 100vw, (max-width:1024px) 50vw, 33vw" className="object-cover" unoptimized />
          </div>
          <div className="space-y-3 p-4">
            <h2 className="text-lg font-bold" dir="auto">{entry.name}</h2>
            <p className="text-sm text-muted-foreground">{entry.city} · {directoryVenueTypes[entry.venueType]}</p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm"><Link href={buildPublicOrderPath(entry.slug)}>مشاهدهٔ منو</Link></Button>
              {entry.hasAbout ? <Button asChild size="sm" variant="outline"><Link href={publicRestaurantPagePath(entry.slug)}>معرفی مجموعه</Link></Button> : null}
            </div>
          </div>
        </li>)}
      </ul> : <div className="rounded-xl border p-5 text-sm text-muted-foreground">مجموعه‌ای برای این جست‌وجو پیدا نشد. {q || type ? <Link href="/restaurants" className="text-primary underline">نمایش همهٔ مجموعه‌ها</Link> : <Link href="/?demo=menu" className="text-primary underline">دیدن منوی نمونه و ثبت سفارش نمایشی</Link>}</div>}
      <nav className="flex gap-4" aria-label="صفحه‌های فهرست">
        {page > 1 ? <Link href={pageLink(page - 1)} className="inline-flex min-h-11 items-center text-primary underline">صفحهٔ قبل</Link> : null}
        {listings.length > 24 && page < 500 ? <Link href={pageLink(page + 1)} className="inline-flex min-h-11 items-center text-primary underline">صفحهٔ بعد</Link> : null}
      </nav>
    </main>
  );
}
