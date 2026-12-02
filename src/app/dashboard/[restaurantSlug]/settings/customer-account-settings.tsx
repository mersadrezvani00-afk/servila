"use client";

import { useState } from "react";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import type { CustomerLoyaltySettings } from "@/lib/customer-account-options";
import { saveCustomerAccountSettings } from "./customer-account-actions";

export function CustomerAccountSettings({ slug, enabled, templateId, settings, smsReason, currency, rewardItems = [] }: { slug: string; enabled: boolean; templateId: string | null; settings: CustomerLoyaltySettings; smsReason?: string; currency: string; rewardItems?: { id: string; name: string }[] }) {
  const [active, setActive] = useState(enabled);
  const [accrualMode, setAccrualMode] = useState(settings.accrualMode);
  const [rewardKind, setRewardKind] = useState(settings.rewardKind);
  const fields = [
    ["rewardPoints", "امتیاز لازم برای پاداش", 1], ["minSpend", "حداقل خرید پاداش", 0],
    ["rewardDays", "اعتبار پاداش (روز)", 1], ["regularOrders", "سفارش لازم برای سطح بازگشتی", 1],
    ["loyalOrders", "سفارش لازم برای سطح وفادار", 2], ["vipOrders", "سفارش لازم برای سطح ویژه", 3],
    ["birthdayAmount", "مبلغ هدیهٔ تولد (۰ = غیرفعال)", 0],
  ] as const;
  return <Card id="customer-accounts"><CardHeader><CardTitle>حساب مشتری و باشگاه مشتریان</CardTitle><CardDescription>ورود و عضویت با شماره موبایل، آدرس‌های ذخیره‌شده و پاداش خرید. مبالغ با واحد {currency} وارد شوند.</CardDescription></CardHeader><CardContent>
    <ActionForm action={saveCustomerAccountSettings} className="space-y-5">
      <input type="hidden" name="restaurantSlug" value={slug} />
      <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border p-4"><input type="checkbox" name="customerAccountEnabled" checked={active} onChange={(e) => setActive(e.target.checked)} /><span>نمایش ورود و عضویت مشتری در منوی آنلاین</span></label>
      {smsReason ? <p className="rounded-xl bg-muted p-3 text-sm">برای فعال‌سازی ورود: {smsReason}</p> : null}
      <p className="text-sm text-muted-foreground">عضویت اختیاری است؛ مشتری همچنان می‌تواند بدون حساب سفارش دهد. خاموش‌کردن این گزینه حساب‌ها و آدرس‌ها را حذف نمی‌کند.</p>
      <div className="space-y-2"><Label htmlFor="customerLoginTemplateId">شناسهٔ پترن پیامک کد ورود</Label><Input id="customerLoginTemplateId" name="customerLoginTemplateId" defaultValue={templateId ?? ""} inputMode="numeric" pattern="[0-9]*" required={active} /><p className="text-xs text-muted-foreground">پترن ملی‌پیامک باید یک متغیر داشته باشد: کد ۶ رقمی. ارسال با حساب پیامک خود رستوران انجام می‌شود.</p></div>
      <details className="rounded-xl border p-4"><summary className="cursor-pointer py-2 font-semibold">تنظیمات امتیاز و پاداش</summary><div className="mt-4 space-y-4">
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="loyaltyEnabled" defaultChecked={settings.enabled} />فعال‌سازی پاداش امتیازی</label>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="club-accrual-mode">روش کسب امتیاز</Label><select id="club-accrual-mode" name="accrualMode" value={accrualMode} onChange={(e) => setAccrualMode(e.target.value as typeof accrualMode)} className="min-h-11 w-full rounded-xl border bg-background px-3"><option value="SPEND">بر اساس مبلغ خرید</option><option value="VISIT">هر سفارش پرداخت‌شده، یک امتیاز</option></select></div>
          <div className="space-y-2"><Label htmlFor="club-reward-kind">نوع پاداش</Label><select id="club-reward-kind" name="rewardKind" value={rewardKind} onChange={(e) => setRewardKind(e.target.value as typeof rewardKind)} className="min-h-11 w-full rounded-xl border bg-background px-3"><option value="FIXED">تخفیف مبلغی</option><option value="PERCENT">تخفیف درصدی</option><option value="FREE_ITEM">یک آیتم هدیه</option></select></div>
          {accrualMode === "SPEND" ? <div className="space-y-2"><Label htmlFor="club-points-unit">مبلغ خرید برای هر امتیاز</Label><Input id="club-points-unit" name="pointsUnit" type="number" min={1} max={1_000_000_000} defaultValue={settings.pointsUnit} required /><input type="hidden" name="minVisitSpend" value={settings.minVisitSpend} /></div> : <div className="space-y-2"><Label htmlFor="club-min-visit">حداقل مبلغ هر خرید برای کسب امتیاز</Label><Input id="club-min-visit" name="minVisitSpend" type="number" min={0} max={1_000_000_000} defaultValue={settings.minVisitSpend} required /><input type="hidden" name="pointsUnit" value={settings.pointsUnit} /><p className="text-xs text-muted-foreground">هر سفارش واجد شرایط فقط یک امتیاز می‌گیرد؛ پرداخت دوباره امتیاز اضافه نمی‌دهد.</p></div>}
          {rewardKind === "FREE_ITEM" ? <div className="space-y-2"><Label htmlFor="club-reward-item">آیتم هدیه</Label><select id="club-reward-item" name="rewardMenuItemId" defaultValue={settings.rewardMenuItemId} required aria-describedby="club-reward-item-hint" className="min-h-11 w-full rounded-xl border bg-background px-3"><option value="">انتخاب از آیتم‌های موجود</option>{rewardItems.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select><p id="club-reward-item-hint" className="text-xs leading-6 text-muted-foreground">قیمت پایهٔ یک عدد از آیتم هدیه تخفیف می‌شود. سایز و افزودنی‌ها جدا پرداخت می‌شوند. مشتری باید آیتم را به سبد اضافه کند؛ هدیه خودکار به سبد اضافه نمی‌شود.</p>{!rewardItems.length ? <p className="text-sm text-destructive" role="status">ابتدا یک آیتم موجود در دستهٔ فعال منو ایجاد کنید.</p> : null}<input type="hidden" name="rewardAmount" value={settings.rewardAmount} /><input type="hidden" name="rewardPercent" value={settings.rewardPercent} /></div> : <><input type="hidden" name="rewardMenuItemId" value={settings.rewardMenuItemId} />{rewardKind === "FIXED" ? <div className="space-y-2"><Label htmlFor="club-reward-amount">مبلغ تخفیف پاداش</Label><Input id="club-reward-amount" name="rewardAmount" type="number" min={1} max={1_000_000_000} defaultValue={settings.rewardAmount} required /><input type="hidden" name="rewardPercent" value={settings.rewardPercent} /></div> : <div className="space-y-2"><Label htmlFor="club-reward-percent">درصد تخفیف پاداش</Label><Input id="club-reward-percent" name="rewardPercent" type="number" min={1} max={100} defaultValue={settings.rewardPercent} required /><input type="hidden" name="rewardAmount" value={settings.rewardAmount} /></div>}</>}
          <div className="space-y-2"><Label htmlFor="club-reward-cap">سقف تخفیف پاداش</Label><Input id="club-reward-cap" name="rewardMaxDiscount" type="number" min={rewardKind === "PERCENT" ? 1 : 0} max={1_000_000_000} defaultValue={settings.rewardMaxDiscount} required /><p className="text-xs leading-6 text-muted-foreground">برای پاداش درصدی الزامی است؛ در سایر پاداش‌ها، ۰ یعنی بدون سقف اضافه. اگر سقف از قیمت پایهٔ هدیه کمتر باشد، مشتری باقی مبلغ را پرداخت می‌کند.</p></div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{fields.map(([key, label, min]) => <div className="space-y-2" key={key}><Label htmlFor={`club-${key}`}>{label}</Label><Input id={`club-${key}`} name={key} type="number" min={min} defaultValue={settings[key]} required /></div>)}</div>
        <div className="space-y-2"><Label htmlFor="messageTemplateId">پترن پیامک پیشنهاد باشگاه (اختیاری)</Label><Input id="messageTemplateId" name="messageTemplateId" defaultValue={settings.messageTemplateId} inputMode="numeric" pattern="[0-9]*" /><p className="text-xs text-muted-foreground">یک متغیر: متن پیشنهاد. ارسال تبلیغاتی فقط برای مشتریانی که رضایت داده‌اند.</p></div>
        <p className="text-xs text-muted-foreground">نرخ امتیاز سفارش‌های قبلاً ثبت‌شده در دفتر امتیاز تغییر نمی‌کند. هدیهٔ تولد سالی یک‌بار قابل دریافت است.</p>
      </div></details>
      <Button type="submit" className="min-h-11">ذخیرهٔ تنظیمات مشتریان</Button>
    </ActionForm>
  </CardContent></Card>;
}
