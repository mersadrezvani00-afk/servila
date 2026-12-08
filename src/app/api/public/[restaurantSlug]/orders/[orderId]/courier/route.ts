import { NextResponse } from "next/server";
import { z } from "zod";
import { readPublicCourierPosition } from "@/lib/courier-tracking";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ restaurantSlug: string; orderId: string }> }) {
  const { restaurantSlug, orderId } = await params;
  if (!z.cuid().safeParse(orderId).success) return new NextResponse(null, { headers, status: 404 });
  const ip = clientIpFromHeaders(request.headers);
  const rate = await checkRateLimit({ scope: "courier-public-position", identifier: `${restaurantSlug}:${ip === "unknown" ? orderId : ip}`, limit: 25, windowMs: 60_000 });
  if (!rate.allowed) return new NextResponse(null, { headers, status: 429 });
  const trip = await readPublicCourierPosition(restaurantSlug, orderId, new URL(request.url).searchParams.get("proof") ?? "");
  return trip ? NextResponse.json(trip, { headers }) : new NextResponse(null, { headers, status: 404 });
}
