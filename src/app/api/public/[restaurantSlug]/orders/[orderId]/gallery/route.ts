import { NextResponse } from "next/server";
import { z } from "zod";
import { customerError } from "@/lib/customer-auth";
import { galleryFileLimit } from "@/lib/customer-gallery";
import { submitTrackedGalleryPhoto } from "@/lib/customer-orders";
import { withApiErrorHandling } from "@/lib/errors";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";

export const POST = withApiErrorHandling<{ params: Promise<{ restaurantSlug: string; orderId: string }> }>(async (request, context) => {
  const { restaurantSlug, orderId } = await context.params;
  z.cuid().parse(orderId);
  const length = Number(request.headers.get("content-length"));
  if (!Number.isSafeInteger(length) || length <= 0 || length > galleryFileLimit + 16384) throw customerError("حجم ارسال عکس بیش از حد مجاز یا نامشخص است.", 413);
  const ip = clientIpFromHeaders(request.headers);
  const rate = await checkRateLimit({ scope: "gallery-upload", identifier: `${restaurantSlug}:${ip === "unknown" ? orderId : ip}`, limit: 10, windowMs: 60 * 60_000 });
  if (!rate.allowed) throw customerError("سقف ارسال در این ساعت تکمیل شده است.", 429);
  const data = await request.formData().catch(() => null);
  const input = z.object({ token: z.string().max(100), file: z.instanceof(File), caption: z.string().trim().max(250) }).safeParse({
    token: data?.get("token"), file: data?.get("file"), caption: data?.get("caption"),
  });
  if (!input.success || data?.get("consent") !== "yes") throw customerError("فایل، توضیح و اجازهٔ انتشار را بررسی کنید.");
  await submitTrackedGalleryPhoto(restaurantSlug, orderId, input.data.token, input.data.file, input.data.caption);
  return NextResponse.json({ submitted: true }, { headers: { "Cache-Control": "private, no-store" } });
}, { module: "order", trackHealth: false });
