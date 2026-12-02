"use client";
import { useState, useTransition, type FormEvent } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { switchCashier } from "./cashier-actions";
export function CashierSwitch({ slug }: { slug: string }) {
  const [pending, start] = useTransition(), [message, setMessage] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (!window.confirm("با تغییر صندوق‌دار، سبد ثبت‌نشده بسته می‌شود. ادامه می‌دهید؟")) return; const data = new FormData(event.currentTarget); start(async () => { const result = await switchCashier(data); if (result.success) window.location.assign(`/dashboard/${slug}/pos`); else setMessage(result.message); }); }
  return <details className="rounded-xl border p-3"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">تغییر صندوق‌دار با ورود امن</summary><form className="mt-3 grid items-end gap-3 sm:grid-cols-3" onSubmit={submit}><input type="hidden" name="restaurantSlug" value={slug} /><Label>ایمیل همکار<Input name="email" className="mt-2 min-h-11" type="email" required autoComplete="username" disabled={pending} /></Label><Label>رمز عبور<Input name="password" className="mt-2 min-h-11" type="password" minLength={8} maxLength={128} required autoComplete="current-password" disabled={pending} /></Label><Button className="min-h-11" type="submit" disabled={pending}>{pending ? "در حال ورود…" : "ورود صندوق‌دار جدید"}</Button>{message ? <p className="text-sm text-destructive sm:col-span-3" role="status">{message}</p> : null}</form></details>;
}
