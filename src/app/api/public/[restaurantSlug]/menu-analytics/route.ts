import { NextResponse } from "next/server";
import { withApiErrorHandling } from "@/lib/errors";
import { menuVisitInput, recordMenuVisit } from "@/lib/menu-analytics";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";

export const POST = withApiErrorHandling<{ params: Promise<{ restaurantSlug: string }> }>(async (request, context) => {
  const { restaurantSlug } = await context.params;
  const input = menuVisitInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return new NextResponse(null, { status: 400 });
  const ip = clientIpFromHeaders(request.headers);
  const rate = await checkRateLimit({
    scope: "menu-visit", identifier: `${restaurantSlug}:${ip === "unknown" ? input.data.browserKey : ip}`, limit: 180, windowMs: 60_000,
  });
  if (!rate.allowed) return new NextResponse(null, { status: 429 });
  const visitId = await recordMenuVisit(restaurantSlug, input.data);
  if (!visitId) return new NextResponse(null, { status: 404 });
  return NextResponse.json({ visitId }, { headers: { "Cache-Control": "no-store" } });
}, { module: "system", trackHealth: false });
