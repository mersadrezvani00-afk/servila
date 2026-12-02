import { NextResponse } from "next/server";
import { withApiErrorHandling } from "@/lib/errors";
import { runCustomerCampaigns } from "@/lib/customer-campaigns";
import { validCustomerCampaignCronSecret } from "@/lib/customer-campaign-cron-auth";
import { withOperationalHeartbeat } from "@/lib/operations-health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withApiErrorHandling(async (request: Request) => {
  if (!validCustomerCampaignCronSecret(request.headers.get("authorization"), process.env.CUSTOMER_CAMPAIGN_CRON_SECRET)) return NextResponse.json({ success: false, message: "دسترسی مجاز نیست." }, { status: 401 });
  const data = await withOperationalHeartbeat("customer-campaigns", () => runCustomerCampaigns({ scope: { type: "system", explicitOverride: true } }), value => ({ sent: value.sent, failed: value.failed, unknown: value.unknown }));
  return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
}, { module: "restaurant", trackHealth: false });
