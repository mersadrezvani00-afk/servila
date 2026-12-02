import { z } from "zod";
import { validBirthday } from "./customer-account-options";
import { formatMoneyFromMinorUnits, formatLocalizedDateTime, formatLocalizedNumber } from "./localization";

export type CustomerReportFormat = { currency: string; locale: string; timezone: string };
export function customerReportFormatters(format: CustomerReportFormat) {
  return {
    money: (value: number | bigint) => formatMoneyFromMinorUnits(Number(value), { currency: format.currency, locale: format.locale }),
    // TOMAN is a display currency, not an Intl currency code. Never pass it
    // into the general number formatter (which forwards Intl options).
    number: (value: number | bigint) => formatLocalizedNumber(Number(value), { locale: format.locale }),
    date: (value: Date | null) => value ? formatLocalizedDateTime(value, { locale: format.locale, timeZone: format.timezone }) : "هنوز خرید نکرده",
  };
}

export const CUSTOMER_SEGMENTS = [
  { key: "all", label: "همهٔ اعضا" },
  { key: "new", label: "عضویت در ۷ روز اخیر" },
  { key: "dormant", label: "بیش از ۳۰ روز بدون خرید" },
  { key: "vip", label: "مشتریان ویژه" },
  { key: "unused", label: "پاداش استفاده‌نشده" },
  { key: "consented", label: "دارای رضایت پیامکی" },
  { key: "inactive", label: "حساب غیرفعال" },
] as const;
export type CustomerSegment = typeof CUSTOMER_SEGMENTS[number]["key"];
export function customerSegment(value?: string): CustomerSegment {
  return CUSTOMER_SEGMENTS.some((segment) => segment.key === value) ? value as CustomerSegment : "all";
}
export function customerSearch(value = "") {
  return value.trim().slice(0, 80).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}
export const customerProfileSchema = z.object({
  id: z.string().cuid(),
  name: z.string().trim().max(80),
  notes: z.string().trim().max(1000),
  birthday: z.string().max(10).refine((value) => !value || validBirthday(value), "تاریخ تولد معتبر نیست"),
  tags: z.string().trim().max(200).transform((value) => [...new Set(value.split(/[,،]/).map((tag) => tag.trim()).filter(Boolean))])
    .refine((tags) => tags.length <= 10 && tags.every((tag) => tag.length <= 32), "حداکثر ۱۰ برچسب، هرکدام تا ۳۲ نویسه وارد کنید"),
  isActive: z.boolean(),
});
export type CustomerProfileInput = z.infer<typeof customerProfileSchema>;
