"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/lib/action-result";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { getPosShiftTotals, parseShiftMoney } from "@/lib/pos-shifts";
import { prisma } from "@/lib/prisma";
import { requireRestaurantAccess } from "@/lib/tenant";
import { assertStaffPermission } from "@/lib/staff-permissions";

function readString(data: FormData, key: string) {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
}

async function requireShiftAccess(data: FormData) {
  const slug = readString(data, "restaurantSlug");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) return null;
  const access = await requireRestaurantAccess(slug, ["RESTAURANT_OWNER", "STAFF"]);
  await assertStaffPermission(access, "shifts");
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
  return { slug, access };
}

function refreshShiftPages(slug: string) {
  revalidatePath(`/dashboard/${slug}/pos/shift`);
  revalidatePath(`/dashboard/${slug}/pos`);
}

function failure(message: string, errorCode = "INVALID_INPUT"): ActionResult {
  return { success: false, message, errorCode };
}

function unexpected(error: unknown): ActionResult {
  console.error("[pos-shift]", error);
  return failure("عملیات صندوق انجام نشد. لطفاً دوباره تلاش کنید.", "SHIFT_FAILED");
}

export async function openPosShift(data: FormData): Promise<ActionResult> {
  const context = await requireShiftAccess(data);
  if (!context) return failure("رستوران معتبر نیست.");
  const { access, slug } = context;
  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: access.restaurant.id },
    select: { currency: true },
  });
  const openingCash = parseShiftMoney(data.get("openingCash"), restaurant.currency);
  if (openingCash === null) return failure("مبلغ موجودی نقدی ابتدای شیفت معتبر نیست.");

  try {
    await prisma.$transaction(async (tx) => {
      const shift = await tx.posShift.create({
        data: {
          restaurantId: access.restaurant.id,
          openedByUserId: access.user.id,
          currency: restaurant.currency,
          openingCashInCents: openingCash,
        },
      });
      await tx.auditLog.create({
        data: {
          restaurantId: access.restaurant.id,
          actorUserId: access.user.id,
          action: "pos.shift_opened",
          entityType: "PosShift",
          entityId: shift.id,
          metadata: { openingCashInCents: openingCash, currency: restaurant.currency },
        },
      });
    });
    refreshShiftPages(slug);
    return { success: true, message: "شیفت صندوق باز شد." };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return failure("برای این رستوران یک شیفت باز وجود دارد.", "SHIFT_ALREADY_OPEN");
    }
    return unexpected(error);
  }
}

export async function recordCashMovement(data: FormData): Promise<ActionResult> {
  const context = await requireShiftAccess(data);
  if (!context) return failure("رستوران معتبر نیست.");
  const { access, slug } = context;
  const shiftId = readString(data, "shiftId");
  const direction = readString(data, "direction");
  const reason = readString(data, "reason");
  if (!shiftId || !["IN", "OUT"].includes(direction) || reason.length < 3 || reason.length > 200) {
    return failure("نوع گردش و دلیل آن را کامل وارد کنید.");
  }

  try {
    await prisma.$transaction(async (tx) => {
      const shift = await tx.posShift.findFirst({
        where: { id: shiftId, restaurantId: access.restaurant.id, status: "OPEN" },
      });
      if (!shift) throw new Error("SHIFT_CLOSED");
      const amount = parseShiftMoney(data.get("amount"), shift.currency);
      if (amount === null || amount <= 0) throw new Error("INVALID_AMOUNT");
      const signedAmount = direction === "OUT" ? -amount : amount;
      const updated = await tx.posShift.updateMany({
        where: { id: shift.id, restaurantId: access.restaurant.id, status: "OPEN" },
        data: { updatedAt: new Date() },
      });
      if (updated.count !== 1) throw new Error("SHIFT_CLOSED");
      const movement = await tx.posCashMovement.create({
        data: {
          shiftId: shift.id,
          restaurantId: access.restaurant.id,
          actorUserId: access.user.id,
          amountInCents: signedAmount,
          reason,
        },
      });
      await tx.auditLog.create({
        data: {
          restaurantId: access.restaurant.id,
          actorUserId: access.user.id,
          action: "pos.cash_movement_recorded",
          entityType: "PosCashMovement",
          entityId: movement.id,
          metadata: { shiftId: shift.id, amountInCents: signedAmount, reason },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    refreshShiftPages(slug);
    return { success: true, message: "گردش نقدی ثبت شد." };
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_AMOUNT") return failure("مبلغ گردش باید بزرگ‌تر از صفر باشد.");
    if (error instanceof Error && error.message === "SHIFT_CLOSED") return failure("شیفت بسته شده است.", "SHIFT_CLOSED");
    return unexpected(error);
  }
}

export async function closePosShift(data: FormData): Promise<ActionResult> {
  const context = await requireShiftAccess(data);
  if (!context) return failure("رستوران معتبر نیست.");
  const { access, slug } = context;
  const shiftId = readString(data, "shiftId");
  const closingNote = readString(data, "closingNote");
  if (!shiftId || closingNote.length > 500 || readString(data, "confirmClose") !== "on") {
    return failure("تأیید بستن شیفت و یادداشت را بررسی کنید.");
  }

  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await prisma.$transaction(async (tx) => {
          const shift = await tx.posShift.findFirst({
            where: { id: shiftId, restaurantId: access.restaurant.id, status: "OPEN" },
          });
          if (!shift) throw new Error("SHIFT_CLOSED");
          const countedCash = parseShiftMoney(data.get("countedCash"), shift.currency);
          const countedCard = parseShiftMoney(data.get("countedCard"), shift.currency);
          if (countedCash === null || countedCard === null) throw new Error("INVALID_AMOUNT");

          const closedAt = new Date();
          const totals = await getPosShiftTotals(tx, shift, closedAt);
          if (totals.expectedCash < 0 || [totals.expectedCash, totals.expectedCard, totals.onlineSales, totals.otherSales].some((value) => value > 2_147_483_647)) {
            throw new Error("TOTAL_OUT_OF_RANGE");
          }
          const cashVariance = countedCash - totals.expectedCash;
          const cardVariance = countedCard - totals.expectedCard;
          const updated = await tx.posShift.updateMany({
            where: { id: shift.id, restaurantId: access.restaurant.id, status: "OPEN" },
            data: {
              status: "CLOSED",
              closedByUserId: access.user.id,
              closedAt,
              expectedCashInCents: totals.expectedCash,
              expectedCardInCents: totals.expectedCard,
              expectedOnlineInCents: totals.onlineSales,
              expectedOtherInCents: totals.otherSales,
              countedCashInCents: countedCash,
              countedCardInCents: countedCard,
              cashVarianceInCents: cashVariance,
              cardVarianceInCents: cardVariance,
              closingNote: closingNote || null,
            },
          });
          if (updated.count !== 1) throw new Error("SHIFT_CLOSED");
          await tx.auditLog.create({
            data: {
              restaurantId: access.restaurant.id,
              actorUserId: access.user.id,
              action: "pos.shift_closed",
              entityType: "PosShift",
              entityId: shift.id,
              metadata: { expectedCashInCents: totals.expectedCash, expectedCardInCents: totals.expectedCard, countedCashInCents: countedCash, countedCardInCents: countedCard, cashVarianceInCents: cashVariance, cardVarianceInCents: cardVariance, paymentCount: totals.paymentCount },
            },
          });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        break;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034" && attempt < 2) continue;
        throw error;
      }
    }
    refreshShiftPages(slug);
    return { success: true, message: "شیفت بسته شد و اختلاف صندوق ثبت شد." };
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_AMOUNT") return failure("مبلغ شمارش‌شده معتبر نیست.");
    if (error instanceof Error && error.message === "SHIFT_CLOSED") return failure("این شیفت قبلاً بسته شده است.", "SHIFT_CLOSED");
    if (error instanceof Error && error.message === "TOTAL_OUT_OF_RANGE") return failure("جمع مبالغ خارج از محدودهٔ مجاز است؛ صندوق را بررسی کنید.");
    return unexpected(error);
  }
}
