import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { customerError } from "./customer-auth";
import { customerLoyaltySettings } from "./customer-account-options";
import { getCustomerOfferEligibility } from "./customer-insights";
import {
  GROUP_OFFER_KEYS, campaignSettingsRecord, customerGroupOfferSettings,
  customerGroupOffersSchema, groupOfferCouponIds, type CustomerGroupOffer,
} from "./customer-group-offer-options";

type DB = Prisma.TransactionClient | typeof prisma;
function validCoupon(c: { kind: string; value: number; minSpendInCents: number; maxDiscountInCents: number | null }) {
  return c.minSpendInCents >= 0 && (c.maxDiscountInCents === null || c.maxDiscountInCents > 0)
    && (c.kind === "FIXED" ? c.value > 0 : c.kind === "PERCENT" && c.value > 0 && c.value <= 100);
}

export async function getCustomerGroupOffers(input: { restaurantId: string; customerId: string; currency: string }, now = new Date(), db: DB = prisma) {
  const restaurant = await db.restaurant.findUnique({ where: { id: input.restaurantId }, select: { currency: true, status: true, customerAccountEnabled: true, loyaltySettings: true, customerCampaignSetting: { select: { settings: true } } } });
  const settings = customerGroupOfferSettings(restaurant?.customerCampaignSetting?.settings);
  const reservedCouponIds = groupOfferCouponIds(settings);
  const offers: CustomerGroupOffer[] = [];
  if (!restaurant || restaurant.currency !== input.currency || restaurant.status !== "ACTIVE" || !restaurant.customerAccountEnabled || !reservedCouponIds.length) return { offers, reservedCouponIds };
  const eligibility = await getCustomerOfferEligibility({ ...input, loyalty: customerLoyaltySettings(restaurant.loyaltySettings, input.currency) }, now, db);
  const eligibleKeys = GROUP_OFFER_KEYS.filter((key) => settings[key].enabled && eligibility[key]);
  const ids = [...new Set(eligibleKeys.map((key) => settings[key].couponId))];
  if (!ids.length) return { offers, reservedCouponIds };
  const [coupons, claimed] = await Promise.all([
    db.customerCoupon.findMany({ where: { restaurantId: input.restaurantId, id: { in: ids }, currency: input.currency, isActive: true, createdAt: { lte: now }, expiresAt: { gt: now } } }),
    db.customerReward.findMany({ where: { restaurantId: input.restaurantId, customerId: input.customerId, sourceKey: { in: ids.map((id) => `coupon:${id}`) } }, select: { couponId: true } }),
  ]);
  const used = new Set(claimed.map((r) => r.couponId));
  for (const id of ids) {
    const coupon = coupons.find((c) => c.id === id);
    if (!coupon || used.has(id) || !validCoupon(coupon)) continue;
    const groups = eligibleKeys.filter((key) => settings[key].couponId === id);
    const entry = settings[groups[0]];
    offers.push({ couponId: id, code: coupon.code, title: entry.title, message: entry.message, groups,
      kind: coupon.kind, value: coupon.value, currency: coupon.currency, minSpendInCents: coupon.minSpendInCents,
      maxDiscountInCents: coupon.maxDiscountInCents, expiresAt: coupon.expiresAt.toISOString() });
  }
  return { offers, reservedCouponIds };
}

// Existing general coupons retain their behavior. Only explicitly reserved
// group offers require current membership in at least one enabled group.
export async function canReceiveCustomerGroupCoupon(input: { restaurantId: string; customerId: string; currency: string; couponId: string }, now = new Date(), db: DB = prisma) {
  const result = await getCustomerGroupOffers(input, now, db);
  return !result.reservedCouponIds.includes(input.couponId) || result.offers.some((offer) => offer.couponId === input.couponId);
}
export async function assertCustomerGroupCoupon(input: { restaurantId: string; customerId: string; currency: string; couponId: string }, db: DB) {
  if (!await canReceiveCustomerGroupCoupon(input, new Date(), db)) {
    throw customerError("این پیشنهاد در حال حاضر برای حساب شما در دسترس نیست.", 403);
  }
}

export async function saveCustomerGroupOffers(input: { restaurantId: string; actorUserId: string; settings: unknown }) {
  if (!input.restaurantId || !input.actorUserId) throw customerError("مجوز ذخیرهٔ پیشنهادها معتبر نیست.", 403);
  const settings = customerGroupOffersSchema.parse(input.settings);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`otp-restaurant:${input.restaurantId}`}))::text`;
    const restaurant = await tx.restaurant.findUniqueOrThrow({ where: { id: input.restaurantId }, select: { currency: true } });
    // Validate even disabled selections: a foreign ID must never be persisted.
    for (const id of groupOfferCouponIds(settings)) {
      const coupon = await tx.customerCoupon.findFirst({ where: { id, restaurantId: input.restaurantId, currency: restaurant.currency, isActive: true, expiresAt: { gt: new Date() } } });
      if (!coupon || !validCoupon(coupon)) throw customerError("کد تخفیف پیشنهاد باید در همین رستوران فعال، معتبر و هم‌واحد باشد.");
    }
    const previous = await tx.customerCampaignSetting.findUnique({ where: { restaurantId: input.restaurantId }, select: { settings: true } });
    const merged = { ...campaignSettingsRecord(previous?.settings), groupOffers: settings } as Prisma.InputJsonObject;
    await tx.customerCampaignSetting.upsert({ where: { restaurantId: input.restaurantId }, create: { restaurantId: input.restaurantId, enabled: false, settings: merged }, update: { settings: merged } });
    await tx.auditLog.create({ data: { restaurantId: input.restaurantId, actorUserId: input.actorUserId, action: "customer.group_offers_updated", entityType: "CustomerCampaignSetting", entityId: input.restaurantId, metadata: { enabledGroups: GROUP_OFFER_KEYS.filter((key) => settings[key].enabled) } } });
  });
}
