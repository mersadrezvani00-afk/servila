import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { withApiErrorHandling } from "@/lib/errors";
import { runPaymentRecoveryScan } from "@/lib/payments/recovery";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";

function validCronSecret(request: Request) {
  const expected = process.env.PAYMENT_RECOVERY_CRON_SECRET?.trim();
  if (!expected) return false;
  const authorization = request.headers.get("authorization") ?? "";
  return authorization === `Bearer ${expected}`;
}

async function handlePost(request: Request) {
  const session = await auth();
  const admin =
    session?.user?.id &&
    session.user.isActive !== false &&
    session.user.role === "SUPER_ADMIN";
  if (!admin && !validCronSecret(request)) {
    return NextResponse.json(
      { success: false, message: "Unauthorized" },
      { status: 401 },
    );
  }
  if (admin) {
    await requireAdminCrossTenantAccess(
      "Run platform-wide payment recovery scan",
    );
  } else {
    await prisma.auditLog.create({
      data: {
        action: "tenant.system_override",
        entityId: "platform",
        entityType: "TenantScope",
        metadata: {
          reason: "Scheduled platform-wide payment recovery scan",
          scope: "all_restaurants",
        },
      },
    });
  }

  const result = await runPaymentRecoveryScan({ force: true });
  return NextResponse.json({
    success: true,
    message: "Payment recovery scan completed.",
    data: result,
  });
}

export const POST = withApiErrorHandling(handlePost, {
  module: "payment",
  trackHealth: false,
});
