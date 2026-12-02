import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  KDS_ORDER_STATUSES,
  canTransitionOrderStatus,
} from "@/lib/kitchen-order-status";
import { AppError } from "@/lib/errors";
import { cancelOrderWithPayments } from "@/lib/order-cancellation";
import { withPaymentTransaction } from "@/lib/payments/order-hold";
import { assertStaffPermission } from "@/lib/staff-permissions";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { publishScopedRealtimeEvent } from "@/lib/realtime";
import { scheduleNotification } from "@/lib/sms/notification-service";
import type { RestaurantAccess } from "@/lib/tenant";
import { KITCHEN_ACCESS_ROLES, requireKitchenAccess, validateRestaurantAccess } from "@/lib/tenant";

type UpdateOrderStatusResult = {
  success: boolean;
  message: string;
  errorCode?: string;
};

const updateOrderStatusSchema = z.object({
  restaurantSlug: z.string().trim().min(2).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  orderId: z.string().trim().cuid(),
  status: z.enum(KDS_ORDER_STATUSES),
});

function toString(value: FormDataEntryValue | null) {
  return typeof value === "string" ? value.trim() : "";
}

export async function updateOrderStatus(formData: FormData, authorizedAccess?: RestaurantAccess): Promise<UpdateOrderStatusResult> {
  const result = updateOrderStatusSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    orderId: toString(formData.get("orderId")),
    status: toString(formData.get("status")),
  });

  if (!result.success) {
    return { success: false, message: "درخواست تغییر وضعیت سفارش معتبر نیست.", errorCode: "INVALID_INPUT" };
  }

  const { restaurantSlug, orderId, status } = result.data;

  try {
    const access = authorizedAccess ?? await requireKitchenAccess(restaurantSlug);
    if (access.restaurant.slug !== restaurantSlug) throw new Error("Order not found.");
    if (access.isSuperAdmin) {
      return { success: false, message: "دسترسی مدیر کل برای عملیات آشپزخانه مجاز نیست.", errorCode: "FORBIDDEN" };
    }

    if (!authorizedAccess) await validateRestaurantAccess(access.restaurant.id, KITCHEN_ACCESS_ROLES);
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");

    const changedOrder = await withPaymentTransaction(
      async (transaction) => {
        if (status === "CANCELLED" || status === "REJECTED") {
          await assertStaffPermission(access, "cancelOrders", transaction);
          return cancelOrderWithPayments(transaction, { restaurantId: access.restaurant.id, orderId, actorUserId: access.user.id, status });
        }
        const order = await transaction.order.findFirst({
          where: { id: orderId, restaurantId: access.restaurant.id },
          select: { status: true, tableId: true, fulfillmentType: true, fulfilledAt: true, kitchenReleaseAt: true },
        });

        if (!order) throw new Error("Order not found.");

        const currentStatus = order.status;
        if (!canTransitionOrderStatus(currentStatus, status)) {
          throw new Error("Invalid order status transition.");
        }
        if (status !== currentStatus && order.kitchenReleaseAt && order.kitchenReleaseAt > new Date()) {
          throw new AppError({ code: "ORD_251", module: "order", status: 409, severity: "LOW", message: "هنوز زمان آماده‌سازی این پیش‌سفارش نرسیده است." });
        }

        if (currentStatus === status) {
          return {
            id: orderId,
            restaurantId: access.restaurant.id,
            tableId: order.tableId,
            status,
            changed: false,
            refundPending: false,
            updatedAt: new Date(),
          };
        }

        const handoff = currentStatus === "READY" && status === "COMPLETED" &&
          order.fulfillmentType !== "DELIVERY" && !order.fulfilledAt;
        const updated = await transaction.order.updateMany({
          where: { id: orderId, restaurantId: access.restaurant.id, status: order.status },
          data: { status, ...(handoff ? { fulfilledAt: new Date() } : {}) },
        });

        if (updated.count !== 1) {
          throw new Error("Order status changed. Refresh and try again.");
        }
        await transaction.auditLog.create({ data: { restaurantId: access.restaurant.id, actorUserId: access.user.id, action: "order.status_changed", entityType: "Order", entityId: orderId, metadata: { from: currentStatus, to: status } } });

        const result = await transaction.order.findFirstOrThrow({
          where: { id: orderId, restaurantId: access.restaurant.id },
          select: {
            id: true,
            restaurantId: true,
            tableId: true,
            status: true,
            updatedAt: true,
          },
        });

        return { ...result, changed: true, refundPending: false };
      },
    );

    revalidatePath(`/dashboard/${restaurantSlug}/orders`);
    revalidatePath(`/kitchen/${restaurantSlug}`);
    revalidatePath(`/dashboard/${restaurantSlug}`);
    if (status === "CANCELLED" || status === "REJECTED") revalidatePath(`/dashboard/${restaurantSlug}/pos/bills`);

    if (changedOrder.changed) {
      await publishScopedRealtimeEvent({
        entity: "order",
        type: "order.status_changed",
        restaurantId: changedOrder.restaurantId,
        entityId: changedOrder.id,
        payload: {
          orderId: changedOrder.id,
          tableId: changedOrder.tableId,
          status: changedOrder.status,
        },
        timestamp: changedOrder.updatedAt,
      });
      if (changedOrder.status === "READY") {
        scheduleNotification({
          entityId: changedOrder.id,
          restaurantId: changedOrder.restaurantId,
          type: "ORDER_READY",
        });
      }
    }

    return { success: true, message: changedOrder.refundPending ? "سفارش بسته شد و دریافت‌ها برای پیگیری برگشت وجه در صندوق ثبت شدند." : "وضعیت سفارش به‌روزرسانی شد." };
  } catch (error) {
    if (error instanceof AppError && ["SYS_403", "NOT_FOUND", "INVALID_TRANSITION", "ORD_251"].includes(error.code)) return { success: false, message: error.message, errorCode: error.code };
    if (error instanceof AppError && error.code === "SUB_403") {
      return {
        success: false,
        message: "این قابلیت در پلن فعلی شما فعال نیست. برای استفاده، پلن را ارتقا دهید.",
        errorCode: "UPGRADE_REQUIRED",
      };
    }

    if (error instanceof Error && error.message === "Invalid order status transition.") {
      return { success: false, message: "این تغییر وضعیت برای سفارش مجاز نیست.", errorCode: "INVALID_TRANSITION" };
    }

    if (error instanceof Error && error.message === "Order status changed. Refresh and try again.") {
      return { success: false, message: "وضعیت سفارش هم‌زمان تغییر کرده است. دوباره تلاش کنید.", errorCode: "CONCURRENT_UPDATE" };
    }

    if (error instanceof Error && error.message === "Order not found.") {
      return { success: false, message: "سفارش پیدا نشد یا به این رستوران تعلق ندارد.", errorCode: "NOT_FOUND" };
    }

    console.error("[update-order-status]", error);
    return { success: false, message: "Unexpected error occurred", errorCode: "UNEXPECTED_ERROR" };
  }
}
