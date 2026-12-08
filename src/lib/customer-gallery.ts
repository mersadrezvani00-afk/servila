import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import sharp from "sharp";
import { z } from "zod";
import { customerError } from "./customer-auth";
import { prisma } from "./prisma";
import { publicMenuEnabled, publicMenuGate, publicRestaurantWhere } from "./public-menu-access";

export const galleryFileLimit = 3_000_000;
export const galleryReasons = { privacy: "نقض حریم خصوصی", unrelated: "نامرتبط", offensive: "محتوای نامناسب", other: "دلیل دیگر" };
export const galleryReaction = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("like"), browser: z.uuid(), liked: z.boolean() }),
  z.object({ kind: z.literal("comment"), browser: z.uuid(), comment: z.string().trim().min(1).max(250) }),
  z.object({ kind: z.literal("report"), browser: z.uuid(), reason: z.enum(["privacy", "unrelated", "offensive", "other"]) }),
]);

export async function publicGalleryRestaurant(slug: string) {
  const [platform, restaurant] = await Promise.all([
    prisma.platformSetting.findUnique({ where: { key: "platform" }, select: publicMenuGate }),
    prisma.restaurant.findFirst({ where: publicRestaurantWhere(slug), select: { id: true, slug: true, name: true } }),
  ]);
  return publicMenuEnabled(platform) ? restaurant : null;
}

export async function storeCustomerPhoto(restaurantId: string, orderId: string, file: File, caption: string) {
  if (!(file instanceof File) || file.size < 1 || file.size > galleryFileLimit || caption.length > 250) {
    throw customerError("عکس حداکثر ۳ مگابایت و توضیح حداکثر ۲۵۰ نویسه باشد.");
  }
  let image: Buffer;
  try {
    const input = sharp(Buffer.from(await file.arrayBuffer()), { failOn: "error", limitInputPixels: 16_000_000 });
    const metadata = await input.metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format ?? "") || (metadata.pages ?? 1) > 1) throw new Error("unsupported format");
    image = await input.rotate().resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
    if (image.byteLength > 750_000) throw new Error("large resized image");
  } catch {
    throw customerError("عکس JPG، PNG یا WebP با اندازهٔ قابل قبول انتخاب کنید.");
  }
  try {
    return await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Restaurant" WHERE id=${restaurantId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "orders" WHERE id=${orderId} AND "restaurantId"=${restaurantId} FOR UPDATE`;
      const saved = await tx.customerGalleryPhoto.findFirst({ where: { orderId, restaurantId, status: { in: ["PENDING", "PUBLISHED"] } }, select: { id: true } });
      if (saved) throw customerError("برای این سفارش یک عکس در گالری یا در صف بررسی است.", 409);
      if (await tx.customerGalleryPhoto.count({ where: { orderId, restaurantId } }) >= 3) throw customerError("سقف ارسال عکس برای این سفارش تکمیل شده است.", 409);
      if (await tx.customerGalleryPhoto.count({ where: { restaurantId, status: "PENDING" } }) >= 200) throw customerError("صف بررسی این مجموعه پر است.", 409);
      return tx.customerGalleryPhoto.create({ data: { restaurantId, orderId, image: new Uint8Array(image), caption }, select: { id: true } });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw customerError("برای این سفارش یک عکس ثبت شده است.", 409);
    throw error;
  }
}

export async function setGalleryReaction(restaurantId: string, photoId: string, input: z.infer<typeof galleryReaction>) {
  const browserKey = createHash("sha256").update(`${photoId}:${input.browser}`).digest("hex");
  return prisma.$transaction(async tx => {
    const valid = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "CustomerGalleryPhoto" WHERE id=CAST(${photoId} AS uuid) AND "restaurantId"=${restaurantId} AND status='PUBLISHED' FOR UPDATE`;
    if (!valid.length) throw customerError("عکس در دسترس نیست.", 404);
    const where = { photoId_browserKey: { photoId, browserKey } };
    const existing = await tx.customerGalleryResponse.findUnique({ where, select: { reportAt: true, comment: true } });
    if (input.kind === "report" && existing?.reportAt) return { saved: true };
    if (input.kind === "comment" && existing?.comment) throw customerError("یک نظر برای این عکس ثبت شده است.", 409);
    const data = input.kind === "like" ? { liked: input.liked } : input.kind === "comment" ? { comment: input.comment } : { reportReason: input.reason, reportAt: new Date() };
    await tx.customerGalleryResponse.upsert({ where, create: { photoId, browserKey, ...data }, update: data });
    return { saved: true, likes: input.kind === "like" ? await tx.customerGalleryResponse.count({ where: { photoId, liked: true } }) : undefined };
  });
}
