import { DEFAULT_DISPLAY_CALENDAR, DEFAULT_DISPLAY_LOCALE, DEFAULT_DISPLAY_TIME_ZONE, formatLocalizedDateTime, formatLocalizedNumber } from "@/lib/localization";
import { isoToPersian, PERSIAN_MONTHS } from "@/lib/persian-date";
import { calendarDateKey, restaurantCalendar, shiftCalendarDate, utcCalendarDate } from "@/lib/restaurant-dates";
import { normalizeTimeZone } from "@/lib/timezone";

export type RevenueEvent = { amountInCents: number; currency: string; createdAt: Date; paidAt: Date | null };
export type DashboardSeries = {
  days: { key: string; label: string; date: string }[];
  currencies: { currency: string; values: number[] }[];
};

const rangeDays = 28;

export function dashboardCalendar(clock: Date, zone = DEFAULT_DISPLAY_TIME_ZONE, locale = DEFAULT_DISPLAY_LOCALE) {
  const timeZone = normalizeTimeZone(zone) || DEFAULT_DISPLAY_TIME_ZONE;
  const calendar = restaurantCalendar(timeZone);
  const today = calendar.dateAt(clock);
  const yesterday = shiftCalendarDate(today, -1);
  const todayKey = calendarDateKey(today);
  const persian = isoToPersian(todayKey)!;
  const start = calendar.startOfDay(shiftCalendarDate(today, 1 - rangeDays));
  const monthStart = calendar.startOfDay(shiftCalendarDate(today, 1 - persian.day));
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
  const shortDate = new Intl.DateTimeFormat(locale, { calendar: DEFAULT_DISPLAY_CALENDAR, day: "numeric", month: "short", timeZone: "UTC" });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone });
  const monthName = PERSIAN_MONTHS[persian.month - 1];
  const label = locale.startsWith("fa") ? [
    weekday.format(utcCalendarDate(today)),
    formatLocalizedNumber(persian.day, { locale }),
    monthName,
    formatLocalizedNumber(persian.year, { locale, useGrouping: false }),
  ].join(" ") : new Intl.DateTimeFormat(locale, { calendar: DEFAULT_DISPLAY_CALENDAR, dateStyle: "full", timeZone }).format(clock);
  const days = Array.from({ length: rangeDays }, (_, index) => {
    const parts = shiftCalendarDate(today, index + 1 - rangeDays);
    const day = utcCalendarDate(parts);
    return { key: calendarDateKey(parts), label: weekday.format(day), date: shortDate.format(day) };
  });

  return {
    calendar, days, start, monthStart, todayKey, monthName,
    todayStart: calendar.startOfDay(today),
    yesterdayStart: calendar.startOfDay(yesterday),
    end: new Date(clock.getTime() + 1),
    label,
    dateTime: (date: Date) => {
      const key = calendarDateKey(calendar.dateAt(date));
      if (key === todayKey) return "امروز، " + time.format(date);
      if (key === calendarDateKey(yesterday)) return "دیروز، " + time.format(date);
      return formatLocalizedDateTime(date, { locale, timeZone });
    },
  };
}

export function amountByCurrency(events: RevenueEvent[], start: Date, end: Date) {
  const totals = new Map<string, number>();
  for (const { currency, amountInCents, paidAt, createdAt } of events) {
    const date = paidAt ?? createdAt;
    if (date >= start && date < end) totals.set(currency, (totals.get(currency) ?? 0) + amountInCents);
  }
  return totals;
}

export function dashboardRevenueSeries(events: RevenueEvent[], window: ReturnType<typeof dashboardCalendar>, preferred: string): DashboardSeries {
  const indexes = new Map(window.days.map(({ key }, index) => [key, index]));
  const daily = new Map<string, number[]>([[preferred, Array<number>(window.days.length).fill(0)]]);
  for (const { currency, amountInCents, paidAt, createdAt } of events) {
    const date = paidAt ?? createdAt;
    if (date < window.start || date >= window.end) continue;
    const day = indexes.get(calendarDateKey(window.calendar.dateAt(date)));
    if (day === undefined) continue;
    const values = daily.get(currency) ?? Array<number>(window.days.length).fill(0);
    values[day] += amountInCents;
    daily.set(currency, values);
  }

  return { days: window.days, currencies: [...daily.entries()].map(([currency, values]) => ({ currency, values })) };
}

export function dashboardCurrency(currency: string, referenceAmount = 0) {
  if (currency === "TOMAN" || currency === "IRR") {
    const name = currency === "TOMAN" ? "تومان" : "ریال";
    return Math.abs(referenceAmount) >= 1_000_000 ? { unit: "میلیون " + name, divisor: 1_000_000 } : { unit: name, divisor: 1 };
  }
  return { unit: currency === "USD" ? "دلار" : currency, divisor: 100 };
}

export function dashboardMoney(amount: number, currency: string, locale?: string) {
  const { unit, divisor } = dashboardCurrency(currency, amount);
  return { value: formatLocalizedNumber(amount / divisor, { locale, maximumFractionDigits: 2 }), unit };
}

export function primaryDashboardMoney(totals: Map<string, number>, preferred: string, locale?: string) {
  const currency = totals.has(preferred) || totals.size === 0 ? preferred : totals.keys().next().value!;
  const main = dashboardMoney(totals.get(currency) ?? 0, currency, locale);
  const otherAmounts = [...totals].filter(([key]) => key !== currency).map(([key, amount]) => {
    const { value, unit } = dashboardMoney(amount, key, locale);
    return value + " " + unit;
  });
  return { ...main, currency, otherAmounts };
}
