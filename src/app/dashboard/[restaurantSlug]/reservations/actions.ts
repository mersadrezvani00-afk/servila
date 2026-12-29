"use server";

import { DepositError, settleDeposit } from "@/lib/deposit-settlement";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { changeReservation, reservationInstant, reservationSettingsSchema } from "@/lib/reservations";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { requireRestaurantOwner } from "@/lib/tenant";

export async function saveReservationSettings(slug: string, form: FormData) {
  const { restaurant } = await requireRestaurantOwner(slug);
  const settings = reservationSettingsSchema.safeParse({ enabled: form.has("enabled"), duration: Number(form.get("duration")), gap: Number(form.get("gap")),
    deposit: Number(form.get("deposit")), cancelHours: Number(form.get("cancelHours")),
    closedDates: [...new Set(String(form.get("closedDates") ?? "").trim().split(/[\s،,]+/).filter(Boolean))],
  });
  if (!settings.success) return { success: false, message: "زمان‌بندی، مبلغ و تاریخ‌های تعطیل را بررسی کنید." };
  await prisma.restaurant.update({ where: { id: restaurant.id }, data: { reservationSettings: settings.data } });
  return { success: true, message: "تنظیمات رزرو ذخیره شد." };
}

export async function saveReservationCapacity(slug: string, tableId: string, form: FormData) {
  const { restaurant } = await requireRestaurantOwner(slug);
  const capacity = z.coerce.number().int().min(0).max(100).safeParse(form.get("capacity"));
  if (!capacity.success) return { success: false, message: "ظرفیت میز را بررسی کنید." };
  const saved = await prisma.table.updateMany({ where: { id: tableId, restaurantId: restaurant.id }, data: { capacity: capacity.data || null } });
  return { success: Boolean(saved.count), message: saved.count ? "ظرفیت میز ذخیره شد." : "میز پیدا نشد." };
}

export async function saveReservationEvent(slug: string, form: FormData) {
  const { restaurant } = await requireRestaurantOwner(slug);
  const { timezone } = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { timezone: true } });
  const input = z.object({ name: z.string().trim().min(1).max(100), capacity: z.coerce.number().int().min(1).max(10000), maxPerBooking: z.coerce.number().int().min(1).max(100) }).safeParse(Object.fromEntries(form));
  function date(name: string) {
    const [day, time] = String(form.get(name) ?? "").split("T");
    return reservationInstant(day ?? "", time ?? "", timezone);
  }
  const startsAt = date("startsAt"), endsAt = date("endsAt"), closesAt = date("closesAt");
  if (!input.success || !startsAt || !endsAt || !closesAt || startsAt >= endsAt || closesAt > startsAt || closesAt <= new Date() || input.data.maxPerBooking > input.data.capacity) {
    return { success: false, message: "ظرفیت، زمان رویداد و مهلت ثبت‌نام را بررسی کنید." };
  }
  await prisma.reservationEvent.create({ data: { ...input.data, restaurantId: restaurant.id, startsAt, endsAt, closesAt, published: form.has("published") } });
  return { success: true, message: "رویداد ذخیره شد." };
}

export async function setReservationEventPublished(slug: string, id: string, published: boolean) {
  const { restaurant } = await requireRestaurantOwner(slug);
  const changed = await prisma.reservationEvent.updateMany({ where: { id, restaurantId: restaurant.id }, data: { published } });
  return { success: Boolean(changed.count), message: changed.count ? "وضعیت رویداد ذخیره شد." : "رویداد پیدا نشد." };
}

export async function updateStaffReservation(slug: string, id: string, action: "cancel" | "checkIn") {
  const { restaurant } = await requireStaffFeatureAccess(slug, "tables");
  const changed = await changeReservation(restaurant.id, id, action, true);
  return { success: changed, message: changed ? "وضعیت رزرو به‌روز شد." : "تغییر وضعیت این رزرو ممکن نیست." };
}

export async function resolveDeposit(slug:string,id:string,mode:"apply"|"refund",form:FormData) {
  const {restaurant,user}=await requireRestaurantOwner(slug);
  if (!form.has("confirmed")) return {success:false,message:"تأیید ثبت عملیات الزامی است."};
  try {
    await settleDeposit({restaurantId:restaurant.id,actorUserId:user.id,reservationId:id,orderNumber:mode==="apply"?Number(form.get("number")):null,reference:String(form.get("reference")??"")});
    return {success:true,message:mode==="apply"?"بیعانه از ماندهٔ فاکتور کسر شد.":"برگشت بانکی انجام‌شده در دفتر ثبت شد."};
  } catch(error) {
    return {success:false,message:error instanceof DepositError?error.message:"تسویه انجام نشد. شماره و ماندهٔ فاکتور باز صندوق را بررسی کنید."};
  }
}
