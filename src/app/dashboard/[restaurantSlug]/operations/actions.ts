"use server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner, requireAdminCrossTenantAccess, requireKitchenAccess } from "@/lib/tenant";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { assertStaffPermission } from "@/lib/staff-permissions";
import { restaurantOperationsSchema } from "@/lib/restaurant-operation-options";
import { AppError } from "@/lib/errors";
import type { ActionResult } from "@/lib/action-result";
export async function saveRestaurantOperations(form: FormData): Promise<ActionResult> {
  const slug = z.string().min(1).max(80).parse(form.get("restaurantSlug")), access = await requireRestaurantOwner(slug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("Configure restaurant operations", access.restaurant.id);
  try {
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
    const input = String(form.get("settings") ?? ""); if (input.length > 160000) throw new Error("TOO_LARGE");
    const settings = restaurantOperationsSchema.parse(JSON.parse(input));
    const minutes = z.number().int().min(0).max(10080).parse(Number(form.get("pauseMinutes") || 0));
    if (minutes > 0) settings.pausedUntil = new Date(Date.now() + minutes * 60_000).toISOString();
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Restaurant" WHERE id=${access.restaurant.id} FOR UPDATE`;
      const ids = settings.itemWindows.map(row => row.itemId);
      if (await tx.menuItem.count({ where: { restaurantId: access.restaurant.id, id: { in: ids } } }) !== ids.length) throw new Error("INVALID_ITEMS");
      const version = z.string().max(40).parse(form.get("version"));
      const changed = await tx.restaurant.updateMany({ where: { id: access.restaurant.id, updatedAt: new Date(version) }, data: { operationsSettings: settings } });
      if (changed.count !== 1) throw new Error("STALE_SETTINGS");
      await tx.auditLog.create({ data: { restaurantId: access.restaurant.id, actorUserId: access.user.id, action: "operations.settings_updated", entityType: "Restaurant", entityId: access.restaurant.id, metadata: { hoursEnabled: settings.hoursEnabled, zones: settings.deliveryZones.length, pausedUntil: settings.pausedUntil } } });
    }, { isolationLevel: "Serializable" });
    return { success: true, message: "ساعات، ظرفیت و محدوده‌های ارسال ذخیره شد." };
  } catch (error) { return { success: false, message: error instanceof AppError ? error.message : "تنظیمات ذخیره نشد؛ ساعت‌ها، مبلغ‌ها و آخرین تغییرات را بررسی و صفحه را تازه کنید." }; }
}
export async function assignDelivery(form: FormData): Promise<ActionResult> {
  const data = z.object({ slug: z.string().min(1).max(80), orderId: z.string().cuid(), courierId: z.string().cuid().or(z.literal("")), status: z.enum(["WAITING", "ASSIGNED", "OUT_FOR_DELIVERY", "DELIVERED"]), version: z.string().max(40) }).safeParse({ slug: form.get("restaurantSlug"), orderId: form.get("orderId"), courierId: form.get("courierId") ?? "", status: form.get("status"), version: form.get("version") });
  if (!data.success) return { success: false, message: "اطلاعات ارسال معتبر نیست." };
  const access = await requireKitchenAccess(data.data.slug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("Update delivery assignment", access.restaurant.id);
  try {
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders"); await assertStaffPermission(access, "delivery");
    await prisma.$transaction(async tx => {
      await assertStaffPermission(access, "delivery", tx);
      const order = await tx.order.findFirstOrThrow({ where: { id: data.data.orderId, restaurantId: access.restaurant.id, fulfillmentType: "DELIVERY" } });
      if (["CANCELLED", "REJECTED", "AWAITING_PAYMENT"].includes(order.status) || order.deliveryStatus === "DELIVERED") throw new Error("CLOSED");
      const allowed: Record<string, string[]> = { WAITING: ["WAITING", "ASSIGNED"], ASSIGNED: ["WAITING", "ASSIGNED", "OUT_FOR_DELIVERY"], OUT_FOR_DELIVERY: ["OUT_FOR_DELIVERY", "DELIVERED"] };
      if (!allowed[order.deliveryStatus ?? "WAITING"]?.includes(data.data.status)) throw new Error("INVALID_TRANSITION");
      if (data.data.status !== "WAITING" && !data.data.courierId) throw new Error("COURIER_REQUIRED");
      if (["OUT_FOR_DELIVERY", "DELIVERED"].includes(data.data.status) && !["READY", "COMPLETED"].includes(order.status)) throw new Error("NOT_READY");
      if (data.data.courierId && !await tx.restaurantUser.findFirst({ where: { restaurantId: access.restaurant.id, userId: data.data.courierId, isActive: true, user: { isActive: true } } })) throw new Error("INVALID_COURIER");
      const reassigned = order.courierUserId !== data.data.courierId;
      const continuing = order.deliveryStatus === "OUT_FOR_DELIVERY" && !reassigned;
      const changed = await tx.order.updateMany({
        where: { restaurantId: access.restaurant.id, id: order.id, updatedAt: new Date(data.data.version) },
        data: {
          courierUserId: data.data.status === "WAITING" ? null : data.data.courierId,
          deliveryStatus: data.data.status,
          courierStartedAt: data.data.status === "OUT_FOR_DELIVERY" ? (continuing ? order.courierStartedAt ?? new Date() : new Date()) : order.courierStartedAt,
          ...(data.data.status === "DELIVERED" ? { fulfilledAt: new Date() } : {}),
        },
      });
      if (changed.count !== 1) throw new Error("STALE_ORDER");
      if (data.data.status !== "OUT_FOR_DELIVERY" || reassigned) await tx.courierPosition.deleteMany({ where: { restaurantId: access.restaurant.id, orderId: order.id } });
      await tx.auditLog.create({ data: { restaurantId: access.restaurant.id, actorUserId: access.user.id, action: "delivery.updated", entityType: "Order", entityId: order.id, metadata: { from: order.deliveryStatus, status: data.data.status, courierId: data.data.courierId } } });
    }, { isolationLevel: "Serializable" });
    return { success: true, message: "مسئول و وضعیت ارسال به‌روز شد." };
  } catch (error) { return { success: false, message: error instanceof AppError ? error.message : "ارسال به‌روز نشد؛ مسئول باید عضو فعال همین رستوران باشد، ترتیب وضعیت رعایت شود و سفارش برای خروج آماده باشد." }; }
}
