import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { formatLocalizedDateTime, formatMoneyFromMinorUnits } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { PrintMenuButton } from "./print-button";
import styles from "./print-menu.module.css";

export const metadata: Metadata = { title: "نسخهٔ چاپی منو", robots: { index: false, follow: false } };

export default async function MenuPrintPage({ params, searchParams }: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams: Promise<{ photos?: string }>;
}) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const access = await requireStaffFeatureAccess(restaurantSlug, "menu");
  return (
    <FeatureGate feature="menuSettings" restaurantId={access.restaurant.id} restaurantSlug={access.restaurant.slug}>
      <PrintableMenu restaurantId={access.restaurant.id} withPhotos={query.photos === "1"} />
    </FeatureGate>
  );
}

async function PrintableMenu({ restaurantId, withPhotos }: { restaurantId: string; withPhotos: boolean }) {
  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: restaurantId },
    select: {
      name: true, slug: true, logoUrl: true, currency: true, locale: true, timezone: true,
      categories: {
        where: { isActive: true, menuItems: { some: { restaurantId, isAvailable: true } } },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: {
          id: true, name: true, description: true,
          menuItems: {
            where: { restaurantId, isAvailable: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
            select: { id: true, name: true, description: true, priceInCents: true, imageUrl: withPhotos },
          },
        },
      },
    },
  });
  const options = { currency: restaurant.currency, locale: restaurant.locale };
  const printHref = `/menu-print/${restaurant.slug}`;

  return (
    <main className={styles.printRoot}>
      <nav className={styles.toolbar} aria-label="تنظیمات نسخهٔ چاپی">
        <Button asChild variant="outline"><Link href={`/dashboard/${restaurant.slug}/menu`}>بازگشت به مدیریت منو</Link></Button>
        <div className={styles.actions}>
          <Button asChild variant={withPhotos ? "outline" : "secondary"}><Link aria-current={withPhotos ? undefined : "page"} href={printHref}>نسخهٔ ساده</Link></Button>
          <Button asChild variant={withPhotos ? "secondary" : "outline"}><Link aria-current={withPhotos ? "page" : undefined} href={`${printHref}?photos=1`}>نسخهٔ عکس‌دار</Link></Button>
          {restaurant.categories.length ? <PrintMenuButton /> : null}
        </div>
      </nav>
      <article className={styles.paper} dir="rtl">
        <header className={styles.paperHeader}>
          {withPhotos && restaurant.logoUrl ? <Image className={styles.logo} src={restaurant.logoUrl} alt="" width={72} height={72} unoptimized /> : null}
          <div>
            <h1>{restaurant.name}</h1>
            <p>منو · {formatLocalizedDateTime(new Date(), { locale: restaurant.locale, timeZone: restaurant.timezone })}</p>
          </div>
        </header>
        {restaurant.categories.length ? restaurant.categories.map(category => (
          <section className={styles.category} key={category.id} aria-labelledby={`print-${category.id}`}>
            <div className={styles.categoryHeader}>
              <h2 id={`print-${category.id}`}>{category.name}</h2>
              {category.description ? <p>{category.description}</p> : null}
            </div>
            <ul>
              {category.menuItems.map(item => (
                <li className={styles.item} key={item.id}>
                  {withPhotos && item.imageUrl ? <Image className={styles.photo} src={item.imageUrl} alt="" width={84} height={64} unoptimized loading="eager" /> : null}
                  <div className={styles.itemText}>
                    <h3>{item.name}</h3>
                    {item.description ? <p>{item.description}</p> : null}
                  </div>
                  <bdi className={styles.price}>{formatMoneyFromMinorUnits(item.priceInCents, options)}</bdi>
                </li>
              ))}
            </ul>
          </section>
        )) : <p className={styles.empty}>آیتم فعالی برای چاپ وجود ندارد.</p>}
      </article>
    </main>
  );
}
