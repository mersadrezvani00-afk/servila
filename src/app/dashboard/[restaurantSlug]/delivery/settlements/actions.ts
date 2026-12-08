"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adjustCourierSettlement, closeCourierSettlement, recordCourierSettlement } from "@/lib/courier-settlements";
import { AppError } from "@/lib/errors";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { parseShiftMoney } from "@/lib/pos-shifts";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner } from "@/lib/tenant";

export async function saveCourierLedger(slug: string, orderId: string, form: FormData) {
  const { restaurant, user } = await requireRestaurantOwner(slug);
  const operation = z.enum(["record", "settle", "adjust"]).safeParse(form.get("operation"));
  if (!operation.success || !z.cuid().safeParse(orderId).success) return { success: false, message: "درخواست تسویه معتبر نیست." };
  await assertRestaurantPlanFeature(prisma, restaurant.id, "orders");
  const order = await prisma.order.findFirst({ where: { id: orderId, restaurantId: restaurant.id }, select: { currency: true } });
  if (!order?.currency) return { success: false, message: "واحد پول سفارش نیاز به بررسی دارد." };
  const scope = { restaurantId: restaurant.id, actorUserId: user.id, orderId };
  try {
    if (operation.data === "record") {
      const wage = parseShiftMoney(form.get("wage"), order.currency);
      const cash = parseShiftMoney(form.get("cash"), order.currency);
      if (wage === null || cash === null) return { success: false, message: "دستمزد و وجه نقد را کامل وارد کنید." };
      await recordCourierSettlement(scope, wage, cash);
    } else {
      const shift = z.cuid().safeParse(form.get("shiftId"));
      if (!shift.success || !form.has("confirmed")) return { success: false, message: "شیفت و جابه‌جایی واقعی وجه را تأیید کنید." };
      if (operation.data === "settle") {
        await closeCourierSettlement(scope, shift.data, String(form.get("version") ?? ""));
      } else {
        const adjustment = z.object({ id: z.uuid(), reason: z.string().trim().min(3).max(200) }).safeParse({ id: form.get("requestId"), reason: form.get("reason") });
        const wageDelta = parseShiftMoney(form.get("wage"), order.currency, true);
        const cashDelta = parseShiftMoney(form.get("cash"), order.currency, true);
        if (!adjustment.success || wageDelta === null || cashDelta === null) return { success: false, message: "مبلغ و دلیل اصلاح را کامل وارد کنید." };
        await adjustCourierSettlement(scope, { ...adjustment.data, shiftId: shift.data, cashDelta, wageDelta });
      }
    }
    revalidatePath(`/dashboard/${restaurant.slug}/delivery/settlements`);
    revalidatePath(`/dashboard/${restaurant.slug}/pos/shift`);
    revalidatePath(`/dashboard/${restaurant.slug}/pos/bills`);
    return { success: true, message: "گردش تسویهٔ پیک ذخیره شد." };
  } catch (error) {
    if (error instanceof AppError) return { success: false, message: error.message };
    throw error;
  }
}
