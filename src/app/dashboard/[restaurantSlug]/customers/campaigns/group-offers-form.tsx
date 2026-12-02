"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GROUP_OFFER_KEYS, GROUP_OFFER_LABELS, type CustomerGroupOfferSettings } from "@/lib/customer-group-offer-options";
import { saveGroupOffers } from "./actions";

export function GroupOffersForm({ slug, settings, vipOrders, accountEnabled, coupons }: {
  slug: string; settings: CustomerGroupOfferSettings; vipOrders: number; accountEnabled: boolean;
  coupons: { id: string; code: string; title: string }[];
}) {
  const prefix = useId();
  const [values, setValues] = useState(settings);
  useEffect(() => setValues(settings), [settings]);
  const descriptions = {
    new: "عضویت در ۷ روز اخیر؛ مستقل از تعداد خرید",
    dormant: "آخرین خرید پرداخت‌شده بیش از ۳۰ روز قبل؛ بدون خرید شامل این گروه نیست",
    vip: `حداقل ${vipOrders.toLocaleString("fa-IR")} سفارش پرداخت‌شده، طبق تنظیمات سطح ویژه`,
    unused: "حداقل یک پاداش موجود و منقضی‌نشده در حساب",
  };
  return <ActionForm action={saveGroupOffers} className="space-y-5">
    <input type="hidden" name="restaurantSlug" value={slug} />
    {!accountEnabled ? <p role="status" className="rounded-xl border bg-muted/30 p-4 text-sm leading-7">برای نمایش پیشنهادها، عضویت مشتری را در <Link className="text-primary underline" href={`/dashboard/${slug}/settings#customer-accounts`}>تنظیمات رستوران</Link> فعال کنید. می‌توانید پیشنهادها را از حالا آماده و ذخیره کنید.</p> : null}
    <div className="grid gap-4 lg:grid-cols-2">
      {GROUP_OFFER_KEYS.map((key) => {
        const entry = values[key];
        const update = (patch: Partial<typeof entry>) => setValues((current) => ({ ...current, [key]: { ...current[key], ...patch } }));
        const missing = entry.couponId && !coupons.some((coupon) => coupon.id === entry.couponId);
        return <fieldset key={key} className="min-w-0 space-y-4 rounded-xl border bg-muted/10 p-4">
          <legend className="px-2 text-sm font-semibold">{GROUP_OFFER_LABELS[key]}</legend>
          <label className="flex min-h-11 cursor-pointer items-center gap-3"><input className="size-5 shrink-0 accent-primary" name={`${key}.enabled`} type="checkbox" checked={entry.enabled} onChange={(e) => update({ enabled: e.target.checked })} /><span className="text-sm font-medium">نمایش پیشنهاد این گروه</span></label>
          <p className="text-xs leading-6 text-muted-foreground" id={`${prefix}-${key}-hint`}>{descriptions[key]}</p>
          <div className="space-y-2"><Label htmlFor={`${prefix}-${key}-title`}>عنوان پیشنهاد</Label><Input id={`${prefix}-${key}-title`} className="min-h-11" name={`${key}.title`} value={entry.title} onChange={(e) => update({ title: e.target.value })} maxLength={80} required={entry.enabled} /></div>
          <div className="space-y-2"><Label htmlFor={`${prefix}-${key}-message`}>توضیح برای مشتری (اختیاری)</Label><textarea id={`${prefix}-${key}-message`} className="min-h-24 w-full rounded-xl border bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-primary" name={`${key}.message`} value={entry.message} onChange={(e) => update({ message: e.target.value })} maxLength={240} /></div>
          <div className="space-y-2"><Label htmlFor={`${prefix}-${key}-coupon`}>کد تخفیف پیشنهاد</Label><select id={`${prefix}-${key}-coupon`} aria-describedby={`${prefix}-${key}-hint`} className="min-h-11 w-full rounded-xl border bg-background px-3 text-sm" name={`${key}.couponId`} value={entry.couponId} onChange={(e) => update({ couponId: e.target.value })} required={entry.enabled}><option value="">بدون کد تخفیف</option>{missing ? <option value={entry.couponId}>کد قبلی دیگر معتبر نیست؛ جایگزین یا حذف کنید</option> : null}{coupons.map((coupon) => <option key={coupon.id} value={coupon.id}>{coupon.title} · {coupon.code}</option>)}</select></div>
        </fieldset>;
      })}
    </div>
    <p className="rounded-xl border border-dashed p-4 text-xs leading-7 text-muted-foreground">مبلغ، درصد، حداقل خرید و انقضا از کد تخفیف انتخاب‌شده خوانده می‌شود؛ <Link href={`/dashboard/${slug}/customers`} className="text-primary underline">ساخت کد تخفیف</Link>. کد اختصاص‌یافته به گروه فقط توسط اعضای واجد شرایط قابل دریافت است؛ خاموش کردن پیشنهاد دریافت تازه را متوقف می‌کند، نه پاداشی که قبلاً دریافت شده. انتخاب «بدون کد تخفیف» آن کد را دوباره عمومی می‌کند. هر کد یک‌بار به حساب افزوده می‌شود و پیشنهاد تکراری یک‌بار نمایش داده می‌شود.</p>
    <Button className="min-h-11" type="submit">ذخیرهٔ پیشنهادهای گروهی</Button>
  </ActionForm>;
}
