import { normalizeTimeZone } from "./timezone";

export type CalendarDate = { year: number; month: number; day: number };
const dayMilliseconds = 86_400_000;

export function utcCalendarDate({ year, month, day }: CalendarDate) {
  const result = new Date(0);
  result.setUTCFullYear(year, month - 1, day);
  return result;
}

function utcParts(date: Date): CalendarDate {
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

export function shiftCalendarDate(date: CalendarDate, days: number) {
  return utcParts(new Date(utcCalendarDate(date).valueOf() + days * dayMilliseconds));
}

export function calendarDateKey({ year, month, day }: CalendarDate) {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseCalendarDate(value?: string | null): CalendarDate | null {
  const text = value?.trim();
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const [year, month, day] = text.split("-").map(Number);
  const candidate = { year, month, day };
  return year > 0 && calendarDateKey(utcParts(utcCalendarDate(candidate))) === text ? candidate : null;
}

export function restaurantCalendar(timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-US-u-ca-gregory", {
    timeZone: normalizeTimeZone(timeZone || "UTC"), year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hourCycle: "h23", minute: "2-digit", second: "2-digit",
  });
  function clock(instant: Date | number) {
    const parts = formatter.formatToParts(instant);
    const number = (name: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === name)!.value);
    return { year: number("year"), month: number("month"), day: number("day"), hour: number("hour"), minute: number("minute"), second: number("second") };
  }
  function dateAt(instant: Date | number): CalendarDate {
    const { year, month, day } = clock(instant);
    return { year, month, day };
  }
  function wallTimeAt(instant: number) {
    const local = clock(instant);
    return utcCalendarDate(local).valueOf() + (local.hour * 3600 + local.minute * 60 + local.second) * 1000;
  }
  function instantsAtLocalTime(date: CalendarDate, minute: number) {
    const nominal = utcCalendarDate(date).valueOf() + minute * 60_000;
    // Sample both offsets around a possible daylight saving transition.
    const nearby = [nominal - 2 * dayMilliseconds, nominal, nominal + 2 * dayMilliseconds];
    const candidates = new Set(nearby.map(instant => nominal + instant - wallTimeAt(instant)));
    return [...candidates].filter(instant => wallTimeAt(instant) === nominal).sort((a, b) => a - b).map(instant => new Date(instant));
  }
  function startOfDay(date: CalendarDate) {
    const nominal = utcCalendarDate(date).valueOf();
    let before = nominal - dayMilliseconds * 2, after = nominal + dayMilliseconds * 2;
    const candidates = [before, after].map(instant => nominal + instant - wallTimeAt(instant));
    const midnight = candidates.filter(instant => wallTimeAt(instant) === nominal);
    if (midnight.length) return new Date(Math.min(...midnight));

    // A shift at midnight can skip the usual wall-clock start of a day.
    while (after - before > 1) {
      const middle = Math.floor((before + after) / 2);
      if (utcCalendarDate(dateAt(middle)).valueOf() < nominal) before = middle;
      else after = middle;
    }
    return new Date(after);
  }
  return { dateAt, startOfDay, instantsAtLocalTime };
}

export function restaurantDateRange(dateFrom: string | null | undefined, dateTo: string | null | undefined, timeZone: string) {
  const first = parseCalendarDate(dateFrom), last = parseCalendarDate(dateTo);
  if (!first && !last) return undefined;
  const { startOfDay } = restaurantCalendar(timeZone);
  return { ...(first ? { gte: startOfDay(first) } : {}), ...(last ? { lt: startOfDay(shiftCalendarDate(last, 1)) } : {}) };
}
