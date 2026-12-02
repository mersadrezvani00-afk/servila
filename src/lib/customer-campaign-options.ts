import { z } from "zod";
import { isoToPersian, persianToISO, shiftISODate, tehranTodayISO } from "./persian-date";

export const CAMPAIGN_KINDS = ["BIRTHDAY", "REWARD_READY", "REWARD_EXPIRING", "REENGAGEMENT"] as const;
export type CampaignKind = typeof CAMPAIGN_KINDS[number];
export const CAMPAIGN_EVENT_KEYS = { BIRTHDAY: "birthday", REWARD_READY: "rewardReady", REWARD_EXPIRING: "rewardExpiring", REENGAGEMENT: "reengagement" } as const;
export const CAMPAIGN_LABELS = { BIRTHDAY: "تولد شمسی", REENGAGEMENT: "دعوت به خرید مجدد", REWARD_READY: "پاداش آمادهٔ دریافت", REWARD_EXPIRING: "یادآوری انقضای پاداش" };
export const CAMPAIGN_STATUS_LABELS: Record<string, string> = { PENDING: "در صف", SENDING: "در حال ارسال", SENT: "ارسال‌شده", SKIPPED: "ارسال نشد", FAILED: "ناموفق", UNKNOWN: "نتیجه نامشخص؛ بدون ارسال مجدد" };
export const CAMPAIGN_REASON_LABELS: Record<string, string> = {
  CONSENT: "رضایت پیامکی لغو شده یا حساب غیرفعال است",
  DISABLED: "کمپین یا عضویت مشتری غیرفعال شده است",
  SMS_DISABLED: "پیامک یا دسترسی پلن در دسترس نیست",
  COUPON: "کد تخفیف حذف، غیرفعال، منقضی یا برای گروه مشتری در دسترس نیست",
  INELIGIBLE: "مشتری دیگر در گروه هدف نیست",
  COOLDOWN: "فاصلهٔ مجاز پیام‌ها رعایت نشده است",
  EXPIRED: "بازهٔ ارسال امروز پایان یافته است",
  UNKNOWN: "پاسخ قطعی سرویس دریافت نشد؛ برای جلوگیری از پیام تکراری دوباره ارسال نمی‌شود",
};

const messageSchema = z.string().trim().min(1).max(160).refine((text) =>
  [...text.matchAll(/\{([^{}]+)\}/g)].every((match) => ["name", "restaurant", "coupon", "reward", "expires"].includes(match[1])), "متغیر پیام معتبر نیست");
const eventSchema = z.object({ enabled: z.boolean().default(false), templateId: z.string().trim().regex(/^\d*$/).max(30).default(""), message: messageSchema, couponId: z.string().cuid().or(z.literal("")).default("") });
export const customerCampaignSettingsSchema = z.object({
  dormantDays: z.number().int().min(7).max(365).default(30),
  dailyLimit: z.number().int().min(1).max(200).default(50),
  monthlyLimit: z.number().int().min(1).max(5000).default(500),
  customerCooldownDays: z.number().int().min(1).max(365).default(30),
  sendTime: z.string().regex(/^(09|1\d|20):[0-5]\d$/).default("10:00"),
  birthdayLeadDays: z.number().int().min(0).max(7).default(0),
  rewardExpiryLeadDays: z.number().int().min(1).max(14).default(3),
  birthday: eventSchema.default({ enabled: false, templateId: "", couponId: "", message: "{name} عزیز، تولدت مبارک! منتظر دیدارت در {restaurant} هستیم." }),
  reengagement: eventSchema.default({ enabled: false, templateId: "", couponId: "", message: "{name} عزیز، دلمان برایت تنگ شده! منتظر دیدارت در {restaurant} هستیم." }),
  rewardReady: eventSchema.default({ enabled: false, templateId: "", couponId: "", message: "{name} عزیز، {reward} در {restaurant} آمادهٔ دریافت است. باشگاه مشتریان منو را ببین." }),
  rewardExpiring: eventSchema.default({ enabled: false, templateId: "", couponId: "", message: "{name} عزیز، اعتبار {reward} در {restaurant} تا {expires} است. شرایط استفاده را در منو ببین." }),
}).superRefine((settings, context) => {
  for (const key of Object.values(CAMPAIGN_EVENT_KEYS)) {
    if (settings[key].enabled && !settings[key].templateId) context.addIssue({ code: z.ZodIssueCode.custom, path: [key, "templateId"], message: "شناسه پترن الزامی است" });
    if (settings[key].message.includes("{coupon}") && !settings[key].couponId) context.addIssue({ code: z.ZodIssueCode.custom, path: [key, "couponId"], message: "کد تخفیف را انتخاب کنید" });
    if (key !== "rewardExpiring" && settings[key].message.includes("{expires}")) context.addIssue({ code: z.ZodIssueCode.custom, path: [key, "message"], message: "تاریخ انقضا فقط برای یادآوری پاداش موجود است" });
    if (!["rewardReady", "rewardExpiring"].includes(key) && settings[key].message.includes("{reward}")) context.addIssue({ code: z.ZodIssueCode.custom, path: [key, "message"], message: "متغیر پاداش فقط برای پیامک پاداش موجود است" });
  }
});
export type CustomerCampaignSettings = z.infer<typeof customerCampaignSettingsSchema>;
export function customerCampaignSettings(value: unknown): CustomerCampaignSettings {
  const parsed = customerCampaignSettingsSchema.safeParse(value);
  // Corrupt/old configuration never silently enables automatic marketing.
  return parsed.success ? parsed.data : customerCampaignSettingsSchema.parse({});
}
export function campaignEvent(settings: CustomerCampaignSettings, kind: CampaignKind) { return settings[CAMPAIGN_EVENT_KEYS[kind]]; }
export function campaignPeriod(now: Date, sendTime = "10:00") {
  const day = tehranTodayISO(now);
  const persian = isoToPersian(day)!;
  return { day, start: new Date(`${day}T00:00:00+03:30`), due: new Date(`${day}T${sendTime}:00+03:30`), end: new Date(`${day}T21:00:00+03:30`), monthStart: new Date(`${persianToISO(persian.year, persian.month, 1)}T00:00:00+03:30`) };
}
export function birthdayCandidates(now: Date, leadDays = 0) {
  const today = tehranTodayISO(now);
  const target = isoToPersian(shiftISODate(today, leadDays))!;
  const maximumYear = isoToPersian(today)!.year;
  const dates: string[] = [];
  for (let year = 1278; year <= maximumYear; year++) {
    const iso = persianToISO(year, target.month, target.day);
    if (iso && iso >= "1900-01-01" && iso <= today) dates.push(iso);
  }
  return { dates, year: target.year };
}
export function campaignDedupeKey(kind: CampaignKind, now: Date, leadDays: number, lastPaidOrderId: string | null, notificationKey?: string) {
  if (kind === "REWARD_READY" || kind === "REWARD_EXPIRING") return notificationKey?.startsWith(kind === "REWARD_READY" ? "reward-ready:" : "reward-expiring:") ? notificationKey : null;
  return kind === "BIRTHDAY" ? `birthday:${birthdayCandidates(now, leadDays).year}` : lastPaidOrderId ? `reengagement:${lastPaidOrderId}` : null;
}
export function renderCampaignMessage(message: string, values: { name: string | null; restaurant: string; coupon: string; reward?: string; expires?: string }) {
  const tokens = { name: values.name?.trim().slice(0, 40) || "مشتری", restaurant: values.restaurant.slice(0, 60), coupon: values.coupon.slice(0, 40), reward: values.reward?.slice(0, 80) || "پاداش", expires: values.expires?.slice(0, 40) || "—" };
  return message.replace(/\{(name|restaurant|coupon|reward|expires)\}/g, (_, key: keyof typeof tokens) => tokens[key]).replace(/[\r\n\t]+/g, " ").slice(0, 320);
}
