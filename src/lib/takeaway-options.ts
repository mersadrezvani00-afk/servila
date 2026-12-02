import { parseCalendarDate, restaurantCalendar, shiftCalendarDate } from "./restaurant-dates";
import { normalizeTimeZone } from "./timezone";
import { localClock } from "./restaurant-operation-options";

export type TakeawayWindow = { startsAt: string; endsAt: string; timeZone: string };
export type PublicTakeawaySlot = TakeawayWindow & { id: string; remaining: number };

export function takeawayOnClosedDate(window: { startsAt: Date | string; endsAt: Date | string; timeZone: string }, closedDates: readonly string[]) {
  if (!closedDates.length) return false;
  const from = new Date(window.startsAt);
  const last = new Date(new Date(window.endsAt).valueOf() - 1);
  return [from, last].some(instant => closedDates.includes(localClock(instant, window.timeZone).date));
}

const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const minuteOfDay = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export function localTakeawayTimes(date: string, start: string, end: string, prepMinutes: number, timeZone: string) {
  const day = parseCalendarDate(date);
  if (!day || !validTime.test(start) || !validTime.test(end) || start === end) {
    throw new Error("تاریخ، ساعت شروع و ساعت پایان بازه را بررسی کنید.");
  }
  const { instantsAtLocalTime } = restaurantCalendar(timeZone);
  const starts = instantsAtLocalTime(day, minuteOfDay(start));
  const ends = instantsAtLocalTime(end < start ? shiftCalendarDate(day, 1) : day, minuteOfDay(end));
  if (starts.length !== 1 || ends.length !== 1) {
    throw new Error("ساعت شروع یا پایان در این تاریخ به دلیل تغییر ساعت محلی تکرار می‌شود یا وجود ندارد. ساعت دیگری انتخاب کنید.");
  }
  const [startsAt] = starts, [endsAt] = ends;
  return { startsAt, endsAt, kitchenReleaseAt: new Date(startsAt.valueOf() - prepMinutes * 60_000) };
}

export function formatTakeawayWindow(window: TakeawayWindow, locale = "fa-IR") {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: normalizeTimeZone(window.timeZone) })
    .formatRange(new Date(window.startsAt), new Date(window.endsAt));
}
