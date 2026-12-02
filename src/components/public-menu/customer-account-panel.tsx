"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { ArrowRight, Gift, Loader2, MapPin, UserRound, ShoppingBag } from "lucide-react";
import { CustomerOrderHistory } from "./customer-order-history";
import { rewardDescription, type CustomerAccountData } from "@/lib/customer-account-options";
import { formatMoneyFromMinorUnits, formatLocalizedNumber, formatLocalizedDate } from "@/lib/localization";
import { PersianDatePicker } from "@/components/ui/persian-date-picker";
import type { PublicMenuTheme } from "@/lib/public-menu";
import { getPublicMenuBackgroundStyle } from "@/lib/theme-options";

export async function customerRequest(slug: string, body?: Record<string, unknown>) {
  let response: Response;
  let result;
  try {
    response = await fetch(`/api/customer/${encodeURIComponent(slug)}`, { method: body ? "POST" : "GET", cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    result = await response.json();
  } catch { throw new Error("ارتباط با سرور برقرار نشد؛ اتصال اینترنت را بررسی کنید و دوباره تلاش کنید."); }
  if (!response.ok) throw new Error(typeof result.message === "string" ? result.message : "عملیات انجام نشد؛ دوباره تلاش کنید.");
  return result;
}

export function useCustomerAccount(slug: string, enabled: boolean) {
  const [record, setRecord] = useState<{ slug: string; data: CustomerAccountData } | null>(null);
  const data = record?.slug === slug ? record.data : null;
  const setData = useCallback((value: CustomerAccountData | null) => setRecord(value ? { slug, data: value } : null), [slug]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    if (!enabled) { setData(null); setLoading(false); return; }
    try { setData(await customerRequest(slug)); setError(""); }
    catch (err) { setError(err instanceof Error ? err.message : "دریافت اطلاعات حساب انجام نشد."); }
    finally { setLoading(false); }
  }, [slug, enabled, setData]);
  useEffect(() => { void refresh(); const event = `customer-account:${slug}`; const reload = () => { void refresh(); }; window.addEventListener(event, reload); return () => window.removeEventListener(event, reload); }, [refresh, slug]);
  return { data, loading, error, refresh, setData };
}

const field = "min-h-12 w-full rounded-[var(--menu-radius)] border border-[var(--menu-border)] bg-[var(--menu-bg)] px-3 py-2 text-[var(--menu-text)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--menu-accent)]";
const button = "inline-flex min-h-12 items-center justify-center gap-2 rounded-[var(--menu-radius)] border border-[var(--menu-border)] px-4 py-2 font-semibold transition-opacity hover:opacity-85 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--menu-accent)]";
const primary = `${button} bg-[var(--menu-accent)] text-[var(--menu-bg)]`;
const section = "rounded-[var(--menu-radius)] border border-[var(--menu-border)] bg-[var(--menu-surface)] p-[var(--menu-space)]";

export function CustomerAccountPanel({ slug, name, currency, locale, theme, returnTo }: { slug: string; name: string; currency: string; locale: string; theme: PublicMenuTheme; returnTo: string }) {
  const { data, loading, error: loadError, refresh, setData } = useCustomerAccount(slug, true);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [tab, setTab] = useState("profile");
  const [editingAddress, setEditingAddress] = useState<CustomerAccountData["addresses"][number] | null>(null);
  const [addressFormKey, setAddressFormKey] = useState(0);
  const [systemDark, setSystemDark] = useState(false);
  useEffect(() => { const media = window.matchMedia("(prefers-color-scheme: dark)"); const update = () => setSystemDark(media.matches); update(); media.addEventListener("change", update); return () => media.removeEventListener("change", update); }, []);
  useEffect(() => { if (!cooldown) return; const timer = window.setTimeout(() => setCooldown(cooldown - 1), 1000); return () => window.clearTimeout(timer); }, [cooldown]);
  const dark = theme.colorMode === "dark" || (theme.colorMode === "auto" && systemDark);
  const background = dark ? `color-mix(in srgb, ${theme.backgroundColor} 12%, ${theme.textColor})` : theme.backgroundColor;
  const text = dark ? `color-mix(in srgb, ${theme.textColor} 12%, ${theme.backgroundColor})` : theme.textColor;
  const secondary = dark ? `color-mix(in srgb, ${theme.secondaryColor} 18%, ${background})` : theme.secondaryColor;
  const surface = dark ? `color-mix(in srgb, ${secondary} 78%, ${background})` : secondary;
  const border = `color-mix(in srgb, ${theme.primaryColor} 18%, transparent)`;
  const style = {
    ...getPublicMenuBackgroundStyle(theme.backgroundPattern, theme.primaryColor),
    "--menu-bg": background, "--menu-text": text, "--menu-accent": theme.primaryColor,
    "--menu-radius": theme.radiusStyle === "pill" ? "2rem" : theme.borderRadius,
    "--menu-space": theme.layoutDensity === "compact" ? "12px" : theme.layoutDensity === "spacious" ? "24px" : "18px",
    "--menu-border": border, "--menu-muted": `color-mix(in srgb, ${text} 72%, transparent)`, "--menu-surface": surface,
    // Existing global border rules read these tokens; scope them to this account only.
    "--border": border, "--input": border, "--primary": theme.primaryColor, "--ring": theme.primaryColor,
    color: text, backgroundColor: background, fontFamily: theme.fontFamily, accentColor: theme.primaryColor,
  } as CSSProperties;
  const money = (value: number) => formatMoneyFromMinorUnits(value, { currency, locale });
  const number = (value: number) => formatLocalizedNumber(value, { locale });

  async function perform(body: Record<string, unknown>, success: string) {
    setPending(true); setError(""); setMessage("");
    try {
      const result = await customerRequest(slug, body);
      if (body.action === "requestOtp") { setChallenge(result.challengeId); setCooldown(result.retryAfterSeconds); setCode(""); }
      else { setData(result); window.dispatchEvent(new Event(`customer-account:${slug}`)); }
      setMessage(success);
      return true;
    } catch (err) { setError(err instanceof Error ? err.message : "عملیات انجام نشد."); return false; }
    finally { setPending(false); }
  }
  return <main dir="rtl" className="min-h-screen px-4 py-6 sm:py-10" style={style}>
    <div className="mx-auto max-w-2xl space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm text-[var(--menu-muted)]">{name}</p><h1 className="mt-1 text-2xl font-bold">حساب مشتری</h1></div><Link className={button} href={returnTo}><ArrowRight aria-hidden="true" className="size-4" />بازگشت به منو</Link></header>
      {loading ? <div className={`${section} animate-pulse motion-reduce:animate-none`} role="status" aria-label="دریافت حساب"><div className="h-6 rounded bg-[var(--menu-border)]" /><div className="mt-4 h-32 rounded bg-[var(--menu-border)]" /></div> : null}
      {error || loadError ? <div role="alert" className={section}><p>{error || loadError}</p>{loadError ? <button type="button" className={`${button} mt-3`} onClick={() => void refresh()}>تلاش دوباره</button> : null}</div> : null}
      {message ? <p role="status" className="text-sm text-[var(--menu-accent)]">{message}</p> : null}
      {!loading && data && !data.customer ? <section className={section}>
        <div className="mb-6 flex items-center gap-3"><UserRound aria-hidden="true" className="size-6 text-[var(--menu-accent)]" /><div><h2 className="font-bold">ورود / عضویت</h2><p className="mt-1 text-sm text-[var(--menu-muted)]">با شماره موبایل وارد شوید؛ اگر حساب ندارید، همان لحظه ساخته می‌شود.</p></div></div>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void perform(challenge ? { action: "verifyOtp", challengeId: challenge, code } : { action: "requestOtp", phone }, challenge ? "خوش آمدید." : "کد ورود پیامک شد."); }}>
          <label className="block space-y-2"><span>شماره موبایل</span><input className={field} type="tel" dir="ltr" autoComplete="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} readOnly={Boolean(challenge)} required maxLength={20} placeholder="09123456789" /></label>
          {challenge ? <label className="block space-y-2"><span>کد ۶ رقمی</span><input autoFocus className={field} autoComplete="one-time-code" inputMode="numeric" dir="ltr" maxLength={6} pattern="[0-9]{6}" value={code} onChange={(e) => setCode(e.target.value.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776)))} required /><span className="block text-xs text-[var(--menu-muted)]">کد تا ۵ دقیقه معتبر است.</span></label> : null}
          <button className={`${primary} w-full`} disabled={pending} type="submit">{pending ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : null}{challenge ? "تأیید و ورود" : "دریافت کد ورود"}</button>
          {challenge ? <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={pending || cooldown > 0} onClick={() => void perform({ action: "requestOtp", phone }, "کد جدید ارسال شد.")}>{cooldown ? `ارسال مجدد در ${number(cooldown)} ثانیه` : "ارسال مجدد کد"}</button><button type="button" className={button} disabled={pending} onClick={() => { setChallenge(""); setCode(""); setError(""); }}>تغییر شماره</button></div> : null}
          <p className="text-xs leading-6 text-[var(--menu-muted)]">این حساب مخصوص {name} است. خرید بدون عضویت هم امکان‌پذیر است.</p>
        </form>
      </section> : null}
      {data?.customer ? <>
        <div className={`${section} flex items-center justify-between gap-3`}><div><p className="font-semibold">{data.customer.name || "خوش آمدید"}</p><p dir="ltr" className="mt-1 text-sm text-[var(--menu-muted)]">{data.customer.phone}</p></div><button className={button} disabled={pending} onClick={() => void perform({ action: "logout" }, "از حساب خارج شدید.")} type="button">خروج</button></div>
        <nav aria-label="بخش‌های حساب" className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["profile", "مشخصات", UserRound], ["addresses", "آدرس‌ها", MapPin], ["rewards", "باشگاه و تخفیف", Gift], ["orders", "سفارش‌های من", ShoppingBag]].map(([key, label, Icon]) => { const I = Icon as typeof UserRound; return <button className={tab === key ? primary : button} key={String(key)} aria-current={tab === key ? "page" : undefined} type="button" onClick={() => setTab(String(key))}><I aria-hidden="true" className="hidden size-4 sm:block" />{String(label)}</button>; })}</nav>
        {tab === "orders" ? <CustomerOrderHistory slug={slug} currency={currency} /> : null}
        {tab === "profile" ? <form className={`${section} space-y-4`} key={data.customer.id} onSubmit={(event) => { event.preventDefault(); const f = new FormData(event.currentTarget); void perform({ action: "profile", name: f.get("name"), birthday: f.get("birthday") || "", marketingConsent: f.get("marketingConsent") === "on" }, "مشخصات شما ذخیره شد."); }}>
          <label className="block space-y-2"><span>نام شما</span><input className={field} name="name" autoComplete="name" defaultValue={data.customer.name ?? ""} required maxLength={80} /></label>
          <div className="space-y-2"><label htmlFor="customer-birthday">تاریخ تولد (شمسی، اختیاری)</label><PersianDatePicker id="customer-birthday" name="birthday" aria-label="تاریخ تولد" theme="menu" min="1900-01-01" maxToday defaultValue={data.customer.birthday ?? ""} readOnly={Boolean(data.customer.birthday)} /><span className="block text-xs text-[var(--menu-muted)]">برای هدیهٔ تولد؛ پس از ثبت، اصلاح تاریخ از طریق رستوران انجام می‌شود.</span></div>
          <label className="flex min-h-12 items-start gap-3 py-2"><input className="mt-1 size-5 shrink-0" name="marketingConsent" type="checkbox" defaultChecked={data.customer.marketingConsent} /><span className="text-sm leading-6">مایلم پیشنهادها و تخفیف‌های این رستوران را با پیامک دریافت کنم. هر زمان می‌توانم این گزینه را خاموش کنم.</span></label>
          <button className={primary} disabled={pending} type="submit">ذخیرهٔ مشخصات</button>
        </form> : null}
        {tab === "addresses" ? <div className="space-y-4">
          {!data.addresses.length ? <p className={section}>آدرسی ذخیره نکرده‌اید. اولین آدرس را برای سفارش‌های بعدی اضافه کنید.</p> : data.addresses.map((address) => <div className={section} key={address.id}><p className="font-semibold">{address.title}{address.isDefault ? " · پیش‌فرض" : ""}</p><p className="mt-2 text-sm leading-6">{address.address}</p><div className="mt-3 flex gap-2"><button type="button" className={button} onClick={() => { setEditingAddress(address); setAddressFormKey((v) => v + 1); }}>ویرایش</button><button type="button" className={button} disabled={pending} onClick={() => { if (window.confirm("این آدرس حذف شود؟")) void perform({ action: "deleteAddress", id: address.id }, "آدرس حذف شد."); }}>حذف</button></div></div>)}
          <form className={`${section} space-y-4`} key={addressFormKey} onSubmit={async (event) => { event.preventDefault(); const f = new FormData(event.currentTarget); if (await perform({ action: "address", ...(editingAddress ? { id: editingAddress.id } : {}), title: f.get("title"), address: f.get("address"), isDefault: f.get("isDefault") === "on" }, "آدرس ذخیره شد.")) { setEditingAddress(null); setAddressFormKey((v) => v + 1); } }}>
            <h2 className="font-bold">{editingAddress ? "ویرایش آدرس" : "آدرس جدید"}</h2><label className="block space-y-2"><span>عنوان آدرس</span><input name="title" className={field} defaultValue={editingAddress?.title ?? ""} required maxLength={40} placeholder="خانه / محل کار" /></label><label className="block space-y-2"><span>نشانی دقیق</span><textarea className={`${field} min-h-24`} name="address" autoComplete="street-address" defaultValue={editingAddress?.address ?? ""} minLength={5} maxLength={300} required /></label><label className="flex min-h-11 items-center gap-2"><input name="isDefault" type="checkbox" defaultChecked={editingAddress?.isDefault ?? !data.addresses.length} />آدرس پیش‌فرض</label><div className="flex gap-2"><button className={primary} disabled={pending} type="submit">ذخیرهٔ آدرس</button>{editingAddress ? <button className={button} type="button" onClick={() => { setEditingAddress(null); setAddressFormKey((v) => v + 1); }}>انصراف</button> : null}</div>
          </form>
        </div> : null}
        {tab === "rewards" ? <div className="space-y-4">
          {data.groupOffers?.length ? <section className={`${section} space-y-4`} aria-label="پیشنهادهای ویژهٔ شما"><h2 className="font-bold">پیشنهادهای ویژهٔ شما</h2>{data.groupOffers.map((offer) => <article key={offer.couponId} className="space-y-3 rounded-[var(--menu-radius)] border border-[var(--menu-border)] p-4"><h3 className="font-semibold">{offer.title}</h3>{offer.message ? <p className="break-words text-sm leading-7">{offer.message}</p> : null}<p className="text-sm leading-7 text-[var(--menu-muted)]">{rewardDescription(offer, money)} · {offer.minSpendInCents > 0 ? `حداقل خرید ${money(offer.minSpendInCents)} · ` : ""}اعتبار تا {formatLocalizedDate(offer.expiresAt)}</p><button className={primary} disabled={pending} type="button" onClick={() => void perform({ action: "reward", kind: "COUPON", code: offer.code }, "پیشنهاد به پاداش‌های شما اضافه شد؛ می‌توانید در سفارش آنلاین یا صندوق استفاده کنید.")}>دریافت پیشنهاد</button></article>)}</section> : null}
          {data.settings.enabled ? <section className={section}>
            <div className="grid grid-cols-3 gap-3 text-center"><div><p className="text-xs">امتیاز قابل استفاده</p><p className="mt-2 text-xl font-bold">{number(data.points)}</p></div><div><p className="text-xs">سطح شما</p><p className="mt-2 font-bold">{data.tier}</p></div><div><p className="text-xs">خرید پرداخت‌شده</p><p className="mt-2 text-xl font-bold">{number(data.paidOrders)}</p></div></div>
            <p className="mt-4 text-sm leading-6">{data.settings.accrualMode === "VISIT" ? `هر سفارش پرداخت‌شده${data.settings.minVisitSpend ? ` با حداقل ${money(data.settings.minVisitSpend)}` : ""}، یک امتیاز.` : `هر ${money(data.settings.pointsUnit)} خرید پرداخت‌شده، یک امتیاز.`} با {number(data.settings.rewardPoints)} امتیاز، {rewardDescription({ kind: data.settings.rewardKind, value: data.settings.rewardKind === "PERCENT" ? data.settings.rewardPercent : data.settings.rewardAmount, minSpendInCents: data.settings.minSpend, maxDiscountInCents: data.settings.rewardMaxDiscount || null, freeItemNameSnapshot: data.rewardItem?.name }, money)} بگیرید.</p>
            <p id="club-reward-progress" className="mt-3 text-sm text-[var(--menu-muted)]">{data.points >= data.settings.rewardPoints ? "پاداش شما آمادهٔ دریافت است." : `${number(Math.max(0, data.settings.rewardPoints - data.points))} ${data.settings.accrualMode === "VISIT" ? "خرید واجد شرایط" : "امتیاز"} دیگر تا ${data.settings.rewardKind === "FREE_ITEM" && data.rewardItem ? `هدیهٔ ${data.rewardItem.name}` : "پاداش بعدی"}`} · حداقل خرید پاداش {money(data.settings.minSpend)}</p>
            <progress aria-labelledby="club-reward-progress" value={Math.min(data.settings.rewardPoints, Math.max(0, data.points))} max={data.settings.rewardPoints} className="mt-3 h-2 w-full overflow-hidden rounded-full accent-[var(--menu-accent)]" />
            {data.settings.rewardKind === "FREE_ITEM" && !data.rewardItem ? <p className="mt-3 text-sm text-[var(--menu-muted)]" role="status">آیتم هدیه فعلاً موجود نیست؛ امتیازهای شما محفوظ‌اند.</p> : null}
            <button className={`${primary} mt-4`} disabled={pending || data.points < data.settings.rewardPoints || (data.settings.rewardKind === "FREE_ITEM" && !data.rewardItem)} onClick={() => void perform({ action: "reward", kind: "POINTS" }, "پاداش به حساب شما اضافه شد.")} type="button">دریافت پاداش</button>
            {data.settings.birthdayAmount > 0 && data.customer.birthday ? <button className={`${button} mt-4 mr-2`} disabled={pending} type="button" onClick={() => void perform({ action: "reward", kind: "BIRTHDAY" }, "هدیهٔ تولد دریافت شد.")}>دریافت هدیهٔ تولد</button> : null}
          </section> : <p className={section}>پاداش امتیازی هنوز توسط رستوران فعال نشده است. کدهای تخفیف را می‌توانید در همین بخش ثبت کنید.</p>}
          <form className={`${section} space-y-3`} onSubmit={(event) => { event.preventDefault(); const f = new FormData(event.currentTarget); void perform({ action: "reward", kind: "COUPON", code: f.get("code") }, "تخفیف به حساب شما اضافه شد."); }}><label className="block space-y-2"><span>کد تخفیف</span><input className={field} name="code" dir="ltr" required maxLength={40} /></label><button className={primary} disabled={pending}>افزودن تخفیف</button>{data.coupons.length ? <div className="space-y-2">{data.coupons.map((coupon) => <p key={coupon.id} className="text-sm">{coupon.title} · <bdi>{coupon.code}</bdi></p>)}</div> : null}</form>
          <section className={`${section} space-y-3`}><h2 className="font-bold">پاداش‌های من</h2>{!data.rewards.length ? <p className="text-sm text-[var(--menu-muted)]">پاداشی ندارید؛ با خرید امتیاز جمع کنید یا کد تخفیف رستوران را ثبت کنید.</p> : data.rewards.map((reward) => <div className="rounded-[var(--menu-radius)] border border-[var(--menu-border)] p-3" key={reward.id}><p className="font-semibold">{reward.title}</p><p className="mt-1 text-sm leading-6">{rewardDescription(reward, money)}</p>{reward.kind === "FREE_ITEM" ? <p className="mt-1 text-xs text-[var(--menu-muted)]">آیتم هدیه را به سبد اضافه و این پاداش را هنگام سفارش انتخاب کنید.</p> : null}<p className="mt-1 text-xs leading-6 text-[var(--menu-muted)]">حداقل خرید {money(reward.minSpendInCents)} · تا {formatLocalizedDate(reward.expiresAt)} · {reward.status === "REDEEMED" ? "استفاده‌شده" : reward.status === "EXPIRED" || new Date(reward.expiresAt) <= new Date() ? "منقضی‌شده" : "قابل استفاده هنگام سفارش"}</p></div>)}</section>
          {data.history.length ? <section className={`${section} space-y-3`}><h2 className="font-bold">سابقهٔ امتیازها</h2>{data.history.map((entry) => <div className="flex justify-between gap-3 border-b border-[var(--menu-border)] pb-2 text-sm" key={entry.id}><div><p>{entry.description}</p><time dateTime={entry.createdAt} className="mt-1 block text-xs text-[var(--menu-muted)]">{formatLocalizedDate(entry.createdAt)}</time></div><bdi>{entry.points > 0 ? "+" : ""}{number(entry.points)}</bdi></div>)}</section> : null}
          {data.rewardHistory?.length ? <section className={`${section} space-y-3`}><h2 className="font-bold">سابقهٔ پاداش‌ها</h2>{data.rewardHistory.map((event) => <div key={event.id} className="border-b border-[var(--menu-border)] pb-2 text-sm"><p>{event.title} · {({ ISSUED: "دریافت پاداش", REDEEMED: "استفاده از پاداش", ATTACHED: "ثبت در سفارش", RESTORED: "بازگشت پس از لغو یا استرداد", EXPIRED: "پایان اعتبار", LEGACY_SNAPSHOT: "وضعیت ثبت‌شدهٔ قبلی" } as Record<string, string>)[event.eventType] ?? "تغییر وضعیت پاداش"}</p><time dateTime={event.createdAt} className="mt-1 block text-xs text-[var(--menu-muted)]">{formatLocalizedDate(event.createdAt)}</time></div>)}</section> : null}
        </div> : null}
      </> : null}
    </div>
  </main>;
}
