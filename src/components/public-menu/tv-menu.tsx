"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { formatLocalizedNumber, formatMoneyFromMinorUnits } from "@/lib/localization";
import type { PublicMenuItem } from "@/lib/public-menu";
import styles from "./tv-menu.module.css";

const itemsPerPage = 6;
const rotationIntervalMs = 12_000;
const menuRefreshIntervalMs = 45_000;

type TvCategory = {
  id: string;
  name: string;
  items: Pick<PublicMenuItem, "id" | "name" | "imageUrl" | "priceInCents">[];
};

export function TvMenu({ name, currency, locale, categories }: {
  name: string;
  currency: string;
  locale: string;
  categories: TvCategory[];
}) {
  const router = useRouter();
  const display = useRef<HTMLElement>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [rotating, setRotating] = useState(true);
  const [fullscreen, setFullscreen] = useState({ supported: false, active: false, failed: false });
  const pages = categories.flatMap(category => Array.from({ length: Math.ceil(category.items.length / itemsPerPage) }, (_, index) => ({
    name: category.name,
    items: category.items.slice(index * itemsPerPage, (index + 1) * itemsPerPage),
  })));
  const pageCount = pages.length;
  const currentIndex = pageCount ? pageIndex % pageCount : 0;
  const page = pages[currentIndex];

  useEffect(() => {
    if (!rotating || pageCount < 2) return;
    const timer = window.setTimeout(() => setPageIndex((currentIndex + 1) % pageCount), rotationIntervalMs);
    return () => window.clearTimeout(timer);
  }, [rotating, pageCount, currentIndex]);

  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), menuRefreshIntervalMs);
    return () => window.clearInterval(timer);
  }, [router]);

  useEffect(() => {
    const updateFullscreen = () => setFullscreen({ supported: document.fullscreenEnabled, active: document.fullscreenElement === display.current, failed: false });
    updateFullscreen();
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

  async function toggleFullscreen() {
    try {
      if (fullscreen.active) await document.exitFullscreen();
      else await display.current?.requestFullscreen();
    } catch {
      setFullscreen(state => ({ ...state, failed: true }));
    }
  }

  return (
    <main className={styles.display} ref={display} dir="rtl">
      <header className={styles.header}>
        <h1>{name}</h1>
        {pageCount > 1 ? <span>{formatLocalizedNumber(currentIndex + 1, { locale })} از {formatLocalizedNumber(pageCount, { locale })}</span> : null}
      </header>
      {page ? (
        <section className={styles.category} aria-labelledby="tv-category">
          <h2 id="tv-category">{page.name}</h2>
          <ul className={styles.items}>
            {page.items.map(item => (
              <li className={styles.item} key={item.id}>
                {item.imageUrl ? <Image className={styles.photo} src={item.imageUrl} alt="" width={104} height={72} unoptimized /> : null}
                <h3>{item.name}</h3>
                <bdi>{formatMoneyFromMinorUnits(item.priceInCents, { currency, locale })}</bdi>
              </li>
            ))}
          </ul>
        </section>
      ) : <p className={styles.empty}>هنوز آیتمی برای نمایش وجود ندارد.</p>}
      <footer className={styles.controls} aria-label="کنترل نمایش منو">
        {pageCount > 1 ? (
          <>
            <button type="button" onClick={() => setPageIndex((currentIndex + pageCount - 1) % pageCount)}>صفحهٔ قبلی</button>
            <button type="button" onClick={() => setRotating(value => !value)}>{rotating ? "توقف چرخش" : "ادامهٔ چرخش"}</button>
            <button type="button" onClick={() => setPageIndex((currentIndex + 1) % pageCount)}>صفحهٔ بعدی</button>
          </>
        ) : null}
        {fullscreen.supported ? <button type="button" onClick={toggleFullscreen}>{fullscreen.active ? "خروج از تمام‌صفحه" : "تمام‌صفحه"}</button> : null}
        {fullscreen.failed ? <p role="status">مرورگر اجازهٔ تغییر حالت تمام‌صفحه را نداد.</p> : null}
      </footer>
    </main>
  );
}
