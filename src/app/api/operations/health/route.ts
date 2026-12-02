import { NextResponse } from "next/server";
import { validCustomerCampaignCronSecret as validSecret } from "@/lib/customer-campaign-cron-auth";
import { getOperationsHealth } from "@/lib/operations-health";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(request: Request) {
  if (!validSecret(request.headers.get("authorization"), process.env.OPERATIONS_CRON_SECRET)) return NextResponse.json({ success: false }, { status: 401 });
  const health = await getOperationsHealth();
  return NextResponse.json(health, { status: health.status === "DOWN" ? 503 : 200, headers: { "Cache-Control": "private, no-store" } });
}
