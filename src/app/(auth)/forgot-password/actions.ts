"use server";
import { after } from "next/server";
import { headers } from "next/headers";
import { clientIpFromHeaders } from "@/lib/rate-limit";
import { claimSecurityAttempt } from "@/lib/auth/security-throttle";
import { registerSchema } from "@/lib/auth/validators";
import { requestReset, completeReset, recoveryMailer } from "@/lib/auth/account-recovery";

export async function recover(_: { success: boolean; message: string }, form: FormData) {
  const ip = clientIpFromHeaders(await headers());
  const failure = (message: string) => ({ success: false, message });
  const allowed =
    ip === "unknown" ||
    (await claimSecurityAttempt({ scope: "reset-network", identifier: ip, limit: 20, windowMs: 900000 }));
  if (!allowed) return failure("تعداد درخواست‌ها زیاد است. کمی بعد امتحان کنید.");
  if (form.has("token")) {
    const password = String(form.get("password") ?? "");
    if (!registerSchema.shape.password.safeParse(password).success || password !== form.get("repeat"))
      return failure("دو رمز یکسان با حداقل ۸ نویسه و حداکثر ۷۲ بایت وارد کنید.");
    if (!(await completeReset(String(form.get("token")), password)))
      return failure("پیوند نامعتبر یا منقضی است. دوباره درخواست بدهید.");
    return { success: true, message: "رمز تغییر کرد. با رمز جدید وارد شوید." };
  }
  const result = registerSchema.shape.email.safeParse(form.get("email"));
  if (!result.success) return failure("ایمیل حساب را وارد کنید.");
  const email = result.data.toLowerCase(),
    send = recoveryMailer();
  if (!send) return failure("ارسال ایمیل فعلاً فعال نیست. از بخش پشتیبانی کمک بگیرید.");
  if (await claimSecurityAttempt({ scope: "reset-email", identifier: email, limit: 3, windowMs: 3600000 }))
    after(() => requestReset(email, send));
  return {
    success: true,
    message: "اگر ایمیل تأییدشدهٔ حساب فعال باشد، پیوند بازیابی ارسال می‌شود. پوشهٔ هرزنامه را هم بررسی کنید.",
  };
}
