import { NextResponse } from "next/server";

import { auth } from "@/auth";
import { getPlatformSmsRuntimeConfig } from "@/lib/sms/platform-config";
import { getSMSGlobalState } from "@/lib/sms/global-state";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const session = await auth();
  if (session?.user?.role !== "SUPER_ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const restaurantId = new URL(request.url).searchParams.get("restaurantId");
  if (!restaurantId) {
    return NextResponse.json(
      { error: "restaurantId is required" },
      { status: 400 },
    );
  }

  const [sms, platform] = await Promise.all([
    getSMSGlobalState(restaurantId),
    getPlatformSmsRuntimeConfig(),
  ]);
  return NextResponse.json(
    {
      final: {
        enabled: sms.fullyEnabled,
        reason: sms.reason ?? null,
      },
      plan: { enabled: sms.planEnabled },
      platform: {
        configured: Boolean(
          platform.username &&
            platform.password &&
            (platform.source === "environment" || platform.baseNumber),
        ),
        enabled: platform.enabled,
        provider: platform.provider,
      },
      restaurant: {
        credentialsConfigured: sms.providerConfigured,
        enabled: sms.restaurantEnabled,
      },
      restaurantId,
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    },
  );
}
