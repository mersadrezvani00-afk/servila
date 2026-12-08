import Link from "next/link";
import { SectionHeading } from "../_components/restaurant-ui";
import { ActionForm } from "@/components/ui/action-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatLocalizedDateTime, formatMoneyFromMinorUnits } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { reservationPath, reservationSettings } from "@/lib/reservations";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { saveReservationCapacity, saveReservationEvent, saveReservationSettings, setReservationEventPublished, updateStaffReservation } from "./actions";

export default async function ReservationDashboard({ params, searchParams }: { params: Promise<{ restaurantSlug: string }>; searchParams: Promise<{ event?: string }> }) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const access = await requireStaffFeatureAccess(restaurantSlug, "tables");
  const owner = access.role === "RESTAURANT_OWNER";
  const now = new Date();
  const [restaurant, tables, events, rows] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({ where: { id: access.restaurant.id }, select: { reservationSettings: true, timezone: true, currency: true, locale: true } }),
    prisma.table.findMany({ where: { restaurantId: access.restaurant.id, status: "ACTIVE" }, orderBy: { name: "asc" } }),
    prisma.reservationEvent.findMany({ where: { restaurantId: access.restaurant.id }, orderBy: { startsAt: "desc" }, take: 100 }),
    prisma.reservation.findMany({ where: { restaurantId: access.restaurant.id, ...(typeof query.event === "string" ? { eventId: query.event } : { OR: [{ endsAt: { gt: now } }, { paymentReview: true }] }) },
      orderBy: [{ paymentReview: "desc" }, { startsAt: "asc" }], take: 200, include: { table: { select: { name: true } }, event: { select: { name: true } }, payment: { select: { providerTransactionId: true } } } }),
  ]);
  const settings = reservationSettings(restaurant.reservationSettings);
  const format = { locale: restaurant.locale, timeZone: restaurant.timezone };
  return <div className="space-y-5">
    <SectionHeading title="رزرو میز و رویداد" description="رزروهای آینده، ورود مهمانان و پرداخت‌های نیازمند بررسی" action={<Button asChild variant="outline"><Link href={reservationPath(restaurantSlug)}>صفحهٔ رزرو مهمان</Link></Button>} />
    {owner ? <details className="rounded-xl border bg-card p-4"><summary className="cursor-pointer font-semibold">تنظیمات رزرو میز و ظرفیت</summary><div className="space-y-4 pt-4">
      <ActionForm action={saveReservationSettings.bind(null, restaurantSlug)} className="space-y-3">
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={settings.enabled} />فعال کردن رزرو میز</label>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <NumberField name="duration" label="مدت رزرو (دقیقه)" value={settings.duration} min={15} max={240} />
          <NumberField name="gap" label="فاصلهٔ رزروها (دقیقه)" value={settings.gap} max={120} />
          <NumberField name="deposit" label={`بیعانه (${restaurant.currency})`} value={settings.deposit} max={100000000} />
          <NumberField name="cancelHours" label="مهلت لغو قبل از رزرو (ساعت)" value={settings.cancelHours} max={168} />
        </div>
        <label className="block space-y-1"><span>تاریخ‌های بسته برای رزرو (میلادی، مانند 2026-12-25)</span><Input name="closedDates" dir="ltr" defaultValue={settings.closedDates.join(", ")} /></label>
        <Button type="submit">ذخیرهٔ تنظیمات</Button>
      </ActionForm>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{tables.map(table => <ActionForm key={table.id} action={saveReservationCapacity.bind(null, restaurantSlug, table.id)} className="space-y-2 rounded-lg border p-3">
        <NumberField name="capacity" label={`ظرفیت ${table.name} (صفر یعنی رزرو غیرفعال)`} value={table.capacity ?? 0} max={100} /><Button type="submit" variant="outline">ذخیرهٔ ظرفیت</Button>
      </ActionForm>)}</div>
    </div></details> : null}
    {owner ? <details className="rounded-xl border bg-card p-4"><summary className="cursor-pointer font-semibold">افزودن رویداد</summary>
      <ActionForm action={saveReservationEvent.bind(null, restaurantSlug)} className="mt-4 space-y-3">
        <label className="block space-y-1"><span>نام رویداد</span><Input name="name" maxLength={100} required /></label>
        <div className="grid gap-3 sm:grid-cols-3">{Object.entries({ startsAt: "شروع رویداد", endsAt: "پایان رویداد", closesAt: "مهلت ثبت‌نام" }).map(([name, label]) => <label className="space-y-1" key={name}><span>{label}</span><Input name={name} type="datetime-local" dir="ltr" required /></label>)}</div>
        <div className="grid gap-3 sm:grid-cols-2"><NumberField name="capacity" label="ظرفیت رویداد" value={20} min={1} max={10000} /><NumberField name="maxPerBooking" label="حداکثر نفرات هر رزرو" value={4} min={1} max={100} /></div>
        <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="published" />انتشار رویداد</label>
        <Button type="submit">ذخیرهٔ رویداد</Button>
      </ActionForm>
    </details> : null}
    {events.length ? <Card><CardHeader><CardTitle>رویدادها</CardTitle></CardHeader><CardContent className="space-y-3">{events.map(event => <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2" key={event.id}>
      <div>{event.name} · {formatLocalizedDateTime(event.startsAt, format)} · ظرفیت {event.capacity}</div>
      <div className="flex flex-wrap gap-2"><Button asChild variant="outline"><Link href={`?event=${event.id}`}>فهرست مهمانان</Link></Button>
        {owner ? <ActionForm action={setReservationEventPublished.bind(null, restaurantSlug, event.id, !event.published)}><Button variant="outline" type="submit">{event.published ? "توقف ثبت‌نام" : "انتشار"}</Button></ActionForm> : null}</div>
    </div>)}</CardContent></Card> : null}
    <Card><CardHeader><CardTitle>{query.event ? "فهرست مهمانان رویداد" : "رزروهای آینده"}</CardTitle></CardHeader><CardContent className="space-y-3">
      {query.event ? <Link className="underline" href={`/dashboard/${restaurantSlug}/reservations`}>همهٔ رزروها</Link> : null}
      {rows.length ? rows.map(row => {
        const status = row.status === "HELD" && row.holdUntil && row.holdUntil <= now ? "EXPIRED" : row.status;
        return <article className="space-y-2 rounded-lg border p-3" key={row.id}>
          <div className="flex flex-wrap items-center gap-2"><strong>{row.guestName}</strong><bdi dir="ltr">{row.guestPhone}</bdi><Badge variant="outline">{{ HELD: "در انتظار بیعانه", CONFIRMED: "قطعی", CANCELLED: "لغوشده", EXPIRED: "منقضی", CHECKED_IN: "وارد شده" }[status]}</Badge></div>
          <p>{row.table?.name ?? row.event?.name} · {row.partySize} نفر · {formatLocalizedDateTime(row.startsAt, format)}</p>
          {row.paymentReview ? <p role="status">بیعانهٔ نیازمند بررسی {formatMoneyFromMinorUnits(row.deposit, { currency: row.currency })} · شماره پیگیری {row.payment?.providerTransactionId ?? "ثبت نشده"}</p> : null}
          <div className="flex flex-wrap gap-2">
            {status === "CONFIRMED" && row.endsAt > now ? <ActionForm action={updateStaffReservation.bind(null, restaurantSlug, row.id, "checkIn")}><Button type="submit" variant="outline">ثبت ورود</Button></ActionForm> : null}
            {["HELD", "CONFIRMED"].includes(status) && row.startsAt > now ? <ActionForm action={updateStaffReservation.bind(null, restaurantSlug, row.id, "cancel")}><Button type="submit" variant="outline">لغو رزرو</Button></ActionForm> : null}
          </div>
        </article>;
      }) : <p>رزروی در این فهرست نیست.</p>}
    </CardContent></Card>
  </div>;
}

function NumberField({ name, label, value, min = 0, max }: { name: string; label: string; value: number; min?: number; max: number }) {
  return <label className="block space-y-1"><span>{label}</span><Input type="number" name={name} defaultValue={value} min={min} max={max} required /></label>;
}
