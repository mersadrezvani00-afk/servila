import Link from "next/link";
import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PersianDatePicker } from "@/components/ui/persian-date-picker";
import { formatLocalizedDateTime, formatMoneyFromMinorUnits } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { buildPublicOrderPath } from "@/lib/public-order";
import { availableReservationEvents, availableReservationTables, bookingParty, publicReservationRestaurant, reservationInstant, reservationPath, reservationSettings, tableReservationWindow } from "@/lib/reservations";
import { submitReservation } from "./actions";

export default async function ReservationsPage({ params, searchParams }: { params: Promise<{ restaurantSlug: string }>; searchParams: Promise<{ date?: string; time?: string; party?: string }> }) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const restaurant = await publicReservationRestaurant(restaurantSlug);
  if (!restaurant) notFound();
  if (restaurant.slug !== restaurantSlug) redirect(reservationPath(restaurant.slug));
  const settings = reservationSettings(restaurant.reservationSettings);
  const events = await availableReservationEvents(restaurant.id);
  const party = bookingParty.safeParse(query.party ?? 2);
  const now = new Date();
  const startsAt = typeof query.date === "string" && typeof query.time === "string" ? reservationInstant(query.date, query.time, restaurant.timezone) : null;
  const window = startsAt && tableReservationWindow(restaurant, startsAt, now);
  const tables = window && party.success ? await availableReservationTables(prisma, restaurant.id, party.data, window, now) : [];
  const format = { locale: restaurant.locale, timeZone: restaurant.timezone };
  return <main dir="rtl" className="mx-auto max-w-3xl space-y-5 px-4 py-8">
    <Link className="inline-flex min-h-11 items-center underline" href={buildPublicOrderPath(restaurant.slug)}>مشاهدهٔ منو</Link>
    <h1 className="text-2xl font-bold">رزرو در {restaurant.name}</h1>
    {settings.enabled ? <Card>
      <CardHeader><CardTitle>رزرو میز</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <form className="grid items-end gap-3 sm:grid-cols-4">
          <div className="space-y-1"><Label htmlFor="booking-date">تاریخ رزرو</Label><PersianDatePicker id="booking-date" name="date" defaultValue={typeof query.date === "string" ? query.date : ""} required /></div>
          <div className="space-y-1"><Label htmlFor="booking-time">ساعت</Label><Input type="time" name="time" id="booking-time" defaultValue={query.time} required /></div>
          <div className="space-y-1"><Label htmlFor="booking-party">تعداد نفرات</Label><Input type="number" name="party" id="booking-party" min={1} max={100} defaultValue={party.success ? party.data : 2} required /></div>
          <Button type="submit">نمایش میزهای آزاد</Button>
        </form>
        {settings.deposit ? <p className="text-sm">مبلغ بیعانه {formatMoneyFromMinorUnits(settings.deposit, restaurant)} است. میز تا ده دقیقه برای پرداخت نگه داشته می‌شود.</p> : null}
        {query.date && !tables.length ? <p role="status">میز آزادی برای این تعداد و بازه پیدا نشد.</p> : null}
        {tables.map(table => <details className="rounded-lg border p-3" key={table.id}>
          <summary className="min-h-10 cursor-pointer font-semibold">{table.name} · ظرفیت {table.capacity}</summary>
          <ActionForm className="pt-3" action={submitReservation.bind(null, restaurant.slug, { tableId: table.id, date: query.date!, time: query.time! }, randomUUID())}>
            <GuestFields key={table.id} id={table.id} party={party.success ? party.data : 2} />
          </ActionForm>
        </details>)}
      </CardContent>
    </Card> : null}
    {events.length ? <section className="space-y-3" aria-label="رویدادهای قابل رزرو">
      <h2 className="text-lg font-bold">رویدادها</h2>
      {events.map(event => <Card key={event.id}><CardHeader><CardTitle>{event.name}</CardTitle></CardHeader><CardContent className="space-y-3">
        <p>{formatLocalizedDateTime(event.startsAt, format)} · {event.remaining ? `${event.remaining} جای خالی` : "ظرفیت تکمیل شده"}</p>
        {event.remaining > 0 ? <ActionForm action={submitReservation.bind(null, restaurant.slug, { eventId: event.id }, randomUUID())}>
          <GuestFields id={event.id} max={Math.min(event.remaining, event.maxPerBooking)} />
        </ActionForm> : null}
      </CardContent></Card>)}
    </section> : null}
    {!settings.enabled && !events.length ? <p>در حال حاضر رزروی برای این مجموعه باز نیست.</p> : null}
  </main>;
}

function GuestFields({ id, party, max }: { id: string; party?: number; max?: number }) {
  return <div className="grid items-end gap-3 sm:grid-cols-2">
    <div className="space-y-1"><Label htmlFor={`${id}-guest`}>نام مهمان</Label><Input name="name" id={`${id}-guest`} autoComplete="name" maxLength={80} required /></div>
    <div className="space-y-1"><Label htmlFor={`${id}-phone`}>شمارهٔ همراه</Label><Input name="phone" id={`${id}-phone`} type="tel" dir="ltr" autoComplete="tel" maxLength={25} required /></div>
    {party ? <input name="party" type="hidden" value={party} /> : <div className="space-y-1"><Label htmlFor={`${id}-party`}>تعداد نفرات</Label><Input name="party" id={`${id}-party`} type="number" min={1} max={max} defaultValue={1} required /></div>}
    <Button type="submit">ثبت رزرو</Button>
  </div>;
}
