"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { deliveryPolygonSchema } from "@/lib/delivery-geo";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { restaurantOperations } from "@/lib/restaurant-operation-options";
import { requireRestaurantOwner } from "@/lib/tenant";

export async function saveDeliveryPolygon(slug: string, zoneId: string, version: string, form: FormData) {
  const { restaurant, user } = await requireRestaurantOwner(slug);
  await assertRestaurantPlanFeature(prisma, restaurant.id, "orders");
  const priority = z.number().int().min(0).max(100).safeParse(Number(form.get("priority")));
  const input = String(form.get("polygon") ?? "");
  if (!priority.success || input.length > 6000) return { success: false, message: "محدوده یا اولویت را بررسی کنید." };
  let points: unknown;
  try { points = JSON.parse(input); } catch { return { success: false, message: "مختصات محدوده معتبر نیست." }; }
  const polygon = z.union([z.tuple([]), deliveryPolygonSchema]).safeParse(points);
  if (!polygon.success) return { success: false, message: "ناحیه باید دست‌کم سه نقطهٔ مجزا و بدون تقاطع داشته باشد." };
  const saved = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Restaurant" WHERE id=${restaurant.id} FOR UPDATE`;
    const row = await tx.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { operationsSettings: true, updatedAt: true } });
    if (row.updatedAt.toISOString() !== version) return false;
    const settings = restaurantOperations(row.operationsSettings);
    const zone = settings.deliveryZones.find(zone => zone.id === zoneId);
    if (!zone) return false;
    if (polygon.data.length) zone.polygon = polygon.data;
    else delete zone.polygon;
    zone.priority = priority.data;
    await tx.restaurant.update({ where: { id: restaurant.id }, data: { operationsSettings: settings } });
    await tx.auditLog.create({ data: { restaurantId: restaurant.id, actorUserId: user.id, action: "delivery.polygon_updated", entityType: "Restaurant", entityId: restaurant.id,
      metadata: { zoneId, vertexCount: polygon.data.length, priority: priority.data },
    } });
    return true;
  });
  if (!saved) return { success: false, message: "تنظیمات هم‌زمان عوض شده است. صفحه را تازه کنید." };
  revalidatePath(`/dashboard/${restaurant.slug}/operations/delivery-map`);
  return { success: true, message: "محدوده و اولویت روی نقشه ذخیره شد." };
}
