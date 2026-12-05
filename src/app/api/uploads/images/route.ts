import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { claimSecurityAttempt } from "@/lib/auth/security-throttle";
import { decodeUpload, maxImageBytes, storeUpload } from "@/lib/image-upload";
import { assertStaffPermission } from "@/lib/staff-permissions";
import { AppError, attachErrorResponseSource, withApiErrorHandling } from "@/lib/errors";
import {
  requireAdminCrossTenantAccess,
  requireRestaurantAccess,
} from "@/lib/tenant";

export const runtime = "nodejs";

const maxUploadRequestSizeInBytes = maxImageBytes + 256 * 1024;

async function handlePost(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id || session.user.isActive === false) {
      return NextResponse.json({ error: "ابتدا وارد حساب کاربری شوید." }, { status: 401 });
    }

    const contentLengthHeader = request.headers.get("content-length");
    const contentLength = contentLengthHeader ? Number(contentLengthHeader) : Number.NaN;
    if (!Number.isSafeInteger(contentLength) || contentLength <= 0) {
      return NextResponse.json(
        { error: "Content-Length is required for uploads." },
        { status: 411 },
      );
    }
    if (contentLength > maxUploadRequestSizeInBytes) {
      return NextResponse.json(
        { error: "Upload request is too large." },
        { status: 413 },
      );
    }

    const permitted = await claimSecurityAttempt({ scope: "image-upload-user", identifier: session.user.id, limit: 60, windowMs: 3_600_000 });
    if (!permitted) return NextResponse.json({ error: "تعداد بارگذاری‌ها زیاد است. کمی بعد دوباره تلاش کنید." }, { status: 429 });

    const formData = await request.formData();
    const file = formData.get("file");
    const restaurantSlug = formData.get("restaurantSlug")?.toString().trim();
    let restaurantId: string | null = null;
    if (restaurantSlug) {
      const access = await requireRestaurantAccess(restaurantSlug);
      await assertStaffPermission(access, "menu");
      restaurantId = access.restaurant.id;
    } else if (session.user.role === "SUPER_ADMIN") {
      await requireAdminCrossTenantAccess(
        "Upload an image before assigning it to a restaurant",
      );
    } else {
      return NextResponse.json(
        { error: "Restaurant scope is required." },
        { status: 403 },
      );
    }

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "فایل تصویر ارسال نشده است." }, { status: 400 });
    }

    const tenantPermitted = await claimSecurityAttempt({ scope: "image-upload-restaurant", identifier: restaurantId ?? "admin", limit: 120, windowMs: 3_600_000 });
    if (!tenantPermitted) return NextResponse.json({ error: "تعداد بارگذاری‌ها زیاد است. کمی بعد دوباره تلاش کنید." }, { status: 429 });
    const image = await decodeUpload(file);
    return NextResponse.json({ url: await storeUpload(restaurantId, image) });
  } catch (error) {
    if (error instanceof AppError) return attachErrorResponseSource(NextResponse.json({ error: error.message }, { status: error.status }), error);
    console.error("[image-upload]", error);
    return NextResponse.json({ error: "بارگذاری تصویر انجام نشد." }, { status: 500 });
  }
}

export const POST = withApiErrorHandling(handlePost, { module: "upload" });
