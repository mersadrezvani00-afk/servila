import { NextResponse } from "next/server";

import { auth } from "@/auth";
import {
  withApiErrorHandling,
} from "@/lib/errors";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";
import { getPersistentErrorSnapshot } from "@/lib/operations-observability";

async function handleGet() {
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
  await requireAdminCrossTenantAccess(
    "Read cross-tenant error logs through admin API",
  );

  const intelligence = await getPersistentErrorSnapshot();
  return NextResponse.json(
    {
      ...intelligence,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}

export const GET = withApiErrorHandling(handleGet, {
  module: "system",
  trackHealth: false,
});
