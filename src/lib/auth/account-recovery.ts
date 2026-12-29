import "server-only";
import { hash } from "bcryptjs";
import { createTransport } from "servila-mailer";
import { prisma } from "../prisma";
import { publicOrigin } from "../public-links";
import { hashOpaqueToken, newOpaqueToken, opaqueTokenPattern } from "./security-token";
import { registerSchema } from "./validators";
import { resetPasswordAttempts } from "./security-throttle";

const eligible = { role: "USER", isActive: true, emailVerified: { not: null }, passwordHash: { not: null } } as const;
const cleared = { resetTokenHash: null, resetExpiresAt: null, resetRequestedAt: null };

export function recoveryMailer() {
  const host = process.env.REGISTRATION_SMTP_HOST?.trim(),
    from = process.env.REGISTRATION_EMAIL_FROM?.trim();
  const user = process.env.REGISTRATION_SMTP_USER?.trim(),
    pass = process.env.REGISTRATION_SMTP_PASSWORD;
  const port = Number(process.env.REGISTRATION_SMTP_PORT ?? 587);
  if (
    !host ||
    !from ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    Boolean(user) !== Boolean(pass) ||
    !publicOrigin()
  )
    return null;
  const local = process.env.NODE_ENV !== "production" && ["127.0.0.1", "localhost"].includes(host);
  const transport = createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: !local && port !== 465,
    auth: user && pass ? { user, pass } : undefined,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });
  return async (to: string, link: string) => {
    const sent = await transport.sendMail({
      from,
      to,
      subject: "بازیابی رمز عبور سرویلا",
      text: [
        "برای تعیین رمز تازه تا ۱۵ دقیقه این پیوند یک‌بارمصرف را باز کنید.",
        link,
        "اگر درخواست از طرف شما نیست، پیام را نادیده بگیرید.",
      ].join("\n\n"),
    });
    if (!sent.accepted.length) throw Error("Delivery failed");
  };
}
export async function requestReset(email: string, send: (email: string, link: string) => Promise<void>) {
  const origin = publicOrigin();
  if (!origin) return;
  const now = new Date(),
    token = newOpaqueToken(),
    resetTokenHash = hashOpaqueToken(token);
  const updated = await prisma.user.updateMany({
    where: {
      ...eligible,
      email,
      OR: [{ resetRequestedAt: null }, { resetRequestedAt: { lt: new Date(now.getTime() - 60000) } }],
    },
    data: { resetTokenHash, resetRequestedAt: now, resetExpiresAt: new Date(now.getTime() + 900000) },
  });
  if (!updated.count) return;
  try {
    await send(email, origin + "/reset-password#" + token);
  } catch {
    await prisma.user.updateMany({ where: { email, resetTokenHash }, data: cleared });
    console.error("Unable to deliver account recovery email");
  }
}
export async function completeReset(token: string, password: string) {
  if (!opaqueTokenPattern.test(token) || !registerSchema.shape.password.safeParse(password).success) return false;
  const resetTokenHash = hashOpaqueToken(token);
  const user = await prisma.user.findFirst({
    where: { ...eligible, resetTokenHash, resetExpiresAt: { gt: new Date() } },
    select: { id: true, email: true, sessionVersion: true },
  });
  if (!user) return false;
  const passwordHash = await hash(password, 12);
  const updated = await prisma.user.updateMany({
    where: { ...eligible, ...user, resetTokenHash, resetExpiresAt: { gt: new Date() } },
    data: { ...cleared, passwordHash, sessionVersion: { increment: 1 } },
  });
  if (updated.count) await resetPasswordAttempts(user.email);
  return updated.count === 1;
}
