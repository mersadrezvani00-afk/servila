import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatLocalizedDateTime, formatMoneyFromMinorUnits } from "@/lib/localization";
import { paymentResultUrl } from "@/lib/payments/service";
import { prisma } from "@/lib/prisma";
import { publicReservationRestaurant, reservationPath } from "@/lib/reservations";
import { cancelGuestReservation, payReservation } from "../actions";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function ReservationReceipt({ params, searchParams }: { params: Promise<{ restaurantSlug: string; id: string }>; searchParams: Promise<{ payment?: string }> }) {
  const [{ restaurantSlug, id }, query] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(id).success) notFound();
  const restaurant = await publicReservationRestaurant(restaurantSlug);
  if (!restaurant) notFound();
  const row = await prisma.reservation.findFirst({ where: { id, restaurantId: restaurant.id }, include: {
    table: { select: { name: true } }, event: { select: { name: true } }, payment: { select: { id: true, providerPaymentId: true } },
  } });
  if (!row) notFound();
  const now = new Date();
  const status = row.status === "HELD" && row.holdUntil && row.holdUntil <= now ? "EXPIRED" : row.status;
  const format = { locale: restaurant.locale, timeZone: restaurant.timezone };
  const canCancel = row.startsAt > now && (status === "HELD" || (status === "CONFIRMED" && row.cancelUntil > now));
  return <main dir="rtl" className="mx-auto max-w-lg px-4 py-10"><Card>
    <CardHeader><CardTitle>{{ HELD: "میز تا زمان پرداخت موقتاً نگه داشته شد", CONFIRMED: "رزرو قطعی شد", CANCELLED: "رزرو لغو شد", EXPIRED: "مهلت رزرو پایان یافت", CHECKED_IN: "ورود مهمان ثبت شد" }[status]}</CardTitle></CardHeader>
    <CardContent className="space-y-4">
      <p>{restaurant.name} · {row.table?.name ?? row.event?.name} · {row.partySize} نفر</p>
      <p>{formatLocalizedDateTime(row.startsAt, format)}</p>
      {row.deposit ? <p>بیعانه {formatMoneyFromMinorUnits(row.deposit, { currency: row.currency, locale: restaurant.locale })}</p> : null}
      {status === "HELD" && row.holdUntil ? <p>مهلت پرداخت تا {formatLocalizedDateTime(row.holdUntil, format)}</p> : null}
      {query.payment === "unavailable" ? <p role="status">درگاه در دسترس نیست یا مهلت پرداخت پایان یافته است.</p> : null}
      {row.paymentReview ? <p role="status">پرداخت دریافت شده و برای بررسی یا بازگشت وجه به رستوران ارجاع شده است.</p> : null}
      {status === "HELD" ? <form action={payReservation.bind(null, restaurant.slug, row.id)}><Button type="submit">پرداخت بیعانه</Button></form> : null}
      {row.payment?.providerPaymentId && !row.payment.providerPaymentId.startsWith("init:") ? <a className="inline-flex min-h-11 items-center underline" href={paymentResultUrl(row.payment.id, Number.POSITIVE_INFINITY)}>پیگیری نتیجهٔ پرداخت</a> : null}
      {canCancel ? <ActionForm action={cancelGuestReservation.bind(null, restaurant.slug, row.id)}><Button type="submit" variant="outline">لغو رزرو</Button></ActionForm> : null}
      <Link className="inline-flex min-h-11 items-center underline" href={reservationPath(restaurant.slug)}>بازگشت به فهرست رزرو</Link>
    </CardContent>
  </Card></main>;
}
