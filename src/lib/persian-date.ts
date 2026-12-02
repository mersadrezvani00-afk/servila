// Date-only form values remain Gregorian ISO strings. Intl is the single
// calendar engine for both conversion and display (no timezone-dependent math).
export const PERSIAN_MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"] as const;
export const PERSIAN_WEEKDAYS = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"] as const;
export type PersianDate = { year: number; month: number; day: number };
const DAY = 86_400_000;
const partsFormatter = new Intl.DateTimeFormat("en-US", { calendar: "persian", numberingSystem: "latn", timeZone: "UTC", year: "numeric", month: "numeric", day: "numeric" });
const todayFormatter = new Intl.DateTimeFormat("en-US", { calendar: "gregory", numberingSystem: "latn", timeZone: "Asia/Tehran", year: "numeric", month: "2-digit", day: "2-digit" });

export function persianDigits(value: string | number) {
  return String(value).replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
}

export function parseISODate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export function isoToPersian(value: string): PersianDate | null {
  const date = parseISODate(value);
  if (!date) return null;
  return persianParts(date);
}

function persianParts(date: Date): PersianDate {
  const parts = partsFormatter.formatToParts(date);
  const part = (key: string) => Number(parts.find((entry) => entry.type === key)?.value);
  return { year: part("year"), month: part("month"), day: part("day") };
}

function dateKey({ year, month, day }: PersianDate) {
  return year * 10000 + month * 100 + day;
}

export function persianToISO(year: number, month: number, day: number): string | null {
  if (![year, month, day].every(Number.isInteger) || year < 1 || year > 3000 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const target = dateKey({ year, month, day });
  let low = Math.floor(Date.UTC(year + 621, 0, 1) / DAY);
  let high = Math.floor(Date.UTC(year + 622, 3, 1) / DAY);
  // Find the first Gregorian day with this Persian calendar date; comparing
  // the result rejects invalid Esfand dates rather than rolling them forward.
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (dateKey(persianParts(new Date(middle * DAY))) < target) low = middle + 1;
    else high = middle;
  }
  const date = new Date(low * DAY);
  return dateKey(persianParts(date)) === target ? date.toISOString().slice(0, 10) : null;
}

export function persianMonthLength(year: number, month: number) {
  const first = persianToISO(year, month, 1);
  const next = persianToISO(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1);
  if (!first || !next) throw new RangeError("Invalid Persian month");
  return (parseISODate(next)!.valueOf() - parseISODate(first)!.valueOf()) / DAY;
}

export function shiftISODate(value: string, days: number) {
  const date = parseISODate(value);
  return date ? new Date(date.valueOf() + days * DAY).toISOString().slice(0, 10) : "";
}

export function shiftPersianMonth(date: PersianDate, amount: number): PersianDate {
  const total = date.year * 12 + date.month - 1 + amount;
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12 + 1;
  return { year, month, day: Math.min(date.day, persianMonthLength(year, month)) };
}

export function persianCalendarDays(year: number, month: number) {
  const first = persianToISO(year, month, 1);
  if (!first) return [];
  const offset = (parseISODate(first)!.getUTCDay() + 1) % 7;
  return Array.from({ length: 42 }, (_, index) => {
    const iso = shiftISODate(first, index - offset);
    return { iso, ...isoToPersian(iso)! };
  });
}

export function formatPersianInputDate(value: string) {
  const date = isoToPersian(value);
  return date ? persianDigits(`${String(date.year).padStart(4, "0")}/${String(date.month).padStart(2, "0")}/${String(date.day).padStart(2, "0")}`) : "";
}

export function parsePersianInputDate(value: string) {
  const normalized = value.trim().replace(/[\u200e\u200f]/g, "")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
  if (!normalized) return "";
  const match = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(normalized);
  return match ? persianToISO(Number(match[1]), Number(match[2]), Number(match[3])) : null;
}

export function tehranTodayISO(now = new Date()) {
  const parts = todayFormatter.formatToParts(now);
  const part = (key: string) => parts.find((entry) => entry.type === key)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function isPersianBirthday(birthday: string | null, now = new Date()) {
  const born = birthday ? isoToPersian(birthday) : null;
  const today = isoToPersian(tehranTodayISO(now))!;
  return Boolean(born && born.month === today.month && born.day === today.day);
}
