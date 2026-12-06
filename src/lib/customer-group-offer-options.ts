import { z } from "zod";

export const GROUP_OFFER_KEYS = ["new", "dormant", "vip", "unused"] as const;
export type CustomerOfferGroup = typeof GROUP_OFFER_KEYS[number];
export const GROUP_OFFER_LABELS: Record<CustomerOfferGroup, string> = {
  new: "مشتریان جدید", dormant: "بیش از ۳۰ روز بدون خرید", vip: "مشتریان ویژه", unused: "دارای پاداش استفاده‌نشده",
};
const offerSchema = z.object({
  enabled: z.boolean().default(false),
  title: z.string().trim().max(80).default(""),
  message: z.string().trim().max(240).default(""),
  couponId: z.string().cuid().or(z.literal("")).default(""),
}).superRefine((value, ctx) => {
  if (value.enabled && (!value.title || !value.couponId)) ctx.addIssue({ code: "custom", message: "عنوان و کد تخفیف پیشنهاد فعال الزامی است" });
});
export const customerGroupOffersSchema = z.object({
  new: offerSchema.prefault({}), dormant: offerSchema.prefault({}),
  vip: offerSchema.prefault({}), unused: offerSchema.prefault({}),
});
export type CustomerGroupOfferSettings = z.infer<typeof customerGroupOffersSchema>;

export function campaignSettingsRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? { ...value as Record<string, unknown> } : {};
}

// Each damaged entry fails closed independently. Retain a valid coupon ID so
// corruption cannot accidentally publish a restricted coupon to every member.
export function customerGroupOfferSettings(settings: unknown): CustomerGroupOfferSettings {
  const raw = campaignSettingsRecord(campaignSettingsRecord(settings).groupOffers);
  return Object.fromEntries(GROUP_OFFER_KEYS.map((key) => {
    const result = offerSchema.safeParse(raw[key] ?? {});
    if (result.success) return [key, result.data];
    const id = z.string().cuid().safeParse(campaignSettingsRecord(raw[key]).couponId);
    return [key, { enabled: false, title: "", message: "", couponId: id.success ? id.data : "" }];
  })) as CustomerGroupOfferSettings;
}
export function groupOfferCouponIds(settings: CustomerGroupOfferSettings) {
  return [...new Set(GROUP_OFFER_KEYS.map((key) => settings[key].couponId).filter(Boolean))];
}
export type CustomerGroupOffer = {
  couponId: string; code: string; title: string; message: string; groups: CustomerOfferGroup[];
  kind: string; value: number; currency: string; minSpendInCents: number; maxDiscountInCents: number | null; expiresAt: string;
};
