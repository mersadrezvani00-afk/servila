"use server";
import type { PosRefundMethod, Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireKitchenAccess, requireAdminCrossTenantAccess } from "@/lib/tenant";
import { assertStaffPermission } from "@/lib/staff-permissions";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { collectPosBill, editPosBill, movePosBill, refundPosReceipt, splitPosBill, voidPosBill, withPosCollectionTransaction } from "@/lib/pos-bills";
import { billSplitSchema } from "@/lib/pos-bill-options";
import { modifierCartSchema } from "@/lib/menu-modifiers";
import { parseShiftMoney } from "@/lib/pos-shifts";
import { AppError } from "@/lib/errors";
import { publishScopedRealtimeEvent } from "@/lib/realtime";
import { refundMethodLabels } from "@/lib/order-payment-summary";
import type { ActionResult } from "@/lib/action-result";

const refundMethods = Object.keys(refundMethodLabels) as [PosRefundMethod, ...PosRefundMethod[]];

export async function managePosBill(form: FormData): Promise<ActionResult> {
  const parsed = z.object({ slug: z.string().min(1).max(80), orderId: z.string().cuid(), action: z.enum(["collect", "split", "move", "edit", "void", "refund"]), reason: z.string().max(200) }).safeParse({ slug: form.get("restaurantSlug"), orderId: form.get("orderId"), action: form.get("operation"), reason: String(form.get("reason") ?? "").trim() });
  if (!parsed.success) return { success: false, message: "درخواست صورتحساب معتبر نیست." };
  const access = await requireKitchenAccess(parsed.data.slug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("Manage POS bill", access.restaurant.id);
  try {
    const op = parsed.data.action;
    if (["edit", "move", "void", "refund"].includes(op) && parsed.data.reason.length < 3) return { success: false, message: "دلیل این تغییر را وارد کنید." };
    await assertStaffPermission(access, op === "refund" ? "refunds" : op === "void" ? "cancelOrders" : ["move", "edit"].includes(op) ? "editOrders" : "payments");
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
    const common = { restaurantId: access.restaurant.id, orderId: parsed.data.orderId, actorUserId: access.user.id, reason: parsed.data.reason };
    const perform = async (tx: Prisma.TransactionClient) => {
      // Permission revocation is rechecked at the transaction boundary, not trusted from the UI.
      await assertStaffPermission(access, op === "refund" ? "refunds" : op === "void" ? "cancelOrders" : ["move", "edit"].includes(op) ? "editOrders" : "payments", tx);
      if (op === "collect") {
        const order = await tx.order.findFirst({ where: { id: common.orderId, restaurantId: common.restaurantId }, select: { currency: true } });
        if (!order?.currency) throw new AppError({ code: "ORD_230", module: "order", severity: "LOW", status: 409, message: "واحد پول صورتحساب نیازمند بررسی است." });
        const amount = parseShiftMoney(form.get("amount"), order.currency);
        if (!amount) throw new Error("INVALID_AMOUNT");
        const requestId = z.string().uuid().parse(form.get("requestId")), method = z.enum(["CASH", "CARD"]).parse(form.get("method"));
        const result = await collectPosBill(tx, { ...common, amountInCents: amount, method, requestId, partId: String(form.get("partId") ?? "") || undefined });
        return { kind: "collect" as const, result };
      } else if (op === "split") await splitPosBill(tx, { ...common, parts: billSplitSchema.parse(JSON.parse(String(form.get("parts")))) });
      else if (op === "move") await movePosBill(tx, { ...common, tableId: z.string().cuid().parse(form.get("tableId")) });
      else if (op === "edit") await editPosBill(tx, { ...common, version: z.string().max(40).parse(form.get("version")), cart: modifierCartSchema.parse(JSON.parse(String(form.get("cart")))) });
      else if (op === "void") return { kind: "void" as const, result: await voidPosBill(tx, common) };
      else {
        const refundMethod = z.enum(refundMethods).optional().parse(form.get("refundMethod") || undefined);
        const result = await refundPosReceipt(tx, { ...common, paymentId: z.string().cuid().parse(form.get("paymentId")), confirmed: form.get("confirmed") === "on", refundMethod });
        return { kind: "refund" as const, result };
      }
    };
    const outcome = ["collect", "void", "refund"].includes(op) ? await withPosCollectionTransaction(perform) : await prisma.$transaction(perform, { isolationLevel: "Serializable" });
    const collection = outcome?.kind === "collect" ? outcome.result : undefined;
    const dashboard = `/dashboard/${parsed.data.slug}`;
    if (collection?.source === "QR") {
      if (collection.changed) {
        revalidatePath(`${dashboard}/pos`);
        revalidatePath(`${dashboard}/pos/bills`);
        revalidatePath(`${dashboard}/pos/shift`);
        revalidatePath(`${dashboard}/orders`);
        try { await publishScopedRealtimeEvent({ entity: "order", type: "order.updated", restaurantId: common.restaurantId, entityId: common.orderId, timestamp: new Date(), payload: { orderId: common.orderId } }); } catch { /* The receipt is already committed. */ }
      }
      const method = collection.paymentMethod === "CASH" ? "دریافت نقدی" : "کارتخوان";
      return { success: true, message: collection.changed ? "صورتحساب تسویه شد و رسید در شیفت ثبت شد." : `این صورتحساب قبلاً با ${method} تسویه شده است.` };
    }
    if (outcome?.kind === "refund") {
      if (outcome.result.changed) {
        revalidatePath(`${dashboard}/pos/bills`);
        revalidatePath(`${dashboard}/pos/shift`);
        revalidatePath(`${dashboard}/orders`);
        try { await publishScopedRealtimeEvent({ entity: "order", type: "order.updated", restaurantId: common.restaurantId, entityId: common.orderId, timestamp: new Date(), payload: { orderId: common.orderId } }); } catch { /* The refund is already committed. */ }
      }
      const recordedMethod = outcome.result.refundMethod && refundMethodLabels[outcome.result.refundMethod];
      return { success: true, message: outcome.result.changed ? "برگشت وجه و روش آن ثبت شد." : recordedMethod ? `برگشت این رسید قبلاً با روش ${recordedMethod} ثبت شده است.` : "برگشت این رسید قبلاً ثبت شده است." };
    }
    if (op === "move" || op === "edit" || (outcome?.kind === "void" && outcome.result.changed)) {
      const current = await prisma.order.findFirstOrThrow({ where: { id: common.orderId, restaurantId: common.restaurantId }, select: { status: true, tableId: true, updatedAt: true } });
      try { await publishScopedRealtimeEvent({ entity: "order", type: "order.status_changed", restaurantId: common.restaurantId, entityId: common.orderId, timestamp: current.updatedAt, payload: { orderId: common.orderId, status: current.status, tableId: current.tableId } }); } catch { /* Committed bill remains valid if delivery is temporarily unavailable. */ }
    }
    if (outcome?.kind === "void") {
      revalidatePath(`${dashboard}/pos/bills`);
      return { success: true, message: outcome.result.refundPending ? "سفارش لغو شد و دریافت‌ها برای پیگیری برگشت وجه در صندوق ثبت شدند." : "سفارش لغو شد." };
    }
    return { success: true, message: "تغییر صورتحساب و سابقهٔ عملیات ثبت شد." };
  } catch (error) { return { success: false, message: error instanceof AppError ? error.message : "تغییر انجام نشد؛ اطلاعات و آخرین وضعیت صورتحساب را بررسی کنید و دوباره تلاش کنید." }; }
}
