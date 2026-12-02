import { NextResponse } from "next/server";
import { validCustomerCampaignCronSecret as validSecret } from "@/lib/customer-campaign-cron-auth";
import { getPersistentAlertSnapshot } from "@/lib/operations-observability";
import { withOperationalHeartbeat } from "@/lib/operations-health";
import { expireAbandonedOnlineOrders } from "@/lib/payments/recovery";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function POST(request: Request) {
  if (!validSecret(request.headers.get("authorization"), process.env.OPERATIONS_CRON_SECRET)) return NextResponse.json({ success: false }, { status: 401 });
  try {
    const counts = await withOperationalHeartbeat("operations", async () => {
      const { expiredOrders } = await expireAbandonedOnlineOrders();
      const snapshot = await getPersistentAlertSnapshot();
      if (!snapshot.observationSource.available) throw new Error("PERSISTENCE_UNAVAILABLE");
      return { open: snapshot.openCount, critical: snapshot.openCriticalCount, expiredOrders };
    });
    return NextResponse.json({ success: true, ...counts }, { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ success: false, message: "پایش مشترک انجام نشد." }, { status: 503 }); }
}
