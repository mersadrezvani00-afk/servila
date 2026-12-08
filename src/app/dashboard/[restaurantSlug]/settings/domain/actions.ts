"use server";

import { randomBytes } from "node:crypto";
import { Prisma, type RestaurantDomainStatus } from "@prisma/client";
import { claimSecurityAttempt } from "@/lib/auth/security-throttle";
import { prisma } from "@/lib/prisma";
import { isReservedRestaurantHostname, normalizeRestaurantHostname, restaurantDomainTarget } from "@/lib/restaurant-domain";
import { requireRestaurantOwner } from "@/lib/tenant";
import { verifyRestaurantDomainDns, verifyRestaurantDomainHttps } from "@/lib/verify-restaurant-domain";

export async function addRestaurantDomain(slug: string, form: FormData) {
  const access = await requireRestaurantOwner(slug);
  const hostname = normalizeRestaurantHostname(String(form.get("hostname") ?? ""));
  if (!hostname || isReservedRestaurantHostname(hostname)) return { success: false, message: "نام یک دامنهٔ اختصاصی معتبر وارد کنید." };
  try {
    await prisma.restaurantCustomDomain.create({ data: { restaurantId: access.restaurant.id, hostname, verificationCode: randomBytes(24).toString("base64url") } });
    return { success: true, message: "دامنه ذخیره شد. رکورد تأیید DNS را اضافه کنید." };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { success: false, message: "برای این مجموعه یک دامنه ثبت شده است." };
    throw error;
  }
}

const verificationMessages: Record<RestaurantDomainStatus, string> = {
  PENDING_DNS: "رکورد تأیید هنوز پیدا نشد. نام و مقدار TXT را بررسی کنید.",
  PENDING_TLS: "مالکیت DNS تأیید شد. اتصال دامنه به میزبان یا گواهی HTTPS هنوز تأیید نشده است.",
  ACTIVE: "دامنه به منوی رستوران وصل شد.",
};

export async function checkRestaurantDomain(slug: string, id: string) {
  const access = await requireRestaurantOwner(slug);
  const target = restaurantDomainTarget();
  if (!target) return { success: false, message: "نشانی میزبان منو هنوز در تنظیمات سرویلا مشخص نشده است." };
  const domain = await prisma.restaurantCustomDomain.findFirst({ where: { id, restaurantId: access.restaurant.id } });
  if (!domain) return { success: false, message: "دامنه پیدا نشد." };
  if (!await claimSecurityAttempt({ scope: "menu-domain-dns-verification", identifier: access.user.id, limit: 12, windowMs: 3_600_000 })) {
    return { success: false, message: "تعداد بررسی‌ها زیاد است. کمی بعد دوباره تلاش کنید." };
  }
  const conflict = { success: false, message: "دامنه هم‌زمان تغییر کرده است. صفحه را تازه کنید." };
  const where = { id, restaurantId: access.restaurant.id, updatedAt: domain.updatedAt };
  if (!await verifyRestaurantDomainDns(domain)) {
    const result = await prisma.restaurantCustomDomain.updateMany({ where, data: { status: "PENDING_DNS", dnsVerifiedAt: null, tlsVerifiedAt: null } });
    return result.count ? { success: true, message: verificationMessages.PENDING_DNS } : conflict;
  }

  if (domain.status === "PENDING_DNS") {
    const changedAt = new Date();
    try {
      const result = await prisma.restaurantCustomDomain.updateMany({ where, data: { status: "PENDING_TLS", dnsVerifiedAt: changedAt, updatedAt: changedAt } });
      if (!result.count) return conflict;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { success: false, message: "مالکیت این دامنه قبلاً برای مجموعهٔ دیگری تأیید شده است." };
      throw error;
    }
    where.updatedAt = changedAt;
  }

  const tls = await verifyRestaurantDomainHttps(domain, target);
  const status = tls ? "ACTIVE" : "PENDING_TLS";
  const now = new Date();
  const result = await prisma.restaurantCustomDomain.updateMany({ where, data: { status, dnsVerifiedAt: now, tlsVerifiedAt: tls ? now : null } });
  return result.count ? { success: true, message: verificationMessages[status] } : conflict;
}

export async function removeRestaurantDomain(slug: string, id: string) {
  const access = await requireRestaurantOwner(slug);
  const result = await prisma.restaurantCustomDomain.deleteMany({ where: { id, restaurantId: access.restaurant.id } });
  return result.count ? { success: true, message: "اتصال دامنه قطع شد. لینک اصلی منو همچنان فعال است." } : { success: false, message: "دامنه پیدا نشد." };
}
