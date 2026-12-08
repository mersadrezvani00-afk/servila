import { z } from "zod";
import { normalizeTimeZone } from "./timezone";
import { deliveryPolygonSchema, deliveryZoneAt, type GeoPoint } from "./delivery-geo";
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const windowSchema = z.object({ days: z.array(z.number().int().min(0).max(6)).min(1).max(7), start: time, end: time }).strict().refine(value => value.start !== value.end, "شروع و پایان نباید برابر باشند.");
export const restaurantOperationsSchema = z.object({
  hoursEnabled: z.boolean(), weekly: z.array(windowSchema).max(28), closedDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => { const d = new Date(`${value}T12:00:00Z`); return !Number.isNaN(d.valueOf()) && d.toISOString().startsWith(value); })).max(100),
  pausedUntil: z.string().datetime().nullable(), pauseReason: z.string().trim().max(160), maxActiveOrders: z.number().int().min(1).max(1000).nullable(),
  itemWindows: z.array(z.object({ itemId: z.string().cuid(), windows: z.array(windowSchema).min(1).max(14) }).strict()).max(500),
  menuWindows: z.array(windowSchema).max(28),
  deliveryZones: z.array(z.object({ id: z.guid(), name: z.string().trim().min(1).max(80), feeInCents: z.number().int().min(0).max(100_000_000), minOrderInCents: z.number().int().min(0).max(100_000_000), etaMinutes: z.number().int().min(5).max(240), postalPrefixes: z.array(z.string().regex(/^\d{2,10}$/)).max(30), enabled: z.boolean(), polygon: deliveryPolygonSchema.optional(), priority: z.number().int().min(0).max(100).optional() }).strict()).max(30),
}).strict().superRefine((settings, ctx) => {
  if (new Set(settings.itemWindows.map(row => row.itemId)).size !== settings.itemWindows.length || new Set(settings.deliveryZones.map(row => row.id)).size !== settings.deliveryZones.length) ctx.addIssue({ code: "custom", message: "آیتم یا محدودهٔ تکراری مجاز نیست." });
});
export type RestaurantOperations = z.infer<typeof restaurantOperationsSchema>;
export function postalPrefixesFromText(value: string) {
  return value.replace(/[۰-۹٠-٩]/g, digit => String("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩".indexOf(digit) % 10)).split(/[,،\s]+/).filter(Boolean);
}
export const defaultRestaurantOperations = (): RestaurantOperations => ({ hoursEnabled: false, weekly: [], closedDates: [], pausedUntil: null, pauseReason: "", maxActiveOrders: null, itemWindows: [], menuWindows: [], deliveryZones: [] });
export function restaurantOperations(value: unknown): RestaurantOperations { return value == null ? defaultRestaurantOperations() : restaurantOperationsSchema.parse(value); }
export function localClock(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: normalizeTimeZone(timeZone), calendar: "gregory", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (key: string) => parts.find(part => part.type === key)!.value;
  return { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")), minute: Number(get("hour")) * 60 + Number(get("minute")), date: `${get("year")}-${get("month")}-${get("day")}` };
}
type Window = RestaurantOperations["weekly"][number];
const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
export function withinHours(windows: Window[], now: Date, timeZone: string) {
  const clock = localClock(now, timeZone);
  return windows.some(window => { const start = minutes(window.start), end = minutes(window.end); return start < end ? window.days.includes(clock.day) && clock.minute >= start && clock.minute < end : (window.days.includes(clock.day) && clock.minute >= start) || (window.days.includes((clock.day + 6) % 7) && clock.minute < end); });
}
export function orderingAvailability(settings: RestaurantOperations, timeZone: string, now = new Date()) {
  if (settings.pausedUntil && new Date(settings.pausedUntil) > now) return { available: false, reason: settings.pauseReason || "سفارش‌گیری موقتاً متوقف است؛ کمی بعد دوباره مراجعه کنید." };
  if (settings.closedDates.includes(localClock(now, timeZone).date)) return { available: false, reason: "امروز رستوران سفارش نمی‌پذیرد." };
  if (settings.hoursEnabled && !withinHours(settings.weekly, now, timeZone)) return { available: false, reason: "اکنون خارج از ساعات سفارش‌گیری رستوران است." };
  if (settings.menuWindows.length && !withinHours(settings.menuWindows, now, timeZone)) return { available: false, reason: "این منو در این ساعت قابل سفارش نیست." };
  return { available: true, reason: "" };
}
export function itemAvailableAt(settings: RestaurantOperations, itemId: string, timeZone: string, now = new Date()) {
  const item = settings.itemWindows.find(row => row.itemId === itemId);
  return !item || withinHours(item.windows, now, timeZone);
}
export function quoteDelivery(settings: RestaurantOperations, input: { fulfillmentType: string; zoneId?: string; postalCode?: string; point?: GeoPoint; subtotal: number; discount: number }) {
  if (input.fulfillmentType !== "DELIVERY") return { fee: 0, snapshot: undefined };
  if (!settings.deliveryZones.length) return { fee: 0, snapshot: undefined }; // Unconfigured restaurants retain their existing delivery flow.
  const zone = deliveryZoneAt(settings.deliveryZones, input.point, input.zoneId);
  if (!zone) throw new Error("محدودهٔ ارسال را انتخاب کنید؛ ارسال خارج از محدوده‌های فعال ممکن نیست.");
  if (zone.postalPrefixes.length && (!/^\d{10}$/.test(input.postalCode ?? "") || !zone.postalPrefixes.some(prefix => input.postalCode!.startsWith(prefix)))) throw new Error("کد پستی با محدودهٔ ارسال انتخاب‌شده مطابقت ندارد.");
  if (input.subtotal - input.discount < zone.minOrderInCents) throw new Error("مبلغ خرید پس از تخفیف از حداقل سفارش این محدوده کمتر است.");
  return { fee: zone.feeInCents, snapshot: { id: zone.id, name: zone.name, etaMinutes: zone.etaMinutes, postalCode: input.postalCode ?? "", feeInCents: zone.feeInCents, ...(zone.polygon && input.point ? { point: input.point } : {}) } };
}
