"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { headers } from "next/headers";
import { claimSecurityAttempt } from "@/lib/auth/security-throttle";
import { clientIpFromHeaders } from "@/lib/rate-limit";
import { startReservationPayment } from "@/lib/payments/service";
import { bookingGuest, changeReservation, makeReservation, publicReservationRestaurant, ReservationError, reservationInstant, reservationPath, reservationSettings } from "@/lib/reservations";
import { paymentProviderIsConfigured } from "@/lib/payments/provider-registry";
import { getRestaurantPlanFeatureState } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";

export async function submitReservation(slug: string, target: { tableId: string; date: string; time: string } | { eventId: string }, id: string, form: FormData) {
  const guest = bookingGuest.safeParse({ name: form.get("name"), phone: form.get("phone"), party: form.get("party") });
  if (!guest.success || !z.uuid().safeParse(id).success) return { success: false, message: "نام، شمارهٔ همراه و تعداد نفرات را بررسی کنید." };
  const ip = clientIpFromHeaders(await headers());
  if (!await claimSecurityAttempt({ scope: "public-reservation", identifier: `${slug}:${ip === "unknown" ? guest.data.phone : ip}`, limit: 15, windowMs: 300_000 })) {
    return { success: false, message: "تعداد درخواست‌ها زیاد است. کمی بعد دوباره تلاش کنید." };
  }
  try {
    let bookingTarget: Parameters<typeof makeReservation>[1];
    if ("eventId" in target) bookingTarget = target;
    else {
      const restaurant = await publicReservationRestaurant(slug);
      const startsAt = restaurant && reservationInstant(target.date, target.time, restaurant.timezone);
      if (!restaurant || !startsAt) return { success: false, message: "تاریخ و ساعت را بررسی کنید." };
      if (reservationSettings(restaurant.reservationSettings).deposit) {
        const [feature, configured, platform] = await Promise.all([
          getRestaurantPlanFeatureState(prisma, restaurant.id, "payments"), paymentProviderIsConfigured(restaurant.id),
          prisma.platformSetting.findUnique({ where: { key: "platform" }, select: { enablePayments: true } }),
        ]);
        if (!feature.enabled || !configured || platform?.enablePayments === false) return { success: false, message: "دریافت بیعانه در حال حاضر در دسترس نیست." };
      }
      bookingTarget = { tableId: target.tableId, startsAt };
    }
    const row = await makeReservation(slug, bookingTarget, guest.data, id);
    return { success: true, message: row.status === "HELD" ? "میز موقتاً نگه داشته شد." : "رزرو ثبت شد.", data: { redirectTo: reservationPath(slug, row.id) } };
  } catch (error) {
    if (error instanceof ReservationError) return { success: false, message: error.message };
    throw error;
  }
}

export async function payReservation(slug: string, id: string) {
  const restaurant = z.uuid().safeParse(id).success && await publicReservationRestaurant(slug);
  if (!restaurant) redirect(reservationPath(slug));
  let url: string;
  try {
    url = await startReservationPayment(restaurant.id, id);
  } catch (error) {
    unstable_rethrow(error);
    redirect(`${reservationPath(restaurant.slug, id)}?payment=unavailable`);
  }
  redirect(url);
}

export async function cancelGuestReservation(slug: string, id: string) {
  const restaurant = z.uuid().safeParse(id).success && await publicReservationRestaurant(slug);
  const changed = restaurant && await changeReservation(restaurant.id, id, "cancel", false);
  return { success: Boolean(changed), message: changed ? "رزرو لغو شد." : "این رزرو در حال حاضر قابل لغو نیست." };
}
