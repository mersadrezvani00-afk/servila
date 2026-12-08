import "server-only";

import { Prisma } from "@prisma/client";
import { z } from "zod";
import { isCheckoutPhone, toLatinDigits } from "./mobile-phone";
import { parseISODate } from "./persian-date";
import { prisma } from "./prisma";
import { publicMenuEnabled, publicMenuGate, publicRestaurantWhere } from "./public-menu-access";
import { localClock, restaurantOperations, withinHours } from "./restaurant-operation-options";

const minute = 60_000;
const maxAdvance = 60 * 24 * 60 * minute;
export const reservationSettingsSchema = z.object({
  enabled: z.boolean(), duration: z.number().int().min(15).max(240), gap: z.number().int().min(0).max(120),
  deposit: z.number().int().min(0).max(100_000_000), cancelHours: z.number().int().min(0).max(168),
  closedDates: z.array(z.string().refine(date => Boolean(parseISODate(date)))).max(100),
});
export type ReservationSettings = z.infer<typeof reservationSettingsSchema>;
export const reservationSettings = (value: unknown): ReservationSettings => reservationSettingsSchema.safeParse(value).data ?? {
  enabled: false, duration: 90, gap: 15, deposit: 0, cancelHours: 2, closedDates: [],
};

export const bookingParty = z.coerce.number().int().min(1).max(100);
export const bookingGuest = z.object({
  name: z.string().trim().min(2).max(80), phone: z.string().trim().max(25).refine(isCheckoutPhone).transform(toLatinDigits),
  party: bookingParty,
});

export function reservationPath(slug: string, id?: string) {
  return `/m/${encodeURIComponent(slug)}/reservations${id ? `/${encodeURIComponent(id)}` : ""}`;
}

export function reservationInstant(date: string, time: string, timezone: string) {
  if (!parseISODate(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const target = Date.parse(`${date}T${time}:00Z`);
  const targetMinute = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  let instant = target;
  for (let attempt = 0; attempt < 4; attempt++) {
    const clock = localClock(new Date(instant), timezone);
    if (clock.date === date && clock.minute === targetMinute) return new Date(instant);
    const displayed = Date.parse(`${clock.date}T00:00:00Z`) + clock.minute * minute;
    instant += target - displayed;
  }
  return null;
}

export async function publicReservationRestaurant(slug: string, db: Prisma.TransactionClient = prisma) {
  const [platform, restaurant] = await Promise.all([
    db.platformSetting.findUnique({ where: { key: "platform" }, select: publicMenuGate }),
    db.restaurant.findFirst({ where: publicRestaurantWhere(slug), select: {
      id: true, slug: true, name: true, timezone: true, locale: true, currency: true, operationsSettings: true, reservationSettings: true,
    } }),
  ]);
  return publicMenuEnabled(platform) ? restaurant : null;
}

type BookingRestaurant = NonNullable<Awaited<ReturnType<typeof publicReservationRestaurant>>>;
export class ReservationError extends Error {}

export function tableReservationWindow(restaurant: BookingRestaurant, startsAt: Date, now = new Date()) {
  const settings = reservationSettings(restaurant.reservationSettings);
  const operations = restaurantOperations(restaurant.operationsSettings);
  if (!settings.enabled || +startsAt < +now + 10 * minute || +startsAt > +now + maxAdvance) return null;
  const endsAt = new Date(+startsAt + settings.duration * minute);
  for (let time = +startsAt; time < +endsAt; time += minute) {
    const date = new Date(time);
    const local = localClock(date, restaurant.timezone);
    if (settings.closedDates.includes(local.date) || operations.closedDates.includes(local.date) ||
        (operations.hoursEnabled && !withinHours(operations.weekly, date, restaurant.timezone))) return null;
  }
  return { startsAt, endsAt, blocksUntil: new Date(+endsAt + settings.gap * minute) };
}

const occupying = (now: Date): Prisma.ReservationWhereInput => ({ OR: [
  { status: { in: ["CONFIRMED", "CHECKED_IN"] } }, { status: "HELD", holdUntil: { gt: now } },
] });

export function availableReservationTables(db: Prisma.TransactionClient, restaurantId: string, party: number, window: { startsAt: Date; blocksUntil: Date }, now: Date) {
  return db.table.findMany({ where: { restaurantId, status: "ACTIVE", capacity: { gte: party }, reservations: {
    none: { ...occupying(now), startsAt: { lt: window.blocksUntil }, blocksUntil: { gt: window.startsAt } },
  } }, orderBy: [{ capacity: "asc" }, { name: "asc" }], select: { id: true, name: true, capacity: true } });
}

export async function availableReservationEvents(restaurantId: string, now = new Date()) {
  const events = await prisma.reservationEvent.findMany({ where: { restaurantId, published: true, closesAt: { gt: now } },
    orderBy: { startsAt: "asc" }, take: 80, include: { reservations: { where: occupying(now), select: { partySize: true } } } });
  return events.map(({ reservations, ...event }) => ({ ...event, remaining: Math.max(0, event.capacity - reservations.reduce((total, row) => total + row.partySize, 0)) }));
}

export async function makeReservation(slug: string, target: { tableId: string; startsAt: Date } | { eventId: string }, guest: z.infer<typeof bookingGuest>, id?: string) {
  return prisma.$transaction(async tx => {
    const restaurant = await publicReservationRestaurant(slug, tx);
    if (!restaurant) throw new ReservationError("مجموعه برای رزرو در دسترس نیست.");
    await tx.$queryRaw`SELECT id FROM "Restaurant" WHERE id=${restaurant.id} FOR UPDATE`;
    const current = await publicReservationRestaurant(slug, tx);
    if (!current || current.id !== restaurant.id) throw new ReservationError("مجموعه برای رزرو در دسترس نیست.");
    if (id) {
      const previous = await tx.reservation.findFirst({ where: { id, restaurantId: current.id } });
      if (previous) {
        const sameTarget = "eventId" in target ? previous.eventId === target.eventId : previous.tableId === target.tableId && +previous.startsAt === +target.startsAt;
        if (sameTarget && previous.guestPhone === guest.phone && previous.guestName === guest.name && previous.partySize === guest.party) return previous;
        throw new ReservationError("این درخواست قبلاً ثبت شده است. صفحه را دوباره باز کنید.");
      }
    }
    const now = new Date();
    const sameGuest = await tx.reservation.count({ where: { restaurantId: current.id, guestPhone: guest.phone, startsAt: { gt: now }, ...occupying(now) } });
    if (sameGuest >= 5) throw new ReservationError("برای این شماره پنج رزرو آینده ثبت شده است.");
    const shared = { id, restaurantId: current.id, guestName: guest.name, guestPhone: guest.phone, partySize: guest.party, currency: current.currency };
    if ("eventId" in target) {
      const event = await tx.reservationEvent.findFirst({ where: { id: target.eventId, restaurantId: current.id, published: true, closesAt: { gt: now } } });
      if (!event || guest.party > event.maxPerBooking) throw new ReservationError("این رویداد یا تعداد انتخابی برای رزرو در دسترس نیست.");
      const used = (await tx.reservation.aggregate({ where: { eventId: event.id, ...occupying(now) }, _sum: { partySize: true } }))._sum.partySize ?? 0;
      if (used + guest.party > event.capacity) throw new ReservationError("ظرفیت باقی‌ماندهٔ رویداد کمتر از تعداد انتخابی است.");
      return tx.reservation.create({ data: { ...shared, eventId: event.id, startsAt: event.startsAt, endsAt: event.endsAt, blocksUntil: event.endsAt, cancelUntil: event.closesAt } });
    }
    const settings = reservationSettings(current.reservationSettings);
    const window = tableReservationWindow(current, target.startsAt, now);
    if (!window || !(await availableReservationTables(tx, current.id, guest.party, window, now)).some(table => table.id === target.tableId)) {
      throw new ReservationError("این میز در بازهٔ انتخابی آزاد نیست.");
    }
    if (settings.deposit && !["TOMAN", "IRR"].includes(current.currency.toUpperCase())) throw new ReservationError("پرداخت بیعانه برای واحد پول این رستوران در دسترس نیست.");
    return tx.reservation.create({ data: { ...shared, ...window, tableId: target.tableId, deposit: settings.deposit,
      cancelUntil: new Date(+window.startsAt - settings.cancelHours * 60 * minute),
      status: settings.deposit ? "HELD" : "CONFIRMED", holdUntil: settings.deposit ? new Date(+now + 10 * minute) : null,
    } });
  });
}

export async function changeReservation(restaurantId: string, id: string, action: "cancel" | "checkIn", byStaff: boolean) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Reservation" WHERE id=${id} AND "restaurantId"=${restaurantId} FOR UPDATE`;
    const row = await tx.reservation.findFirst({ where: { id, restaurantId }, include: { payment: { select: { status: true } } } });
    const now = new Date();
    if (!row) return false;
    if (action === "checkIn") {
      if (!byStaff || row.status !== "CONFIRMED" || row.endsAt <= now) return false;
      await tx.reservation.update({ where: { id }, data: { status: "CHECKED_IN" } });
    } else {
      if (!["CONFIRMED", "HELD"].includes(row.status) || row.startsAt <= now || (!byStaff && row.status === "CONFIRMED" && row.cancelUntil <= now)) return false;
      await tx.reservation.update({ where: { id }, data: { status: "CANCELLED", paymentReview: row.paymentReview || row.payment?.status === "SUCCEEDED" } });
    }
    return true;
  });
}
