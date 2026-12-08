import { cache } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { publicMenuEnabled, publicMenuGate, publicRestaurantWhere } from "@/lib/public-menu-access";
import { buildPublicOrderPath } from "@/lib/public-order";
import { restaurantOperations } from "@/lib/restaurant-operation-options";
import { publicPageLinks, publicRestaurantPagePath } from "@/lib/restaurant-public-page";

export const dynamic = "force-dynamic";

const readPublishedPage = cache(async (slug: string) => {
  const [platform, restaurant] = await Promise.all([
    prisma.platformSetting.findUnique({ where: { key: "platform" }, select: publicMenuGate }),
    prisma.restaurant.findFirst({
      where: { ...publicRestaurantWhere(slug), publicPage: { isPublished: true } },
      select: { name: true, slug: true, description: true, logoUrl: true, coverUrl: true, phone: true, address: true, operationsSettings: true, publicPage: true },
    }),
  ]);
  return publicMenuEnabled(platform) && restaurant?.publicPage ? { ...restaurant, page: restaurant.publicPage } : null;
});

export async function generateMetadata({ params }: { params: Promise<{ restaurantSlug: string }> }): Promise<Metadata> {
  const restaurant = await readPublishedPage((await params).restaurantSlug);
  return restaurant ? { title: restaurant.name, description: restaurant.page.introduction.slice(0, 160) || restaurant.description } : { robots: { index: false } };
}

export default async function RestaurantAboutPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const restaurant = await readPublishedPage(restaurantSlug);
  if (!restaurant) notFound();
  if (restaurant.slug !== restaurantSlug) redirect(publicRestaurantPagePath(restaurant.slug));

  const { page } = restaurant;
  const operations = restaurantOperations(restaurant.operationsSettings);
  const hours = operations.hoursEnabled ? operations.weekly : [];
  const introduction = page.introduction || restaurant.description;
  const mapUrl = page.mapUrl ?? (restaurant.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(restaurant.address)}` : null);
  const weekdays = new Intl.DateTimeFormat("fa-IR", { weekday: "long", timeZone: "UTC" });
  const list = new Intl.ListFormat("fa-IR", { type: "conjunction" });
  const menuHref = buildPublicOrderPath(restaurant.slug);
  const socialLinks = (Object.keys(publicPageLinks) as (keyof typeof publicPageLinks)[]).filter(key => key !== "mapUrl" && page[key]);

  return (
    <main dir="rtl" className="min-h-dvh bg-[#f7f5ee] text-[#162c25]">
      <nav className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-5" aria-label="مجموعه">
        <span className="flex items-center gap-3 font-semibold">
          {restaurant.logoUrl ? <Image alt="" src={restaurant.logoUrl} width={36} height={36} className="size-9 rounded-lg object-cover" unoptimized /> : null}
          {restaurant.name}
        </span>
        <Link className="shrink-0 rounded-full bg-[#173f33] px-4 py-3 text-sm font-semibold text-white hover:bg-[#225749]" href={menuHref}>مشاهدهٔ منو</Link>
      </nav>
      <div className="mx-auto max-w-5xl space-y-12 px-5 pb-14">
        <header className="grid items-center gap-7 md:grid-cols-2">
          <div className="space-y-4 py-4">
            <h1 className="text-3xl leading-snug font-bold wrap-anywhere sm:text-5xl">{restaurant.name}</h1>
            {introduction ? <p className="leading-8 whitespace-pre-wrap">{introduction}</p> : null}
          </div>
          {restaurant.coverUrl ? <Image alt="" src={restaurant.coverUrl} width={640} height={384} className="aspect-[5/3] w-full rounded-2xl object-cover" unoptimized /> : null}
        </header>
        {page.gallery.length ? <section aria-labelledby="public-gallery" className="space-y-4"><h2 id="public-gallery" className="text-xl font-bold">گالری محیط</h2><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {page.gallery.map(image => <Image key={image} src={image} width={360} height={270} alt="عکس فضای مجموعه" className="aspect-[4/3] w-full rounded-xl object-cover" unoptimized />)}
        </div></section> : null}
        <div className="grid gap-8 md:grid-cols-2">
          {page.services.length ? <section aria-labelledby="public-services" className="space-y-3"><h2 id="public-services" className="text-xl font-bold">خدمات مجموعه</h2><ul className="list-disc space-y-2 ps-5">{page.services.map(service => <li key={service}>{service}</li>)}</ul></section> : null}
          {restaurant.address || restaurant.phone || mapUrl || hours.length || socialLinks.length ? <section aria-labelledby="public-contact" className="space-y-3"><h2 id="public-contact" className="text-xl font-bold">تماس و مراجعه</h2>
            {restaurant.address ? <address className="not-italic">{restaurant.address}</address> : null}
            {restaurant.phone ? <a className="inline-block py-2 underline" href={`tel:${restaurant.phone.replace(/[^+\d]/g, "")}`}><bdi dir="ltr">{restaurant.phone}</bdi></a> : null}
            {hours.length ? <div><h3 className="font-semibold">ساعات سفارش‌گیری</h3><ul className="mt-2 space-y-1">{hours.map(({ days, start, end }, index) => <li key={`${start}-${end}-${index}`} className="flex flex-wrap gap-x-3"><span>{list.format(days.map(day => weekdays.format(new Date(Date.UTC(2024, 0, 7 + day)))))}</span><bdi dir="ltr">{start}–{end}</bdi></li>)}</ul></div> : null}
            <div className="flex flex-wrap gap-4">
              {mapUrl ? <a className="inline-flex min-h-11 items-center underline" href={mapUrl} rel="noreferrer">مسیریابی</a> : null}
              {socialLinks.map(key => <a className="inline-flex min-h-11 items-center underline" href={page[key] ?? undefined} rel="noreferrer" key={key}>{publicPageLinks[key]}</a>)}
            </div>
          </section> : null}
        </div>
      </div>
    </main>
  );
}
