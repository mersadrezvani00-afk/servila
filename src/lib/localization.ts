import { normalizeTimeZone } from "./timezone";

export const DEFAULT_DISPLAY_LOCALE = "fa-IR";
export const DEFAULT_DISPLAY_TIME_ZONE = "Asia/Tehran";
export const DEFAULT_DISPLAY_CALENDAR = "persian";
export const TOMAN_LABEL = "تومان";

export const SUPPORTED_CURRENCIES = [
  { value: "IRR", label: "IRR (ریال)" },
  { value: "TOMAN", label: "TOMAN (تومان)" },
  { value: "USD", label: "USD ($)" },
] as const;

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: "فعال",
  INACTIVE: "غیرفعال",
  DISABLED: "غیرفعال",
  ARCHIVED: "آرشیوشده",
  SUSPENDED: "تعلیق‌شده",
  USER: "کاربر",
  SUPER_ADMIN: "مدیر کل",
  RESTAURANT_OWNER: "مالک رستوران",
  STAFF: "کارمند",
  KITCHEN_STAFF: "آشپزخانه",
  DRAFT: "پیش‌نویس",
  AWAITING_PAYMENT: "در انتظار پرداخت",
  PLACED: "ثبت‌شده",
  NEW: "جدید",
  ACCEPTED: "پذیرفته‌شده",
  REJECTED: "رد شده",
  PREPARING: "در حال آماده‌سازی",
  READY: "آماده",
  SERVED: "سرو شده",
  COMPLETED: "تکمیل‌شده",
  CANCELLED: "لغوشده",
  CANCELED: "لغوشده",
  PENDING: "در انتظار",
  SUCCEEDED: "موفق",
  FAILED: "ناموفق",
  REFUNDED: "برگشت‌خورده",
  TRIALING: "آزمایشی",
  PAST_DUE: "سررسید گذشته",
  EXPIRED: "منقضی",
  MONTHLY: "ماهانه",
  YEARLY: "سالانه",
  MANUAL: "دستی",
  CASH: "نقدی",
  DEPOSIT: "بیعانهٔ مصرف‌شده",
  WALLET: "کیف پول",
  CARD: "کارت",
  DINE_IN: "سرو در محل",
  TAKEAWAY: "بیرون‌بر",
  DELIVERY: "ارسال",
  STRIPE: "Stripe",
  ZARINPAL: "زرین‌پال",
  INFO: "اطلاع‌رسانی",
  WARNING: "هشدار",
  ERROR: "خطا",
  SUCCESS: "موفق",
  CUSTOMER_LOGIN: "کد ورود مشتری",
  LOYALTY_MESSAGE: "پیام باشگاه مشتریان",
};

type DisplayFormatOptions = {
  locale?: string | null;
  timeZone?: string | null;
};

type CurrencyFormatOptions = DisplayFormatOptions & {
  currency?: string | null;
};

const MAX_CACHED_FORMATTERS = 64;
const numberFormatters = new Map<string, Intl.NumberFormat>();
const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>();

function cachedFormatter<T>(cache: Map<string, T>, key: string, create: () => T): T {
  const existing = cache.get(key);
  if (existing) return existing;

  const formatter = create();
  if (cache.size >= MAX_CACHED_FORMATTERS) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, formatter);
  return formatter;
}

// Store only formatting configuration; values and user data are never cached.
function numberFormatter(locale: string, options?: Intl.NumberFormatOptions) {
  return cachedFormatter(numberFormatters, JSON.stringify([locale, options]), () =>
    new Intl.NumberFormat(locale, options),
  );
}

function dateTimeFormatter(locale: string, options: Intl.DateTimeFormatOptions) {
  return cachedFormatter(dateTimeFormatters, JSON.stringify([locale, options]), () =>
    new Intl.DateTimeFormat(locale, options),
  );
}

function displayLocale(locale?: string | null) {
  return locale || DEFAULT_DISPLAY_LOCALE;
}

function displayTimeZone(timeZone?: string | null) {
  return normalizeTimeZone(timeZone || DEFAULT_DISPLAY_TIME_ZONE);
}

export function formatLocalizedNumber(
  value: number,
  options: { locale?: string | null } & Intl.NumberFormatOptions = {},
) {
  const { locale, ...numberOptions } = options;

  const formatter = Object.keys(numberOptions).length === 0
    ? numberFormatter(displayLocale(locale))
    : new Intl.NumberFormat(displayLocale(locale), numberOptions);
  return formatter.format(value);
}

export function formatLocalizedDate(value: Date | string | number, options: DisplayFormatOptions = {}) {
  return dateTimeFormatter(displayLocale(options.locale), {
    calendar: DEFAULT_DISPLAY_CALENDAR,
    dateStyle: "medium",
    timeZone: displayTimeZone(options.timeZone),
  }).format(new Date(value));
}

export function formatLocalizedDateTime(value: Date | string | number, options: DisplayFormatOptions = {}) {
  return dateTimeFormatter(displayLocale(options.locale), {
    calendar: DEFAULT_DISPLAY_CALENDAR,
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: displayTimeZone(options.timeZone),
  }).format(new Date(value));
}

export function formatLocalizedMonth(value: Date | string | number, options: DisplayFormatOptions = {}) {
  return dateTimeFormatter(displayLocale(options.locale), {
    calendar: DEFAULT_DISPLAY_CALENDAR,
    month: "short",
    timeZone: displayTimeZone(options.timeZone),
  }).format(new Date(value));
}

export function getDisplayYearMonth(value: Date | string | number, options: DisplayFormatOptions = {}) {
  const parts = dateTimeFormatter("en-US", {
    calendar: DEFAULT_DISPLAY_CALENDAR,
    month: "2-digit",
    timeZone: displayTimeZone(options.timeZone),
    year: "numeric",
  }).formatToParts(new Date(value));

  return {
    month: Number(parts.find((part) => part.type === "month")?.value ?? "1"),
    year: Number(parts.find((part) => part.type === "year")?.value ?? "1970"),
  };
}

export function formatMoneyFromMinorUnits(amountInMinorUnits: number, options: CurrencyFormatOptions = {}) {
  const currency = (options.currency || "TOMAN").toUpperCase();

  if (currency === "IRR") {
    return `${formatLocalizedNumber(amountInMinorUnits, { locale: options.locale })} ریال`;
  }

  if (currency === "TOMAN") {
    return `${formatLocalizedNumber(amountInMinorUnits, { locale: options.locale })} ${TOMAN_LABEL}`;
  }

  if (currency === "USD") {
    return numberFormatter("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 2,
    }).format(amountInMinorUnits / 100);
  }

  return numberFormatter(displayLocale(options.locale), {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(amountInMinorUnits / 100);
}

export function formatDisplayLabel(value: string | null | undefined) {
  if (!value) return "نامشخص";
  return STATUS_LABELS[value] ?? value;
}

export function formatOrderMoney(amountInMinorUnits: number, options: CurrencyFormatOptions) {
  return options.currency ? formatMoneyFromMinorUnits(amountInMinorUnits, options) : "واحد پول نامشخص";
}

export function formatBooleanLabel(value: boolean) {
  return value ? "بله" : "خیر";
}
