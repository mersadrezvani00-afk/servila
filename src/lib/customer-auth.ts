import { planEntitlementWhere } from "@/lib/subscriptions";
import "server-only";

import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { Prisma } from "@prisma/client";
import { AppError, reportAppError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { normalizeCustomerPhone } from "@/lib/loyalty";
import { getSMSGlobalState } from "@/lib/sms/global-state";
import { sendSMS } from "@/lib/sms/sms-router";

export function customerError(message: string, status = 400, code = "CUS_400") {
  return new AppError({ code, message, status, module: "auth", severity: "LOW" });
}

export const tokenDigest = (value: string) => createHash("sha256").update(value).digest("hex");
export const customerCookieName = (restaurantId: string) => `mizino_customer_${tokenDigest(restaurantId).slice(0, 20)}`;
export function otpDigest(id: string, code: string) {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw customerError("تنظیمات ورود در سرور کامل نیست.", 503, "CUS_503");
  return createHmac("sha256", secret).update(`${id}:${code}`).digest("hex");
}

export async function accountRestaurant(slug: string) {
  const [restaurant, platform] = await Promise.all([
    prisma.restaurant.findFirst({ where: { slug, status: "ACTIVE", customerAccountEnabled: true }, select: { id: true, slug: true, name: true, currency: true, locale: true, timezone: true, customerLoginTemplateId: true, loyaltySettings: true } }),
    prisma.platformSetting.findUnique({ where: { key: "platform" }, select: { maintenanceMode: true, enablePublicMenus: true } }),
  ]);
  if (!restaurant || platform?.maintenanceMode || platform?.enablePublicMenus === false) throw customerError("حساب مشتری برای این رستوران در دسترس نیست.", 403, "CUS_403");
  return restaurant;
}

export async function getCustomerSession(restaurantId: string) {
  const token = (await cookies()).get(customerCookieName(restaurantId))?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const session = await prisma.customerSession.findFirst({
    where: { restaurantId, purpose: "MENU", tokenHash: tokenDigest(token), expiresAt: { gt: new Date() }, customer: { isActive: true, restaurant: { status: "ACTIVE", customerAccountEnabled: true } } },
    select: { customer: { select: { id: true, restaurantId: true, phone: true, name: true, birthday: true, marketingConsent: true } } },
  });
  return session?.customer ?? null;
}

export async function requireCustomerSession(restaurantId: string) {
  const customer = await getCustomerSession(restaurantId);
  if (!customer) throw customerError("برای ادامه ابتدا وارد حساب خود شوید.", 401, "CUS_401");
  return customer;
}

export async function assertCustomerSmsQuota(tx: Prisma.TransactionClient, restaurantId: string, now: Date, excludeCampaignDeliveryId?: string) {
  const subscription = await tx.subscription.findFirst({ where: { restaurantId, ...planEntitlementWhere(now) }, orderBy: { currentPeriodEnd: "desc" }, select: { plan: { select: { smsLimitPerMonth: true } } } });
  const monthlyLimit = subscription?.plan.smsLimitPerMonth;
  if (monthlyLimit === null || monthlyLimit === undefined) return;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tehran", year: "numeric", month: "2-digit" }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")!.value;
  const month = parts.find((part) => part.type === "month")!.value;
  const monthStart = new Date(`${year}-${month}-01T00:00:00+03:30`);
  const [sent, pendingOtp, reservations, campaigns] = await Promise.all([
    tx.smsDeliveryLog.count({ where: { restaurantId, platformProvider: false, status: "SENT", createdAt: { gte: monthStart } } }),
    tx.customerOtpChallenge.count({ where: { restaurantId, sentAt: null, consumedAt: null, expiresAt: { gt: now } } }),
    tx.auditLog.findMany({ where: { restaurantId, action: "customer.club_message_queued", createdAt: { gt: new Date(now.valueOf() - 300_000) } }, select: { metadata: true } }),
    tx.customerCampaignDelivery.count({ where: { restaurantId, status: { in: ["PENDING", "SENDING", "UNKNOWN"] }, scheduledAt: { gte: monthStart }, ...(excludeCampaignDeliveryId ? { id: { not: excludeCampaignDeliveryId } } : {}) } }),
  ]);
  const traces = reservations.flatMap((r) => r.metadata && typeof r.metadata === "object" && !Array.isArray(r.metadata) && typeof r.metadata.traceId === "string" ? [r.metadata.traceId] : []);
  const completed = traces.length ? await tx.smsDeliveryLog.count({ where: { restaurantId, traceId: { in: traces } } }) : 0;
  if (sent + pendingOtp + traces.length - completed + campaigns >= monthlyLimit) throw customerError("سقف پیامک رستوران تکمیل شده است. با رستوران تماس بگیرید.", 429, "CUS_429");
}

export async function requestCustomerOtp(slug: string, phoneInput: string, ip: string, deliver: typeof sendSMS = sendSMS) {
  const restaurant = await accountRestaurant(slug);
  const phone = normalizeCustomerPhone(phoneInput);
  if (!phone) throw customerError("شماره موبایل معتبر وارد کنید.");
  const [sms, setting] = await Promise.all([
    getSMSGlobalState(restaurant.id),
    prisma.restaurantSmsSetting.findUnique({ where: { restaurantId: restaurant.id }, select: { adminDisabled: true } }),
  ]);
  if (!sms.fullyEnabled || setting?.adminDisabled || !restaurant.customerLoginTemplateId) throw customerError("ارسال کد ورود فعلاً در دسترس نیست؛ با رستوران تماس بگیرید.", 503, "CUS_503");
  const id = `c${randomBytes(16).toString("hex")}`;
  const code = String(randomInt(100000, 1000000));
  const codeHash = otpDigest(id, code);
  const ipHash = tokenDigest(ip);
  const now = new Date();
  // Database limits work across instances, including hosts without Redis.
  await prisma.$transaction(async (tx) => {
    if (ip !== "unknown") await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`otp-ip:${ipHash}`}))::text`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`otp-restaurant:${restaurant.id}`}))::text`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`otp:${restaurant.id}:${phone}`}))::text`;
    const [recent, networkCount, dailyCount] = await Promise.all([
      tx.customerOtpChallenge.findFirst({ where: { restaurantId: restaurant.id, phone }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
      ip === "unknown" ? 0 : tx.customerOtpChallenge.count({ where: { ipHash, createdAt: { gte: new Date(now.valueOf() - 600_000) } } }),
      tx.customerOtpChallenge.count({ where: { restaurantId: restaurant.id, phone, createdAt: { gte: new Date(now.valueOf() - 86_400_000) } } }),
    ]);
    if ((recent && recent.createdAt > new Date(now.valueOf() - 60_000)) || networkCount >= 10 || dailyCount >= 10) throw customerError("کمی صبر کنید و سپس دوباره کد بگیرید.", 429, "CUS_429");
    await assertCustomerSmsQuota(tx, restaurant.id, now);
    await tx.customerOtpChallenge.updateMany({ where: { restaurantId: restaurant.id, phone, consumedAt: null }, data: { consumedAt: now } });
    await tx.customerOtpChallenge.create({ data: { id, restaurantId: restaurant.id, phone, ipHash, codeHash, expiresAt: new Date(now.valueOf() + 300_000) } });
  });
  const traceId = randomBytes(16).toString("hex");
  try {
    const result = await deliver({ target: "customer", restaurantId: restaurant.id }, { to: phone, templateId: restaurant.customerLoginTemplateId, params: [code] });
    await prisma.customerOtpChallenge.update({ where: { id }, data: { sentAt: new Date() } });
    await prisma.smsDeliveryLog.create({ data: { eventType: "CUSTOMER_LOGIN", targetType: "CUSTOMER", platformProvider: false, restaurantId: restaurant.id, entityId: id, phoneNumber: phone, templateId: restaurant.customerLoginTemplateId, traceId, status: "SENT", providerMessageId: result.messageId } });
  } catch {
    await prisma.customerOtpChallenge.update({ where: { id }, data: { consumedAt: new Date() } });
    const error = customerError("ارسال پیامک انجام نشد. کمی بعد دوباره تلاش کنید.", 503, "CUS_503");
    reportAppError(error, { context: { restaurantId: restaurant.id }, traceId, module: "auth" });
    await prisma.smsDeliveryLog.create({ data: { eventType: "CUSTOMER_LOGIN", targetType: "CUSTOMER", platformProvider: false, restaurantId: restaurant.id, entityId: id, phoneNumber: phone, templateId: restaurant.customerLoginTemplateId, traceId, status: "FAILED", errorMessage: "CUSTOMER_OTP_SEND_FAILED" } });
    throw error;
  }
  return { challengeId: id, retryAfterSeconds: 60 };
}

export async function consumeCustomerOtp(slug: string, id: string, code: string, context?: { purpose: "POS"; actorUserId: string }) {
  const restaurant = await accountRestaurant(slug);
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + (context?.purpose === "POS" ? 10 * 60_000 : 30 * 86_400_000));
  const result = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw(Prisma.sql`SELECT id FROM "CustomerOtpChallenge" WHERE id = ${id} AND "restaurantId" = ${restaurant.id} FOR UPDATE`);
    const challenge = await tx.customerOtpChallenge.findFirst({ where: { id, restaurantId: restaurant.id } });
    if (!challenge || challenge.consumedAt || !challenge.sentAt || challenge.expiresAt <= new Date() || challenge.attempts >= 5) return false;
    if (!timingSafeEqual(Buffer.from(challenge.codeHash, "hex"), Buffer.from(otpDigest(id, code), "hex"))) {
      await tx.customerOtpChallenge.update({ where: { id }, data: { attempts: { increment: 1 } } });
      return false;
    }
    const existing = await tx.customerAccount.findUnique({ where: { restaurantId_phone: { restaurantId: restaurant.id, phone: challenge.phone } }, select: { isActive: true } });
    if (existing?.isActive === false) return false;
    await tx.customerOtpChallenge.update({ where: { id }, data: { consumedAt: new Date() } });
    const verifiedAt = new Date();
    const customer = await tx.customerAccount.upsert({ where: { restaurantId_phone: { restaurantId: restaurant.id, phone: challenge.phone } }, create: { restaurantId: restaurant.id, phone: challenge.phone, phoneVerifiedAt: verifiedAt }, update: { lastLoginAt: verifiedAt, phoneVerifiedAt: verifiedAt } });
    await tx.customerSession.deleteMany({ where: { restaurantId: restaurant.id, customerId: customer.id, expiresAt: { lte: new Date() } } });
    await tx.customerSession.create({ data: { restaurantId: restaurant.id, customerId: customer.id, tokenHash: tokenDigest(token), expiresAt, purpose: context?.purpose ?? "MENU", actorUserId: context?.actorUserId ?? null } });
    return true;
  });
  if (!result) throw customerError("کد اشتباه یا منقضی شده است. دوباره تلاش کنید.", 400, "CUS_402");
  return { restaurantId: restaurant.id, token, expiresAt };
}

export async function verifyCustomerOtp(slug: string, id: string, code: string) {
  const { restaurantId, token, expiresAt } = await consumeCustomerOtp(slug, id, code);
  (await cookies()).set(customerCookieName(restaurantId), token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires: expiresAt });
}

export async function logoutCustomer(restaurantId: string) {
  const jar = await cookies();
  const name = customerCookieName(restaurantId);
  const token = jar.get(name)?.value;
  if (token) await prisma.customerSession.deleteMany({ where: { restaurantId, tokenHash: tokenDigest(token) } });
  jar.delete(name);
}
