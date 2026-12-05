import "server-only";

import { createTransport } from "servila-mailer";

export function registrationMailer() {
  const host = process.env.REGISTRATION_SMTP_HOST?.trim();
  const from = process.env.REGISTRATION_EMAIL_FROM?.trim();
  const port = Number(process.env.REGISTRATION_SMTP_PORT ?? "587");
  const user = process.env.REGISTRATION_SMTP_USER?.trim();
  const pass = process.env.REGISTRATION_SMTP_PASSWORD;
  if (!host || !from || !Number.isInteger(port) || port < 1 || port > 65535 || Boolean(user) !== Boolean(pass)) return null;

  const localTest = process.env.NODE_ENV !== "production" && (host === "127.0.0.1" || host === "localhost");
  const transporter = createTransport({
    host, port, secure: port === 465, requireTLS: !localTest && port !== 465,
    auth: user && pass ? { user, pass } : undefined,
    connectionTimeout: 8_000, greetingTimeout: 8_000, socketTimeout: 10_000,
  });
  return async (email: string, code: string) => {
    const result = await transporter.sendMail({
      from, to: email, subject: "کد تأیید ایمیل سرویلا",
      text: `کد تأیید ایمیل برای ساخت حساب سرویلا: ${code}\nکد را در همان صفحهٔ ثبت‌نام وارد کنید. اعتبار کد ۱۰ دقیقه است.`,
    });
    if (!result.accepted.length) throw new Error("The SMTP server rejected the verification email.");
  };
}
