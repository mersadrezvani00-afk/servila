import { NextResponse } from "next/server";
import { z } from "zod";

import { auth } from "@/auth";
import { getPersistentAlertSnapshot, resolvePersistentAlert } from "@/lib/operations-observability";
import { withApiErrorHandling } from "@/lib/errors";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";

const resolveAlertSchema = z.object({
  alertId: z.string().trim().min(1).max(120),
});

async function authorizeAdmin() {
  const session = await auth();
  if (!session?.user?.id || session.user.isActive === false) {
    return NextResponse.json(
      { success: false, message: "Unauthorized" },
      { status: 401 },
    );
  }
  if (session.user.role !== "SUPER_ADMIN") {
    return NextResponse.json(
      { success: false, message: "Forbidden" },
      { status: 403 },
    );
  }
  return null;
}

async function handleGet() {
  const unauthorized = await authorizeAdmin();
  if (unauthorized) return unauthorized;
  await requireAdminCrossTenantAccess(
    "Read cross-tenant alerts through admin API",
  );

  return NextResponse.json(await getPersistentAlertSnapshot(), {
    headers: { "Cache-Control": "no-store" },
  });
}

async function handlePost(request: Request) {
  const unauthorized = await authorizeAdmin();
  if (unauthorized) return unauthorized;
  const actor = await requireAdminCrossTenantAccess(
    "Resolve a cross-tenant alert through admin API",
  );

  const parsed = resolveAlertSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, message: "Invalid alert identifier." },
      { status: 400 },
    );
  }

  if (!await resolvePersistentAlert(parsed.data.alertId, actor.id)) {
    return NextResponse.json(
      { success: false, message: "Alert is no longer active." },
      { status: 404 },
    );
  }

  return NextResponse.json({
    success: true,
    message: "Alert marked as resolved.",
    ...await getPersistentAlertSnapshot(),
  });
}

export const GET = withApiErrorHandling(handleGet, {
  module: "system",
  trackHealth: false,
});

export const POST = withApiErrorHandling(handlePost, {
  module: "system",
  trackHealth: false,
});
