"use server";
import { requireUser } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { registrationMailer } from "@/lib/auth/registration-email";
import { confirmProfileEmail, sendProfileCode } from "@/lib/auth/profile-email";
import { toLatinDigits } from "@/lib/mobile-phone";

export async function verifyProfile(form: FormData) {
  const user = await requireUser();
  const row = await prisma.user.findFirst({
    where: { id: user.id, role: "USER", sessionVersion: user.sessionVersion, isActive: true },
    select: { id: true, email: true, sessionVersion: true },
  });
  if (!row) return { success: false, message: "دوباره وارد حساب شوید." };
  if (form.has("code")) {
    const valid = await confirmProfileEmail(row, toLatinDigits(String(form.get("code"))).trim());
    return {
      success: valid,
      message: valid
        ? "ایمیل تأیید شد. بازیابی رمز از طریق ایمیل فعال است."
        : "کد نامعتبر یا منقضی است یا تعداد تلاش‌ها زیاد است.",
    };
  }
  const mail = registrationMailer();
  if (!mail) return { success: false, message: "ارسال کد فعلاً فعال نیست." };
  const sent = await sendProfileCode(row, mail);
  return {
    success: sent,
    message: sent ? "کد هشت‌رقمی به ایمیل همین حساب ارسال شد." : "امکان ارسال کد وجود ندارد. کمی بعد دوباره تلاش کنید.",
  };
}
