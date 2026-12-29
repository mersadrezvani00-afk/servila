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
import { resolveDeposit, saveReservationCapacity, saveReservationEvent, saveReservationSettings, setReservationEventPublished, updateStaffReservation } from "./actions";

export default async function ReservationDashboard({ params, searchParams }: { params: Promise<{ restaurantSlug: string }>; searchParams: Promise<{ event?: string; deposits?: string;page?:string }> }) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const access = await requireStaffFeatureAccess(restaurantSlug, "tables");
  const owner = access.role === "RESTAURANT_OWNER";
  const now = new Date();
  const page=Math.min(100000,Math.max(1,Math.floor(Number(query.page))||1));
  const pageLink=(n:number)=>"?"+new URLSearchParams({page:String(n),...(typeof query.event==="string"?{event:query.event}:{}),...(typeof query.deposits==="string"?{deposits:query.deposits}:{})}).toString();
  const [restaurant, tables, events, rows] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({ where: { id: access.restaurant.id }, select: { reservationSettings: true, timezone: true, currency: true, locale: true } }),
    prisma.table.findMany({ where: { restaurantId: access.restaurant.id, status: "ACTIVE" }, orderBy: { name: "asc" } }),
    prisma.reservationEvent.findMany({ where: { restaurantId: access.restaurant.id }, orderBy: { startsAt: "desc" }, take: 100 }),
    prisma.reservation.findMany({ where: { restaurantId: access.restaurant.id, ...(query.deposits==="resolved" ? {depositResolvedAt:{not:null}} : query.deposits==="open" ? {depositOutcome:null,payment:{status:"SUCCEEDED"}} : typeof query.event === "string" ? { eventId: query.event } : { OR: [{ endsAt: { gt: now } }, { paymentReview: true }, {depositOutcome:null,payment:{status:"SUCCEEDED"}}] }) },
      orderBy: [{depositResolvedAt:{sort:"desc",nulls:"last"}}, { paymentReview: "desc" }, { startsAt: "asc" },{id:"asc"}],skip:(page-1)*50, take: 51, include: { table: { select: { name: true } }, event: { select: { name: true } }, payment: { select: { status:true,amountInCents:true,currency:true,providerTransactionId: true } } } }),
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
    <Card><CardHeader><CardTitle>{query.deposits ? "پیگیری بیعانه" : query.event ? "فهرست مهمانان رویداد" : "رزروها و بیعانه‌ها"}</CardTitle></CardHeader><CardContent className="space-y-3">
      <nav className="flex flex-wrap gap-4"><Link href="?deposits=open">بیعانه‌های باز</Link><Link href="?deposits=resolved">سوابق تسویه</Link><Link href="?">رزروها</Link></nav>
      {query.event ? <Link className="underline" href={`/dashboard/${restaurantSlug}/reservations`}>همهٔ رزروها</Link> : null}
      {rows.length ? rows.slice(0,50).map(row => {
        const status = row.status === "HELD" && row.holdUntil && row.holdUntil <= now ? "EXPIRED" : row.status;
        return <article className="space-y-2 rounded-lg border p-3" key={row.id}>
          <div className="flex flex-wrap items-center gap-2"><strong>{row.guestName}</strong><bdi dir="ltr">{row.guestPhone}</bdi><Badge variant="outline">{{ HELD: "در انتظار بیعانه", CONFIRMED: "قطعی", CANCELLED: "لغوشده", EXPIRED: "منقضی", CHECKED_IN: "وارد شده" }[status]}</Badge></div>
          <p>{row.table?.name ?? row.event?.name} · {row.partySize} نفر · {formatLocalizedDateTime(row.startsAt, format)}</p>
          {owner && row.depositOutcome ? <p>{row.depositOutcome==="REFUND"?"برگشت بانکی · "+row.depositReference:"کسر از سفارش · "+row.depositOrderId} · {row.depositResolvedAt && formatLocalizedDateTime(row.depositResolvedAt,format)}</p> : null}
          {owner && row.payment?.status==="SUCCEEDED" && !row.depositOutcome ? <details><summary className="cursor-pointer py-2">تعیین تکلیف بیعانه · {formatMoneyFromMinorUnits(row.payment.amountInCents,{currency:row.payment.currency})}</summary>
            {status==="CHECKED_IN" && !row.paymentReview ? <ActionForm className="grid gap-3 py-3" action={resolveDeposit.bind(null,restaurantSlug,row.id,"apply")}>
              <label>شمارهٔ سفارش باز صندوق همین میز<Input type="number" name="number" min={1} required/></label>
              <label><input type="checkbox" name="confirmed" required/> تعلق فاکتور به مهمان را تأیید می‌کنم.</label><Button type="submit">کسر کل بیعانه از فاکتور</Button>
            </ActionForm> : null}
            {row.paymentReview || ["CANCELLED","EXPIRED","CHECKED_IN"].includes(status) || row.endsAt<=now ? <ActionForm className="grid gap-3 py-3" action={resolveDeposit.bind(null,restaurantSlug,row.id,"refund")}>
              <label>شناسهٔ بانکی برگشت وجه<Input name="reference" minLength={4} maxLength={100} required/></label>
              <label><input type="checkbox" name="confirmed" required/> کل مبلغ قبلاً از طریق بانک برگشت داده شد. این دکمه پول انتقال نمی‌دهد.</label>
              <Button type="submit" variant="outline">ثبت رسید برگشت</Button></ActionForm> : null}
            {status==="CONFIRMED" && row.endsAt>now ? <p>ابتدا ورود یا لغو رزرو را ثبت کنید.</p>:null}
          </details> : null}
          {row.paymentReview ? <p role="status">بیعانهٔ نیازمند بررسی {formatMoneyFromMinorUnits(row.deposit, { currency: row.currency })} · شماره پیگیری {row.payment?.providerTransactionId ?? "ثبت نشده"}</p> : null}
          <div className="flex flex-wrap gap-2">
            {status === "CONFIRMED" && row.endsAt > now ? <ActionForm action={updateStaffReservation.bind(null, restaurantSlug, row.id, "checkIn")}><Button type="submit" variant="outline">ثبت ورود</Button></ActionForm> : null}
            {["HELD", "CONFIRMED"].includes(status) && row.startsAt > now ? <ActionForm action={updateStaffReservation.bind(null, restaurantSlug, row.id, "cancel")}><Button type="submit" variant="outline">لغو رزرو</Button></ActionForm> : null}
          </div>
        </article>;
      }) : <p>رزروی در این فهرست نیست.</p>}
      <nav className="flex gap-6 text-primary underline">{page>1 && <Link href={pageLink(page-1)}>صفحهٔ قبل</Link>}{rows.length>50 && <Link href={pageLink(page+1)}>صفحهٔ بعد</Link>}</nav>
    </CardContent></Card>
  </div>;
}

function NumberField({ name, label, value, min = 0, max }: { name: string; label: string; value: number; min?: number; max: number }) {
  return <label className="block space-y-1"><span>{label}</span><Input type="number" name={name} defaultValue={value} min={min} max={max} required /></label>;
}
