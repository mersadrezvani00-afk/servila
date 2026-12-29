import { planEntitlementWhere } from "@/lib/subscriptions";
import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, open, readdir, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

import { AppError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

const imageFormats = new Map([["image/gif", "gif"], ["image/jpeg", "jpeg"], ["image/png", "png"], ["image/webp", "webp"]]);
const maxPixels = 16_000_000;
const maxFrames = 60;
export const maxImageBytes = 5 * 1024 * 1024;
const mib = 1024 * 1024;
const storageRefreshMs = 15 * 60_000;

function uploadError(message: string, status: number) {
  return new AppError({ code: status === 413 ? "UPL_413" : "UPL_400", message, module: "upload", severity: "LOW", status, retryable: false });
}

export async function decodeUpload(file: File) {
  const format = imageFormats.get(file.type);
  if (!format) throw uploadError("فرمت تصویر پشتیبانی نمی‌شود.", 400);
  if (file.size > maxImageBytes) throw uploadError("حجم تصویر نباید بیشتر از ۵ مگابایت باشد.", 413);

  try {
    const image = sharp(Buffer.from(await file.arrayBuffer()), { animated: true, limitInputPixels: maxPixels, failOn: "error" });
    const { format: detected, width, height, pageHeight, pages = 1 } = await image.metadata();
    if (detected !== format || !width || !height || pages > maxFrames || width * (pageHeight ?? height) * pages > maxPixels) {
      throw new Error("Unsupported image dimensions or format.");
    }
    if (pages === 1) image.autoOrient();
    const safe = await image.webp({ quality: 82, effort: 2 }).toBuffer();
    if (safe.length > maxImageBytes) throw new Error("The decoded image exceeds the file limit.");
    return safe;
  } catch {
    throw uploadError("فایل باید تصویر سالم با اندازهٔ قابل پشتیبانی باشد.", 400);
  }
}

export async function storeUpload(restaurantId: string | null, image: Buffer) {
  const scope = restaurantId ?? "admin";
  const root = path.join(process.cwd(), "public", "uploads", "images");
  const directory = path.join(root, scope);
  const staging = path.join(process.cwd(), "output", "image-staging");
  const fileName = `${randomUUID()}.webp`;
  const destination = path.join(directory, fileName);
  const stagedPath = path.join(staging, `${fileName}.part`);
  let staged = false;
  let published = false;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended('servila:image-storage', 0))) AS upload_lock`;
      const subscription = restaurantId ? await tx.subscription.findFirst({
        where: { restaurantId, ...planEntitlementWhere() },
        orderBy: { createdAt: "desc" }, select: { plan: { select: { maxImages: true } } },
      }) : null;
      const maxFiles = Math.min(subscription?.plan.maxImages ?? 500, 500);
      const maxTotalBytes = (restaurantId ? 150 : 250) * mib;
      await mkdir(directory, { recursive: true });
      const files = (await readdir(directory, { withFileTypes: true })).filter((entry) => entry.isFile());
      if (files.length >= maxFiles) throw uploadError("سهمیهٔ تعداد تصاویر تکمیل شده است.", 413);

      let total = image.length;
      for (const entry of files) {
        total += (await stat(path.join(directory, entry.name))).size;
        if (total > maxTotalBytes) throw uploadError("سهمیهٔ فضای ذخیرهٔ تصاویر تکمیل شده است.", 413);
      }
      const totalLimit = Number(process.env.IMAGE_STORAGE_LIMIT_MIB ?? "1024");
      const globalLimit = BigInt(Number.isSafeInteger(totalLimit) && totalLimit > 0 && totalLimit <= 131072 ? totalLimit : 1024) * BigInt(mib);
      const usage = await tx.imageStorageBudget.findUnique({ where: { id: "menu-images" } });
      const measuredAt = new Date();
      const remeasure = !usage || measuredAt.valueOf() - usage.measuredAt.valueOf() >= storageRefreshMs;
      const usedBytes = remeasure ? await measureStorage(root, globalLimit) : usage.usedBytes;
      const bytesAfter = usedBytes + BigInt(image.length);
      if (bytesAfter > globalLimit) throw uploadError("ظرفیت ذخیرهٔ تصاویر سرویلا تکمیل شده است.", 413);

      const budget = { usedBytes: bytesAfter, measuredAt: remeasure ? measuredAt : usage.measuredAt };
      await tx.imageStorageBudget.upsert({ where: { id: "menu-images" }, update: budget, create: { ...budget, id: "menu-images" } });
      await mkdir(staging, { recursive: true });
      const file = await open(stagedPath, "wx", 0o644);
      staged = true;
      try { await file.writeFile(image); } finally { await file.close(); }
      await rename(stagedPath, destination);
      published = true;
    }, { timeout: 15_000 });
  } catch (error) {
    if (published) await unlink(destination).catch(() => undefined);
    throw error;
  } finally {
    if (staged && !published) await unlink(stagedPath).catch(() => undefined);
  }

  return `/uploads/images/${scope}/${fileName}`;
}

async function measureStorage(root: string, limit: bigint) {
  let total = BigInt(0);
  for (const scope of await readdir(root, { withFileTypes: true })) {
    if (scope.isFile()) total += BigInt((await stat(path.join(root, scope.name))).size);
    if (!scope.isDirectory()) continue;
    for (const file of await readdir(path.join(root, scope.name), { withFileTypes: true })) {
      if (!file.isFile()) continue;
      total += BigInt((await stat(path.join(root, scope.name, file.name))).size);
      if (total >= limit) return total;
    }
  }
  return total;
}
