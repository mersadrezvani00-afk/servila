"use client";

import { useEffect, useState } from "react";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CAMPAIGN_KINDS, CAMPAIGN_EVENT_KEYS, CAMPAIGN_LABELS, renderCampaignMessage, type CustomerCampaignSettings } from "@/lib/customer-campaign-options";
import { saveCustomerCampaigns, runDueCustomerCampaigns } from "./actions";

type Coupon = { id: string; code: string; title: string };
export function CampaignSettingsForm({ slug, name, settings, enabled, canEnable, coupons }: {
  slug: string; name: string; settings: CustomerCampaignSettings; enabled: boolean; canEnable: boolean; coupons: Coupon[];
}) {
  const [values, setValues] = useState(settings);
  const [active, setActive] = useState(enabled);
  useEffect(() => { setValues(settings); setActive(enabled); }, [settings, enabled]);
  const selectClass = "min-h-11 w-full rounded-xl border bg-background px-3 text-sm";
  const checkboxClass = "size-5 shrink-0 accent-primary";
  return <div className="space-y-6">
    <ActionForm action={saveCustomerCampaigns} className="space-y-5">
      <input type="hidden" name="restaurantSlug" value={slug} />
      <label className="flex min-h-14 items-center gap-3 rounded-xl border bg-muted/30 p-4">
        <input className={checkboxClass} name="enabled" type="checkbox" checked={active} disabled={!canEnable && !active} onChange={(e) => setActive(e.target.checked)} />
        <span><span className="block font-semibold">فعال‌سازی ارسال خودکار کمپین‌ها</span><span className="mt-1 block text-xs leading-6 text-muted-foreground">فقط اعضای فعال دارای رضایت پیامکی؛ حساب پیامک خود رستوران استفاده می‌شود.</span></span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[
          { key: "dormantDays", label: "بدون خرید از چند روز قبل؟", min: 7, max: 365 },
          { key: "dailyLimit", label: "حداکثر پیام در روز", min: 1, max: 200 },
          { key: "monthlyLimit", label: "حداکثر پیام در ماه شمسی", min: 1, max: 5000 },
          { key: "customerCooldownDays", label: "فاصلهٔ پیام به هر مشتری (روز)", min: 1, max: 365 },
          { key: "birthdayLeadDays", label: "ارسال چند روز قبل از تولد؟", min: 0, max: 7 },
          { key: "rewardExpiryLeadDays", label: "یادآوری انقضا از چند روز قبل؟", min: 1, max: 14 },
        ].map((field) => <div className="space-y-2" key={field.key}><Label htmlFor={`campaign-${field.key}`}>{field.label}</Label><Input className="min-h-11" id={`campaign-${field.key}`} name={field.key} type="number" min={field.min} max={field.max} step={1} required defaultValue={settings[field.key as "dailyLimit"]} /></div>)}
        <div className="space-y-2"><Label htmlFor="campaign-time">شروع ارسال روزانه (ساعت تهران)</Label><Input className="min-h-11" id="campaign-time" name="sendTime" type="time" min="09:00" max="20:59" step={60} defaultValue={settings.sendTime} required dir="ltr" /></div>
      </div>
      <p className="text-xs leading-6 text-muted-foreground">ارسال بین ساعت انتخاب‌شده و ۲۱:۰۰ انجام می‌شود؛ سقف پلن و فاصلهٔ پیام به هر مشتری برای همهٔ کمپین‌ها مشترک است. فاصلهٔ طولانی می‌تواند یادآوری انقضا را پس از پیام قبلی محدود کند. تولد شمسی سالی یک بار؛ دعوت به بازگشت برای هر دورهٔ عدم خرید؛ رسیدن به پاداش برای هر چرخهٔ دریافت و انقضا برای هر پاداش یک بار ارسال می‌شود.</p>
      <div className="grid gap-4 lg:grid-cols-2">{CAMPAIGN_KINDS.map((kind) => {
        const key = CAMPAIGN_EVENT_KEYS[kind];
        const value = values[key];
        const change = (patch: Partial<typeof value>) => setValues((previous) => ({ ...previous, [key]: { ...previous[key], ...patch } }));
        return <section className="space-y-4 rounded-xl border p-4" key={key} aria-labelledby={`campaign-${key}-heading`}>
          <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className={checkboxClass} name={`${key}.enabled`} checked={value.enabled} onChange={(e) => change({ enabled: e.target.checked })} /><span className="font-semibold" id={`campaign-${key}-heading`}>{CAMPAIGN_LABELS[kind]}</span></label>
          {key === "rewardReady" || key === "rewardExpiring" ? <p className="text-xs leading-6 text-muted-foreground">{key === "rewardReady" ? "برای مشتری دارای امتیاز کافی و پاداش قابل دریافت؛ امتیاز خریدهای تأییدشده حتی بدون ورود دوباره محاسبه می‌شود." : "فقط پاداش دریافت‌شده، معتبر، استفاده‌نشده و نزدیک انقضا؛ مصرف یا انقضای پاداش، پیام در صف را لغو می‌کند."} پیامک به‌تنهایی پاداش ایجاد یا مصرف نمی‌کند.</p> : null}
          <div className="space-y-2"><Label htmlFor={`${key}-pattern`}>شناسهٔ پترن پیشنهاد ملی‌پیامک</Label><Input className="min-h-11" id={`${key}-pattern`} name={`${key}.templateId`} inputMode="numeric" pattern="[0-9]*" maxLength={30} required={value.enabled} value={value.templateId} onChange={(e) => change({ templateId: e.target.value })} dir="ltr" /></div>
          <div className="space-y-2"><Label htmlFor={`${key}-coupon`}>کد تخفیف موجود (اختیاری)</Label><select className={selectClass} id={`${key}-coupon`} name={`${key}.couponId`} value={value.couponId} onChange={(e) => change({ couponId: e.target.value })}><option value="">بدون تخفیف</option>{value.couponId && !coupons.some((c) => c.id === value.couponId) ? <option value={value.couponId}>کد قبلی نامعتبر؛ گزینهٔ دیگری انتخاب کنید</option> : null}{coupons.map((c) => <option value={c.id} key={c.id}>{c.title} · {c.code}</option>)}</select></div>
          <div className="space-y-2"><Label htmlFor={`${key}-message`}>متن متغیر پیام</Label><textarea className="min-h-28 w-full rounded-xl border bg-background p-3 text-sm" id={`${key}-message`} name={`${key}.message`} required maxLength={160} value={value.message} onChange={(e) => change({ message: e.target.value })} /></div>
          <p className="text-xs leading-6 text-muted-foreground">متغیرها: <bdi>{"{name} · {restaurant} · {coupon}"}{key === "rewardReady" || key === "rewardExpiring" ? " · {reward}" : ""}{key === "rewardExpiring" ? " · {expires}" : ""}</bdi>. پترن تأییدشدهٔ تبلیغاتی باید یک متغیر برای این متن داشته باشد؛ پترن کد ورود مناسب نیست.</p>
          <div className="rounded-xl bg-muted/40 p-3 text-sm leading-7"><p className="mb-1 text-xs text-muted-foreground">پیش‌نمایش متن متغیر</p>{renderCampaignMessage(value.message, { name: "مشتری", restaurant: name, coupon: coupons.find((c) => c.id === value.couponId)?.code ?? "کد تخفیف", reward: "پاداش وفاداری", expires: "۲۰ مهر ۱۴۰۵" })}</div>
        </section>;
      })}</div>
      <Button className="min-h-11" type="submit">ذخیرهٔ تنظیمات کمپین</Button>
    </ActionForm>
    {enabled && canEnable ? <details className="rounded-xl border p-4"><summary className="min-h-11 cursor-pointer font-medium">بررسی دستی برنامهٔ امروز</summary><ActionForm action={runDueCustomerCampaigns} className="mt-3 space-y-3"><input name="restaurantSlug" type="hidden" value={slug} /><p className="text-sm leading-7 text-muted-foreground">این کار ارسال واقعی است؛ فقط پس از ساعت برنامه، با رضایت مشتری، رعایت سقف و فاصلهٔ ارسال انجام می‌شود. هر بررسی حداکثر ۵ پیام ارسال می‌کند.</p><label className="flex min-h-11 items-center gap-3"><input className={checkboxClass} name="confirm" type="checkbox" required />ارسال پیامک به مشتریان واجد شرایط را تأیید می‌کنم.</label><Button className="min-h-11" type="submit" variant="outline">بررسی و ارسال برنامهٔ امروز</Button></ActionForm></details> : null}
  </div>;
}
