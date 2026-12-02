"use client";

import { useEffect, useId, useRef, useState } from "react";
import { rewardDescription, type CustomerAccountData } from "@/lib/customer-account-options";
import { lookupPosCustomer, registerPosCustomer, requestPosCustomerOtp, verifyPosCustomerOtp, claimPosCustomerOffer } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatLocalizedNumber, formatLocalizedDate, formatMoneyFromMinorUnits } from "@/lib/localization";

export type SelectedPosReward = CustomerAccountData["rewards"][number] | null;
export function PosCustomerBenefits({ slug, phone, onReward, onName, onAddress, onVerification }: { slug: string; phone: string; onReward: (reward: SelectedPosReward) => void; onName: (name: string) => void; onAddress: (address: string) => void; onVerification: (token: string) => void }) {
  const id = useId();
  const mounted = useRef(true);
  const [data, setData] = useState<CustomerAccountData | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [expiresAt, setExpiresAt] = useState("");
  const [verificationToken, setVerificationToken] = useState("");
  const [registerName, setRegisterName] = useState("");
  const [showRegistration, setShowRegistration] = useState(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (!cooldown) return; const timer = window.setTimeout(() => setCooldown(cooldown - 1), 1000); return () => window.clearTimeout(timer); }, [cooldown]);
  useEffect(() => {
    if (!expiresAt) return;
    const timer = window.setTimeout(() => { setData(null); setChallenge(""); setCode(""); setExpiresAt(""); setVerificationToken(""); onVerification(""); onReward(null); setError("اعتبار تأیید موبایل تمام شد؛ دوباره کد دریافت کنید."); }, Math.max(0, new Date(expiresAt).valueOf() - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt, onReward, onVerification]);

  async function run(action: "send" | "verify" | "register") {
    setPending(true); setError(""); setMessage("");
    try {
      if (action === "register") {
        const result = await registerPosCustomer(slug, phone, registerName);
        if (!mounted.current) return;
        if (!result.success) throw new Error(result.message);
        setMessage(result.message); setShowRegistration(false);
      } else if (action === "send") {
        const result = await requestPosCustomerOtp(slug, phone);
        if (!mounted.current) return;
        if (!result.success || !result.data) throw new Error(result.message);
        setChallenge(result.data.challengeId); setCooldown(result.data.retryAfterSeconds); setCode(""); setMessage(result.message);
      } else {
        const verified = await verifyPosCustomerOtp(slug, challenge, code);
        if (!mounted.current) return;
        if (!verified.success || !verified.data) throw new Error(verified.message);
        const result = await lookupPosCustomer(slug, phone, verified.data.token);
        if (!mounted.current) return;
        if (!result.success || !result.data) throw new Error(result.message);
        onReward(null); onVerification(verified.data.token); setVerificationToken(verified.data.token); setExpiresAt(verified.data.expiresAt); setData(result.data);
        if (result.data.customer?.name) onName(result.data.customer.name);
      }
    } catch (err) { if (mounted.current) setError(err instanceof Error ? err.message : "ارتباط با باشگاه انجام نشد."); }
    finally { if (mounted.current) setPending(false); }
  }
  async function claimOffer(code: string) {
    setPending(true); setError(""); setMessage("");
    try {
      const result = await claimPosCustomerOffer(slug, phone, verificationToken, code);
      if (!mounted.current) return;
      if (!result.success || !result.data) throw new Error(result.message);
      // An expired OTP grant must never repopulate an already-cleared panel.
      if (new Date(expiresAt).valueOf() <= Date.now()) return;
      onReward(null); setData(result.data); setMessage(result.message);
    } catch (err) { if (mounted.current) setError(err instanceof Error ? err.message : "دریافت پیشنهاد انجام نشد."); }
    finally { if (mounted.current) setPending(false); }
  }
  return <div className="space-y-3 rounded-xl border bg-muted/20 p-3">
    <p className="text-sm font-semibold">باشگاه مشتری</p>
    {!data ? <>
      <p className="text-xs leading-6 text-muted-foreground">خرید عادی نیازی به تأیید ندارد؛ برای اطلاعات شخصی و پاداش، کد پیامکی مشتری را دریافت کنید.</p>
      {challenge ? <><Label htmlFor={`${id}-code`}>کد تأیید مشتری</Label><Input id={`${id}-code`} dir="ltr" autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776)).replace(/\D/g, ""))} /><Button className="min-h-11 w-full" type="button" disabled={pending || code.length !== 6} onClick={() => void run("verify")}>تأیید و نمایش باشگاه</Button></> : null}
      <Button disabled={pending || phone.trim().length < 11 || cooldown > 0} className="min-h-11 w-full" variant="outline" type="button" onClick={() => void run("send")}>{pending ? "در حال انجام…" : cooldown ? `ارسال مجدد در ${formatLocalizedNumber(cooldown)} ثانیه` : "ارسال کد تأیید مشتری"}</Button>
      <Button variant="ghost" type="button" disabled={pending} className="min-h-11 w-full" onClick={() => setShowRegistration(!showRegistration)}>ثبت دستی مشتری بدون پیامک</Button>
      {showRegistration ? <div className="space-y-3"><Label htmlFor={`${id}-name`}>نام مشتری</Label><Input id={`${id}-name`} value={registerName} onChange={(e) => setRegisterName(e.target.value)} maxLength={80} /><p className="text-xs text-muted-foreground">ثبت دستی رضایت تبلیغاتی یا تأیید موبایل ایجاد نمی‌کند و اطلاعات مشتری قبلی را تغییر نمی‌دهد.</p><Button className="min-h-11 w-full" type="button" disabled={pending || registerName.trim().length < 2 || phone.trim().length < 11} onClick={() => void run("register")}>ثبت مشتری در باشگاه</Button></div> : null}
    </> : <>
      <p className="text-xs">موبایل تأییدشده · {data.tier} · {formatLocalizedNumber(data.points)} امتیاز</p>
      {data.groupOffers?.length ? <section className="space-y-3" aria-label="پیشنهادهای مشتری">{data.groupOffers.map((offer) => <div className="space-y-2 rounded-xl border bg-background p-3" key={offer.couponId}><p className="text-sm font-semibold">{offer.title}</p>{offer.message ? <p className="break-words text-xs leading-6 text-muted-foreground">{offer.message}</p> : null}<p className="text-xs leading-6 text-muted-foreground">{rewardDescription(offer, (value) => formatMoneyFromMinorUnits(value, { currency: offer.currency, locale: "fa-IR" }))} · {offer.minSpendInCents > 0 ? `حداقل خرید ${formatMoneyFromMinorUnits(offer.minSpendInCents, { currency: offer.currency, locale: "fa-IR" })} · ` : ""}اعتبار تا {formatLocalizedDate(offer.expiresAt)}</p><Button type="button" variant="outline" className="min-h-11 w-full" disabled={pending} onClick={() => void claimOffer(offer.code)}>{pending ? "در حال دریافت…" : "دریافت پیشنهاد مشتری"}</Button></div>)}</section> : null}
      <label className="block space-y-2"><span className="text-xs font-medium">پاداش مشتری</span><select key={data.rewards.map((reward) => reward.id).join(":")} disabled={pending} className="min-h-11 w-full rounded-lg border bg-background px-2 text-sm" onChange={(event) => onReward(data.rewards.find((reward) => reward.id === event.target.value) ?? null)} defaultValue=""><option value="">بدون پاداش</option>{data.rewards.filter((reward) => reward.status === "ISSUED" && new Date(reward.expiresAt) > new Date()).map((reward) => <option value={reward.id} key={reward.id}>{reward.title}</option>)}</select></label>
      {data.addresses.length ? <label className="block space-y-2"><span className="text-xs font-medium">نشانی ذخیره‌شده</span><select className="min-h-11 w-full rounded-lg border bg-background px-2 text-sm" defaultValue="" onChange={(event) => { const address = data.addresses.find((entry) => entry.id === event.target.value); if (address) onAddress(address.address); }}><option value="">انتخاب نشانی</option>{data.addresses.map((address) => <option value={address.id} key={address.id}>{address.title}</option>)}</select></label> : null}
    </>}
    {error ? <p className="text-xs text-muted-foreground" role="alert">{error}</p> : null}
    {message ? <p className="text-xs text-muted-foreground" role="status">{message}</p> : null}
  </div>;
}
