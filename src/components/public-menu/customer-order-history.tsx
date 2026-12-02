"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { customerOrderHistory } from "@/lib/customer-orders";
import type { ModifierCartLine } from "@/lib/menu-modifiers";
import { formatDisplayLabel, formatLocalizedDate, formatMoneyFromMinorUnits, formatOrderMoney } from "@/lib/localization";
type History = Awaited<ReturnType<typeof customerOrderHistory>>;
const button = "inline-flex min-h-12 items-center justify-center rounded-[var(--menu-radius)] border border-[var(--menu-border)] px-4 font-semibold disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[var(--menu-accent)]";
export function CustomerOrderHistory({ slug, currency }: { slug: string; currency: string }) {
  const [history, setHistory] = useState<History | null>(null), [page, setPage] = useState(1), [pending, setPending] = useState(false), [error, setError] = useState("");
  const [prepared, setPrepared] = useState<{ cart: ModifierCartLine[]; warnings: string[]; subtotal: number; menuHref: string } | null>(null);
  useEffect(() => { const abort = new AbortController(); setHistory(null); void fetch(`/api/customer/${encodeURIComponent(slug)}/orders?page=${page}`, { cache: "no-store", signal: abort.signal }).then(async response => { if (!response.ok) throw new Error(); setHistory(await response.json()); setError(""); }).catch(() => { if (!abort.signal.aborted) setError("سابقهٔ سفارش دریافت نشد؛ دوباره تلاش کنید یا وارد حساب شوید."); }); return () => abort.abort(); }, [slug, page]);
  async function prepare(id: string) {
    setPending(true); setError(""); setPrepared(null);
    try { const response = await fetch(`/api/customer/${encodeURIComponent(slug)}/orders/${id}/reorder`, { method: "POST", cache: "no-store" }); if (!response.ok) throw new Error(); setPrepared(await response.json()); }
    catch { setError("آماده‌کردن سبد انجام نشد؛ دوباره تلاش کنید."); } finally { setPending(false); }
  }
  function useCart() {
    if (!prepared?.cart.length) return;
    try {
      const key = `menu-cart:${slug}:walk-in`, current = JSON.parse(localStorage.getItem(key) || "[]");
      if (Array.isArray(current) && current.length && !window.confirm("سبد فعلی شما جایگزین سبد این سفارش شود؟")) return;
      localStorage.setItem(key, JSON.stringify(prepared.cart)); window.location.assign(prepared.menuHref);
    } catch { setError("ذخیرهٔ سبد در مرورگر ممکن نشد؛ از منو آیتم‌ها را انتخاب کنید."); }
  }
  const money = (value: number) => formatMoneyFromMinorUnits(value, { currency });
  return <section className="space-y-4" aria-label="سفارش‌های من">{error ? <p className="rounded-[var(--menu-radius)] border border-[var(--menu-border)] p-4" role="status">{error}</p> : null}{!history && !error ? <div aria-label="در حال دریافت سفارش‌ها" className="animate-pulse space-y-3"><div className="h-24 rounded-[var(--menu-radius)] bg-[var(--menu-surface)]" /><div className="h-24 rounded-[var(--menu-radius)] bg-[var(--menu-surface)]" /></div> : null}
    {prepared ? <div className="space-y-3 rounded-[var(--menu-radius)] border border-[var(--menu-border)] bg-[var(--menu-surface)] p-4" role="status"><h2 className="font-bold">بازبینی سفارش مجدد</h2><p className="text-sm leading-7">قیمت امروز، موجودی و سایزها دوباره بررسی شده‌اند؛ تخفیف قبلی و هزینهٔ ارسال منتقل نمی‌شود. سفارش تا تأیید در مرحلهٔ نهایی ثبت نخواهد شد.</p>{prepared.warnings.map((warning, index) => <p className="text-sm" key={index}>{warning}</p>)}{prepared.cart.map(line => <p className="text-sm" key={line.key}>{line.quantity.toLocaleString("fa-IR")} × {line.name} {line.summary} — {money(line.priceInCents * line.quantity)}</p>)}<p className="font-semibold">جمع آیتم‌ها: {money(prepared.subtotal)}</p><button type="button" className={`${button} bg-[var(--menu-accent)] text-[var(--menu-bg)]`} disabled={!prepared.cart.length} onClick={useCart}>تأیید سبد و رفتن به منو</button></div> : null}
    {history?.orders.map(order => <article className="space-y-3 rounded-[var(--menu-radius)] border border-[var(--menu-border)] bg-[var(--menu-surface)] p-4" key={order.id}><div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">سفارش #{order.orderNumber.toLocaleString("fa-IR")}</h2><span className="text-sm">{formatDisplayLabel(order.status)}</span></div><time className="text-xs">{formatLocalizedDate(order.createdAt)}</time><p className="text-sm">{order.items.map(item => `${item.quantity.toLocaleString("fa-IR")} × ${item.itemNameSnapshot}`).join("، ")}</p><p>{formatOrderMoney(order.totalInCents, { currency: order.currency })}</p><div className="flex flex-wrap gap-2"><Link className={button} href={order.trackingHref} referrerPolicy="no-referrer">پیگیری و جزئیات</Link><button className={button} disabled={pending} type="button" onClick={() => void prepare(order.id)}>{pending ? "در حال بررسی…" : "سفارش دوباره با قیمت امروز"}</button></div></article>)}
    {history && !history.orders.length ? <p className="rounded-[var(--menu-radius)] border border-[var(--menu-border)] p-6 text-center">هنوز سفارشی از حساب شما ثبت نشده است.</p> : null}{history ? <div className="flex items-center justify-between gap-2"><button className={button} type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>قبلی</button><span className="text-sm">{page.toLocaleString("fa-IR")} / {history.pages.toLocaleString("fa-IR")}</span><button className={button} type="button" disabled={page >= history.pages} onClick={() => setPage(page + 1)}>بعدی</button></div> : null}
  </section>;
}
