import "server-only";
import type { Prisma } from "@prisma/client";
import { customerError, tokenDigest } from "./customer-auth";
import { normalizeCustomerPhone } from "./loyalty";
import { prisma } from "./prisma";

// A phone number or reward ID is never authorization to access a customer's account.
export async function verifiedPosCustomer(input: { restaurantId: string; actorUserId: string; phone: string; token: string }, db: Prisma.TransactionClient = prisma) {
  const phone = normalizeCustomerPhone(input.phone);
  if (!phone || !/^[a-f0-9]{64}$/.test(input.token)) throw customerError("برای مشاهدهٔ باشگاه یا مصرف پاداش، موبایل مشتری را با کد پیامکی تأیید کنید.", 401, "CUS_401");
  const grant = await db.customerSession.findFirst({
    where: { restaurantId: input.restaurantId, purpose: "POS", actorUserId: input.actorUserId, tokenHash: tokenDigest(input.token), expiresAt: { gt: new Date() }, customer: { phone, isActive: true, restaurant: { status: "ACTIVE", customerAccountEnabled: true } } },
    select: { customer: { select: { id: true, restaurantId: true, phone: true, name: true, birthday: true, marketingConsent: true } } },
  });
  if (!grant) throw customerError("تأیید موبایل مشتری منقضی شده یا معتبر نیست؛ دوباره کد دریافت کنید.", 401, "CUS_401");
  return grant.customer;
}
