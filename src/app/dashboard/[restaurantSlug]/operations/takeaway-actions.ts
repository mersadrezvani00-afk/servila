"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { AppError } from "@/lib/errors";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { withPaymentTransaction } from "@/lib/payments/order-hold";
import { restaurantOperations } from "@/lib/restaurant-operation-options";
import { localTakeawayTimes, takeawayOnClosedDate } from "@/lib/takeaway-options";
import { slotReservations, slotUnavailable } from "@/lib/takeaway-slots";
import { requireAdminCrossTenantAccess, requireRestaurantOwner } from "@/lib/tenant";

const baseInput = z.object({ restaurantSlug: z.string().min(1).max(80), capacity: z.coerce.number().int().min(1).max(1000) });
const createInput = baseInput.extend({
  date: z.string().max(10), start: z.string().max(5), end: z.string().max(5),
  prepMinutes: z.coerce.number().int().min(0).max(240),
});
const updateInput = baseInput.extend({ slotId: z.string().cuid(), active: z.boolean() });

async function authorize(slug: string) {
  const access = await requireRestaurantOwner(slug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("Configure takeaway windows", access.restaurant.id);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
  return access;
}

async function assertNoOverlap(tx: Prisma.TransactionClient, restaurantId: string, interval: { id?: string; startsAt: Date; endsAt: Date }, now: Date) {
  const overlapping = await tx.takeawaySlot.findFirst({
    where: {
      restaurantId,
      ...(interval.id ? { id: { not: interval.id } } : {}),
      startsAt: { lt: interval.endsAt }, endsAt: { gt: interval.startsAt },
      OR: [{ active: true }, { orders: { some: slotReservations(now) } }],
    },
    select: { id: true },
  });
  if (overlapping) throw slotUnavailable("این زمان با بازهٔ فعال یا دارای رزرو دیگری هم‌پوشانی دارد.");
}

function refreshSchedule(slug: string) {
  revalidatePath(`/dashboard/${slug}/operations`);
  revalidatePath(`/m/${slug}/main`);
}

export async function createTakeawaySlot(form: FormData): Promise<ActionResult> {
  const parsed = createInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { success: false, message: "تاریخ، ساعت، زمان آماده‌سازی و ظرفیت را کامل کنید." };
  const { restaurantSlug, date, start, end, prepMinutes, capacity } = parsed.data;
  try {
    const access = await authorize(restaurantSlug), restaurantId = access.restaurant.id;
    await withPaymentTransaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Restaurant" WHERE "id"=${restaurantId} FOR UPDATE`;
      const restaurant = await tx.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { timezone: true, operationsSettings: true } });
      const timeZone = restaurant.timezone;
      let times;
      try { times = localTakeawayTimes(date, start, end, prepMinutes, timeZone); }
      catch (error) { throw slotUnavailable(error instanceof Error ? error.message : undefined); }
      const now = new Date();
      if (times.kitchenReleaseAt <= now) throw slotUnavailable("آغاز آماده‌سازی باید در آینده باشد.");
      const closedDates = restaurantOperations(restaurant.operationsSettings).closedDates;
      if (takeawayOnClosedDate({ ...times, timeZone }, closedDates)) {
        throw slotUnavailable("رستوران در تاریخ این بازه تعطیل است.");
      }
      await assertNoOverlap(tx, restaurantId, times, now);
      const slot = await tx.takeawaySlot.create({ data: { restaurantId, ...times, timeZone, capacity } });
      await tx.auditLog.create({ data: { restaurantId, actorUserId: access.user.id, entityType: "TakeawaySlot", entityId: slot.id, action: "takeaway_slot.created", metadata: { capacity, date, start, end, prepMinutes, timeZone } } });
    });
    refreshSchedule(restaurantSlug);
    return { success: true, message: "بازهٔ دریافت ثبت شد." };
  } catch (error) {
    return { success: false, message: error instanceof AppError ? error.message : "بازهٔ دریافت ذخیره نشد. دوباره تلاش کنید." };
  }
}

export async function updateTakeawaySlot(form: FormData): Promise<ActionResult> {
  const parsed = updateInput.safeParse({ ...Object.fromEntries(form), active: form.get("active") === "on" });
  if (!parsed.success) return { success: false, message: "ظرفیت بازه معتبر نیست." };
  const { restaurantSlug, slotId, active, capacity } = parsed.data;
  try {
    const access = await authorize(restaurantSlug), restaurantId = access.restaurant.id;
    await withPaymentTransaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Restaurant" WHERE "id"=${restaurantId} FOR UPDATE`;
      const now = new Date();
      const slot = await tx.takeawaySlot.findUnique({
        where: { id_restaurantId: { id: slotId, restaurantId } },
        include: { _count: { select: { orders: { where: slotReservations(now) } } } },
      });
      if (!slot) throw slotUnavailable("بازهٔ دریافت پیدا نشد.");
      if (capacity < slot._count.orders) throw slotUnavailable("ظرفیت از شمار رزروهای ثبت‌شده کمتر است.");
      if (active && !slot.active) {
        if (slot.kitchenReleaseAt <= now) throw slotUnavailable("مهلت رزرو این بازه پایان یافته است.");
        await assertNoOverlap(tx, restaurantId, slot, now);
      }
      await tx.takeawaySlot.update({ where: { id_restaurantId: { id: slotId, restaurantId } }, data: { active, capacity } });
      await tx.auditLog.create({ data: { restaurantId, actorUserId: access.user.id, entityType: "TakeawaySlot", entityId: slot.id, action: "takeaway_slot.updated", metadata: { capacity, active } } });
    });
    refreshSchedule(restaurantSlug);
    return { success: true, message: "ظرفیت و وضعیت بازه به‌روز شد." };
  } catch (error) {
    return { success: false, message: error instanceof AppError ? error.message : "بازهٔ دریافت به‌روز نشد. دوباره تلاش کنید." };
  }
}
