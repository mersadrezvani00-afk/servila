import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getPublicOrderReviews } from "@/lib/order-reviews";
import { buildPublicOrderPath } from "@/lib/public-order";

export const dynamic = "force-dynamic";
export const metadata = { title: "نظر مشتریان" };

export default async function PublicOrderReviewsPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const restaurant = await getPublicOrderReviews(restaurantSlug);
  if (!restaurant) notFound();
  if (restaurant.slug !== restaurantSlug) redirect(`/m/${restaurant.slug}/reviews`);
  return (
    <main dir="rtl" className="mx-auto max-w-2xl space-y-5 p-5 sm:py-10">
      <Link className="inline-flex min-h-11 items-center text-sm text-primary underline" href={buildPublicOrderPath(restaurant.slug)}>بازگشت به منو</Link>
      <h1 className="text-3xl font-bold">نظر مشتریان {restaurant.name}</h1>
      <Link className="inline-flex min-h-11 items-center text-sm text-primary underline" href={`/m/${restaurant.slug}/gallery`}>گالری مشتریان</Link>
      {restaurant.reviews.length ? <ul className="space-y-3">
        {restaurant.reviews.map(({ comment, serviceRating }, index) => <li key={index} className="space-y-2 rounded-xl border bg-card p-4">
          <p className="leading-7 whitespace-pre-wrap wrap-anywhere" dir="auto">{comment}</p>
          {serviceRating ? <p className="text-sm text-muted-foreground">زمان سرو یا تحویل · {serviceRating.toLocaleString("fa-IR")} از ۵</p> : null}
        </li>)}
      </ul> : <p className="rounded-xl border p-4 text-muted-foreground">هنوز نظری منتشر نشده است.</p>}
    </main>
  );
}
