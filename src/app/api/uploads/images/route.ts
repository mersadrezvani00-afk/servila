import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { assertStaffPermission } from "@/lib/staff-permissions";
import { AppError, attachErrorResponseSource, withApiErrorHandling } from "@/lib/errors";
import {
  requireAdminCrossTenantAccess,
  requireRestaurantAccess,
} from "@/lib/tenant";

export const runtime = "nodejs";

const maxUploadSizeInBytes = 5 * 1024 * 1024;
const maxUploadRequestSizeInBytes = maxUploadSizeInBytes + 256 * 1024;
const allowedMimeTypes: Record<string, string> = {
  "image/gif": "gif",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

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

    const formData = await request.formData();
    const file = formData.get("file");
    const restaurantSlug = formData.get("restaurantSlug")?.toString().trim();
    let tenantDirectory = "admin";
    if (restaurantSlug) {
      const access = await requireRestaurantAccess(restaurantSlug);
      await assertStaffPermission(access, "menu");
      tenantDirectory = access.restaurant.id;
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

    if (!allowedMimeTypes[file.type]) {
      return NextResponse.json({ error: "فرمت تصویر پشتیبانی نمی‌شود." }, { status: 400 });
    }

    if (file.size > maxUploadSizeInBytes) {
      return NextResponse.json({ error: "حجم تصویر نباید بیشتر از ۵ مگابایت باشد." }, { status: 400 });
    }

    const extension = allowedMimeTypes[file.type];
    const fileName = `${randomUUID()}.${extension}`;
    const uploadDirectory = path.join(
      process.cwd(),
      "public",
      "uploads",
      "images",
      tenantDirectory,
    );
    const uploadPath = path.join(uploadDirectory, fileName);

    await mkdir(uploadDirectory, { recursive: true });
    await writeFile(uploadPath, Buffer.from(await file.arrayBuffer()));

    return NextResponse.json({
      url: `/uploads/images/${tenantDirectory}/${fileName}`,
    });
  } catch (error) {
    if (error instanceof AppError) return attachErrorResponseSource(NextResponse.json({ error: error.message }, { status: error.status }), error);
    console.error("[image-upload]", error);
    return NextResponse.json({ error: "بارگذاری تصویر انجام نشد." }, { status: 500 });
  }
}

export const POST = withApiErrorHandling(handlePost, { module: "upload" });
