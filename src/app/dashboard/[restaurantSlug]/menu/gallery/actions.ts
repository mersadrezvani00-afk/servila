"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner } from "@/lib/tenant";

export async function moderateGallery(slug: string, photoId: string, form: FormData) {
  const { restaurant, user } = await requireRestaurantOwner(slug);
  const input = z.object({
    photoId: z.uuid(),
    action: z.enum(["publish", "reject", "remove", "publish-comment", "hide-comment", "resolve-report"]),
    browserKey: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  }).safeParse({ photoId, action: form.get("operation"), browserKey: form.get("browserKey") ?? undefined });
  if (!input.success) return { success: false, message: "عملیات بررسی معتبر نیست." };
  const { action, browserKey } = input.data;
  const now = new Date();
  const saved = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "CustomerGalleryPhoto" WHERE id=CAST(${photoId} AS uuid) AND "restaurantId"=${restaurant.id} FOR UPDATE`;
    const where = { id: photoId, restaurantId: restaurant.id };
    const current = await tx.customerGalleryPhoto.findFirst({ where, select: { status: true } });
    if (!current) return false;
    if (action === "publish" && current.status === "PENDING") {
      await tx.customerGalleryPhoto.update({ where, data: { status: "PUBLISHED", moderatedAt: now } });
    } else if ((action === "reject" && current.status === "PENDING") || (action === "remove" && current.status === "PUBLISHED")) {
      await tx.customerGalleryPhoto.update({ where, data: { status: action === "reject" ? "REJECTED" : "REMOVED", image: null, caption: "", moderatedAt: now } });
      await tx.customerGalleryResponse.deleteMany({ where: { photoId } });
    } else if (browserKey && current.status === "PUBLISHED") {
      const response = await tx.customerGalleryResponse.findUnique({ where: { photoId_browserKey: { photoId, browserKey } }, select: { comment: true, reportAt: true, reportResolvedAt: true } });
      if (!response) return false;
      const target = { photoId_browserKey: { photoId, browserKey } };
      if (action === "resolve-report" && response.reportAt && !response.reportResolvedAt) {
        await tx.customerGalleryResponse.update({ where: target, data: { reportResolvedAt: now } });
      } else if ((action === "publish-comment" || action === "hide-comment") && response.comment) {
        await tx.customerGalleryResponse.update({ where: target, data: { commentPublishedAt: action === "publish-comment" ? now : null } });
      } else return false;
    } else return false;
    await tx.auditLog.create({ data: {
      restaurantId: restaurant.id, actorUserId: user.id, entityType: "CustomerGalleryPhoto", entityId: photoId,
      action: `gallery.${action}`,
    } });
    return true;
  });
  if (!saved) return { success: false, message: "محتوا یا وضعیت آن تغییر کرده است." };
  revalidatePath(`/dashboard/${restaurant.slug}/menu/gallery`);
  revalidatePath(`/m/${restaurant.slug}/gallery`);
  return { success: true, message: "نتیجهٔ بررسی ذخیره شد." };
}
