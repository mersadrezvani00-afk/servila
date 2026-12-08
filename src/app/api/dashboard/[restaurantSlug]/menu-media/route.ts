import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";

import { auth } from "@/auth";
import { claimSecurityAttempt } from "@/lib/auth/security-throttle";
import { AppError, attachErrorResponseSource, withApiErrorHandling } from "@/lib/errors";
import { isMenuMediaKind, maxMenuMediaBytes } from "@/lib/menu-media";
import { matchesMenuMedia } from "@/lib/menu-media-files";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { requireRestaurantOwner } from "@/lib/tenant";

const maxRestaurantBytes = 64 * 1024 * 1024;
const maxPlatformBytes = 512 * 1024 * 1024;
type Context = { params: Promise<{ restaurantSlug: string }> };

const errorReply = (error: string, status: number) => NextResponse.json({ error }, { status });

async function readUpload(request: Request, length: number) {
  if (!request.body) return null;
  const data = Buffer.alloc(length);
  const reader = request.body.getReader();
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return offset === length ? data : null;
      if (offset + value.length > length) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      data.set(value, offset);
      offset += value.length;
    }
  } finally {
    reader.releaseLock();
  }
}

async function updateMedia(request: Request, { params }: Context) {
  try {
    const session = await auth();
    if (!session?.user?.id || session.user.isActive === false) return errorReply("ابتدا وارد حساب کاربری شوید.", 401);
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host;
    if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) return errorReply("درخواست معتبر نیست.", 403);

    const kind = url.searchParams.get("kind");
    const itemId = url.searchParams.get("item") || null;
    const previousId = url.searchParams.get("previous") || null;
    if (!isMenuMediaKind(kind) || (itemId && !/^[A-Za-z0-9_-]{1,64}$/.test(itemId)) || (!itemId && kind !== "VIDEO")) {
      return errorReply("آیتم یا نوع فایل معتبر نیست.", 400);
    }

    const { restaurantSlug } = await params;
    const { restaurant } = itemId ? await requireStaffFeatureAccess(restaurantSlug, "menu") : await requireRestaurantOwner(restaurantSlug);
    await assertRestaurantPlanFeature(prisma, restaurant.id, "menuSettings");
    if (itemId && !await prisma.menuItem.findFirst({ where: { id: itemId, restaurantId: restaurant.id }, select: { id: true } })) {
      return errorReply("آیتم پیدا نشد.", 404);
    }
    const slot = `${restaurant.id}:${itemId ?? "entry"}:${kind}`;

    let data: Buffer<ArrayBuffer> | null = null;
    if (request.method === "PUT") {
      const size = Number(request.headers.get("content-length"));
      if (!Number.isSafeInteger(size) || size < 1) return errorReply("اندازهٔ فایل مشخص نیست.", 411);
      if (size > maxMenuMediaBytes) return errorReply("حجم فایل باید حداکثر ۸ مگابایت باشد.", 413);
      const permitted = await claimSecurityAttempt({ scope: "menu-media-upload", identifier: session.user.id, limit: 30, windowMs: 3_600_000 });
      if (!permitted) return errorReply("تعداد بارگذاری‌ها زیاد است. کمی بعد تلاش کنید.", 429);
      data = await readUpload(request, size);
      if (!data || !matchesMenuMedia(kind, data)) return errorReply("فایل کامل نیست یا با قالب انتخاب‌شده سازگار نیست.", 400);
    }

    return await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended('servila:menu-media', 0))) AS media_lock`;
      const previous = await tx.menuMediaAsset.findUnique({ where: { slot }, select: { id: true, sizeBytes: true } });
      if ((previous?.id ?? null) !== previousId) return errorReply("فایل تغییر کرده است. صفحه را تازه کنید.", 409);
      if (!data) {
        if (previous) await tx.menuMediaAsset.delete({ where: { id: previous.id } });
        return NextResponse.json({ media: null });
      }
      const sizeBytes = data.byteLength;
      const [local, platform] = await Promise.all([
        tx.menuMediaAsset.aggregate({ where: { restaurantId: restaurant.id }, _sum: { sizeBytes: true } }),
        tx.menuMediaAsset.aggregate({ _sum: { sizeBytes: true } }),
      ]);
      const extraBytes = sizeBytes - (previous?.sizeBytes ?? 0);
      if ((local._sum.sizeBytes ?? 0) + extraBytes > maxRestaurantBytes || (platform._sum.sizeBytes ?? 0) + extraBytes > maxPlatformBytes) {
        return errorReply("ظرفیت ذخیرهٔ رسانه تکمیل شده است.", 413);
      }
      const id = randomUUID();
      const asset = await tx.menuMediaAsset.upsert({
        where: { slot }, create: { id, slot, restaurantId: restaurant.id, itemId, kind, sizeBytes, data },
        update: { id, sizeBytes, data }, select: { id: true, sizeBytes: true },
      });
      return NextResponse.json({ media: asset });
    }, { timeout: 15_000 });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof AppError) return attachErrorResponseSource(errorReply(error.message, error.status), error);
    throw error;
  }
}

export const PUT = withApiErrorHandling<Context>(updateMedia, { module: "upload" });
export const DELETE = withApiErrorHandling<Context>(updateMedia, { module: "upload" });
