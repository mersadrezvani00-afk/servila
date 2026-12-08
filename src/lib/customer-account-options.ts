import { z } from "zod";
import { parseISODate, tehranTodayISO } from "@/lib/persian-date";

export const loyaltySettingsSchema = z.object({
  enabled: z.boolean().default(false),
  accrualMode: z.enum(["SPEND", "VISIT"]).default("SPEND"),
  minVisitSpend: z.number().int().min(0).max(1_000_000_000).default(0),
  pointsUnit: z.number().int().min(1).max(1_000_000_000).default(10_000),
  rewardPoints: z.number().int().min(1).max(1_000_000).default(100),
  rewardAmount: z.number().int().min(1).max(1_000_000_000).default(50_000),
  rewardKind: z.enum(["FIXED", "PERCENT", "FREE_ITEM"]).default("FIXED"),
  rewardMenuItemId: z.union([z.literal(""), z.string().cuid()]).default(""),
  rewardPercent: z.number().int().min(1).max(100).default(10),
  rewardMaxDiscount: z.number().int().min(0).max(1_000_000_000).default(0),
  minSpend: z.number().int().min(0).max(1_000_000_000).default(100_000),
  rewardDays: z.number().int().min(1).max(365).default(30),
  regularOrders: z.number().int().min(1).max(1000).default(2),
  loyalOrders: z.number().int().min(2).max(1000).default(5),
  vipOrders: z.number().int().min(3).max(1000).default(10),
  birthdayAmount: z.number().int().min(0).max(1_000_000_000).default(0),
  messageTemplateId: z.string().regex(/^\d*$/).max(30).default(""),
}).superRefine((value, ctx) => {
  if (value.rewardKind === "PERCENT" && value.rewardMaxDiscount <= 0) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["rewardMaxDiscount"], message: "برای پاداش درصدی سقف تخفیف را مشخص کنید." });
  if (value.rewardKind === "FREE_ITEM" && !value.rewardMenuItemId) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["rewardMenuItemId"], message: "آیتم هدیه را انتخاب کنید." });
});

export type CustomerLoyaltySettings = z.infer<typeof loyaltySettingsSchema>;
export function customerLoyaltySettings(value: unknown, currency = "TOMAN") {
  const unit = currency === "IRR" ? 100_000 : currency === "USD" ? 1_000 : 10_000;
  const parsed = loyaltySettingsSchema.safeParse({ pointsUnit: unit, ...(typeof value === "object" && value !== null && !Array.isArray(value) ? value : {}) });
  return parsed.success ? parsed.data : loyaltySettingsSchema.parse({ pointsUnit: currency === "IRR" ? 100_000 : currency === "USD" ? 1_000 : 10_000 });
}

export function customerTier(count: number, settings: CustomerLoyaltySettings) {
  return count >= settings.vipOrders ? "ویژه" : count >= settings.loyalOrders ? "وفادار" : count >= settings.regularOrders ? "بازگشتی" : "جدید";
}

export type RewardPricingLine = { menuItemId: string; quantity: number; unitPriceInCents: number; basePriceInCents: number };
export type DiscountReward = { kind: string; value: number; minSpendInCents: number; maxDiscountInCents: number | null; freeItemId?: string | null };

export function rewardDiscount(reward: DiscountReward, subtotal: number, lines: readonly RewardPricingLine[] = []) {
  if (!Number.isSafeInteger(subtotal) || subtotal <= 0 || !Number.isSafeInteger(reward.minSpendInCents) || reward.minSpendInCents < 0 || subtotal < reward.minSpendInCents) return 0;
  const cap = reward.maxDiscountInCents;
  if (cap !== null && (!Number.isSafeInteger(cap) || cap <= 0)) return 0;
  let amount: number;
  if (reward.kind === "FREE_ITEM") {
    // Exactly one base-price unit; sizes/add-ons and extra quantities remain payable.
    if (!reward.freeItemId || !lines.length || lines.some((line) => !Number.isSafeInteger(line.quantity) || line.quantity < 1 || !Number.isSafeInteger(line.basePriceInCents) || line.basePriceInCents < 0 || !Number.isSafeInteger(line.unitPriceInCents) || line.unitPriceInCents < line.basePriceInCents)) return 0;
    const sum = lines.reduce((total, line) => total + line.unitPriceInCents * line.quantity, 0);
    if (!Number.isSafeInteger(sum) || sum !== subtotal) return 0;
    amount = Math.max(0, ...lines.filter((line) => line.menuItemId === reward.freeItemId).map((line) => line.basePriceInCents));
  } else {
    if (!Number.isSafeInteger(reward.value) || reward.value <= 0) return 0;
    if (reward.kind === "PERCENT" && reward.value <= 100) amount = Math.floor(subtotal * reward.value / 100);
    else if (reward.kind === "FIXED") amount = reward.value;
    else return 0;
  }
  // Zero balance is settled by the loyalty layer, never sent to a payment gateway.
  return Math.max(0, Math.min(amount, cap ?? amount, subtotal));
}

export function rewardDescription(reward: DiscountReward & { freeItemNameSnapshot?: string | null }, money: (amount: number) => string) {
  const benefit = reward.kind === "FREE_ITEM" ? `قیمت پایهٔ یک عدد ${reward.freeItemNameSnapshot || "آیتم هدیه"}؛ سایز و افزودنی‌ها جدا` : reward.kind === "PERCENT" ? `${reward.value.toLocaleString("fa-IR")}٪ تخفیف` : `${money(reward.value)} تخفیف`;
  return `${benefit}${reward.maxDiscountInCents ? ` · تا سقف ${money(reward.maxDiscountInCents)}` : ""}`;
}

export function validBirthday(value: string, now = new Date()) {
  const date = parseISODate(value);
  return Boolean(date && value <= tehranTodayISO(now) && date.getUTCFullYear() >= 1900);
}

export type CustomerAccountData = {
  currentWalletBalance?: number;
  customer: { id: string; name: string | null; phone: string; birthday: string | null; marketingConsent: boolean } | null;
  addresses: { id: string; title: string; address: string; isDefault: boolean }[];
  rewards: { id: string; title: string; kind: string; value: number; currency: string; minSpendInCents: number; maxDiscountInCents: number | null; freeItemId?: string | null; freeItemNameSnapshot?: string | null; expiresAt: string; status: string }[];
  rewardItem?: { id: string; name: string; priceInCents: number } | null;
  points: number;
  earnedPoints: number;
  tier: string;
  paidOrders: number;
  totalPaid: number;
  settings: CustomerLoyaltySettings;
  coupons: { id: string; title: string; code: string }[];
  groupOffers?: import("./customer-group-offer-options").CustomerGroupOffer[];
  history: { id: string; points: number; description: string; createdAt: string }[];
  rewardHistory?: { id: string; rewardId: string; title: string; eventType: string; status: string; orderId: string | null; createdAt: string }[];
};
