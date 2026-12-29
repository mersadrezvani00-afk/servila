"use server";
import { revalidatePath } from "next/cache";
import { requireRestaurantOwner } from "@/lib/tenant";
import { assertStaffPermission, requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { AppError } from "@/lib/errors";
import { withPosCollectionTransaction } from "@/lib/pos-bills";
import { registerLink, requestJob, reconcileJob } from "@/lib/device-jobs";
import { prisma } from "@/lib/prisma";
import { recentCaller, notifyDeviceChange } from "@/lib/realtime";
import { publishScopedRealtimeEvent } from "@/lib/realtime";

export async function lastCaller(slug: string) {
  const access = await requireStaffFeatureAccess(slug, "pos");
  if (access.isSuperAdmin) return null;
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
  return recentCaller(access.restaurant.id);
}
function error(e: unknown) {
  return {
    success: false,
    message:
      e instanceof AppError ? e.message : "عملیات انجام نشد. شناسه، اطلاعات تکراری و وضعیت دستگاه را بررسی کنید.",
  };
}
export async function connectDevice(_: { token?: string; message: string }, form: FormData) {
  const slug = String(form.get("restaurantSlug"));
  const access = await requireRestaurantOwner(slug);
  if (access.isSuperAdmin) return error(null);
  try {
    const { token } = await withPosCollectionTransaction((tx) =>
      registerLink(tx, access.restaurant.id, access.user.id, {
        label: form.get("label"),
        kind: form.get("kind"),
        categoryIds: form.getAll("categoryIds"),
      }),
    );
    notifyDeviceChange(access.restaurant.id);
    if (form.get("kind") === "MANUAL")
      return { message: "کارت‌خوان مستقل اضافه شد. برای ثبت شمارهٔ پیگیری، فاکتور را انتخاب کنید." };
    return { token, message: "کلید را در رایانهٔ صندوق ذخیره کنید. پس از خروج از این صفحه دوباره نمایش داده نمی‌شود." };
  } catch (e) {
    return error(e);
  }
}
export async function operateDevice(form: FormData) {
  const slug = String(form.get("restaurantSlug")),
    access = await requireStaffFeatureAccess(slug, "payments");
  if (access.isSuperAdmin) return error(null);
  const restaurantId = access.restaurant.id,
    actorId = access.user.id,
    op = form.get("op");
  try {
    const changed = await withPosCollectionTransaction(async (tx) => {
      await assertStaffPermission(access, "payments", tx);
      const deviceId = String(form.get("deviceId"));
      if (op === "revoke") {
        if (
          !(await tx.restaurantUser.findFirst({
            where: { restaurantId, userId: actorId, role: "RESTAURANT_OWNER", isActive: true },
          }))
        )
          throw Error();
        await tx.deviceLink.update({
          where: { id: deviceId, restaurantId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.deviceJob.updateMany({
          where: { restaurantId, deviceId, status: "WAITING" },
          data: { pendingOrderId: null, status: "CANCELLED" },
        });
        return;
      }
      await assertRestaurantPlanFeature(tx, restaurantId, "orders");
      if (op === "request") {
        await requestJob(tx, restaurantId, actorId, {
          requestKey: form.get("requestKey"),
          deviceId,
          orderId: form.get("orderId"),
          expectedRial: form.has("expectedRial") ? Number(form.get("expectedRial")) : undefined,
        });
        return;
      }
      if (!["paid", "cancel"].includes(String(op)) || form.get("confirmed") !== "on") throw Error();
      return reconcileJob(
        tx,
        restaurantId,
        actorId,
        String(form.get("jobId")),
        op === "paid",
        String(form.get("reference") ?? "").trim(),
      );
    });
    notifyDeviceChange(restaurantId);
    if (changed) {
      revalidatePath("/dashboard/" + slug + "/pos", "layout");
      revalidatePath("/dashboard/" + slug + "/orders");
      await publishScopedRealtimeEvent({
        entity: "order",
        type: "order.updated",
        restaurantId,
        entityId: changed,
        timestamp: new Date(),
        payload: { orderId: changed },
      }).catch(() => {});
    }
    return {
      success: true,
      message: op === "request" ? "درخواست ثبت شد. وضعیت به‌صورت خودکار به‌روز می‌شود." : "نتیجه ثبت شد.",
    };
  } catch (e) {
    return error(e);
  }
}
