"use client";
import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { recover } from "./actions";
export function RecoveryForm({ reset }: { reset: boolean }) {
  const [token, setToken] = useState("");
  const [state, action, pending] = useActionState(recover, { success: false, message: "" });
  useEffect(() => {
    if (reset && location.hash) {
      setToken(location.hash.slice(1));
      history.replaceState(history.state, "", location.pathname);
    }
  }, [reset]);
  return (
    <form action={action} className="grid gap-4 rounded-2xl border bg-card p-6 shadow-lg">
      <h1 className="text-2xl font-bold">{reset ? "انتخاب رمز تازه" : "بازیابی رمز عبور"}</h1>
      {!state.success && (
        <>
          {reset ? (
            <>
              <input type="hidden" name="token" value={token} />
              <label>
                رمز جدید، حداقل ۸ نویسه
                <Input dir="ltr" autoComplete="new-password" type="password" name="password" minLength={8} required />
              </label>
              <label>
                تکرار رمز
                <Input dir="ltr" autoComplete="new-password" type="password" name="repeat" minLength={8} required />
              </label>
            </>
          ) : (
            <>
              <p className="text-sm leading-7">
                پیوند یک‌بارمصرف ۱۵ دقیقه اعتبار دارد. برای حساب کارکنان بدون ایمیل تأییدشده، با مدیر مجموعه تماس
                بگیرید.
              </p>
              <label>
                ایمیل تأییدشده
                <Input dir="ltr" autoComplete="email" type="email" name="email" required />
              </label>
            </>
          )}
          <Button disabled={pending}>
            {pending ? "در حال بررسی…" : reset ? "ثبت رمز جدید" : "ارسال پیوند بازیابی"}
          </Button>
        </>
      )}
      {state.message && (
        <p role="status" className="text-sm leading-7">
          {state.message}
        </p>
      )}
      <div className="flex justify-between text-sm text-primary underline">
        <Link href="/sign-in">بازگشت به ورود</Link>
        {reset && !state.success && <Link href="/forgot-password">درخواست پیوند تازه</Link>}
      </div>
    </form>
  );
}
