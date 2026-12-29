import { z } from "zod";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { requireStaffFeatureAccess, assertStaffPermission } from "@/lib/staff-permissions";
import { acquireSseConnection, sseAccessIsCurrent } from "@/lib/sse-security";
import { subscribeToRestaurantEvents } from "@/lib/realtime";
import { readDeviceStatus } from "@/lib/device-status";
import type { RestaurantAccess } from "@/lib/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, no-transform" };
const failure = (status: number) => new Response(null, { status, headers });

async function watch(request: Request, access: RestaurantAccess) {
  const restaurantId = access.restaurant.id;
  const lease = await acquireSseConnection(access.user.id, restaurantId);
  if (!lease) return failure(429);
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let off: (() => void | Promise<void>) | undefined;
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    request.signal.removeEventListener("abort", abort);
    try {
      controller?.close();
    } catch {
      /* Already canceled by the browser. */
    }
    await Promise.allSettled([lease!.release(), Promise.resolve().then(() => off?.())]);
  }
  function abort() {
    void close();
  }
  function send(event: string) {
    if (closed) return;
    try {
      controller?.enqueue(encoder.encode("event: " + event + "\ndata: {}\n\n"));
    } catch {
      abort();
    }
  }
  async function heartbeat() {
    if (closed) return;
    try {
      const current = await sseAccessIsCurrent({
        userId: access.user.id,
        restaurantId,
        sessionVersion: access.user.sessionVersion,
        allowedRoles: ["RESTAURANT_OWNER", "STAFF"],
      });
      if (!current) return close();
      await assertStaffPermission(access, "payments");
      await assertRestaurantPlanFeature(prisma, restaurantId, "orders");
      if (access.role !== "RESTAURANT_OWNER") await assertRestaurantPlanFeature(prisma, restaurantId, "staff");
      if (closed) return;
      await lease!.refresh();
      send("heartbeat");
      if (!closed) timer = setTimeout(heartbeat, 20000);
    } catch {
      await close();
    }
  }
  const stream = new ReadableStream<Uint8Array>({
    async start(c) {
      controller = c;
      request.signal.addEventListener("abort", abort, { once: true });
      if (request.signal.aborted) return close();
      try {
        const unsubscribe = await subscribeToRestaurantEvents(restaurantId, (event) => {
          if (event.restaurantId === restaurantId && event.type === "device.changed") send("changed");
        });
        if (closed) {
          await unsubscribe();
          return;
        }
        off = unsubscribe;
        send("ready");
        if (!closed) timer = setTimeout(heartbeat, 20000);
      } catch {
        await close();
      }
    },
    cancel: close,
  });
  return new Response(stream, {
    headers: { ...headers, "Content-Type": "text/event-stream; charset=utf-8", "X-Accel-Buffering": "no" },
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const query = new URL(request.url).searchParams;
  const id = query.get("order");
  if (id !== null && !z.cuid().safeParse(id).success) return failure(400);
  let access: RestaurantAccess;
  try {
    access = await requireStaffFeatureAccess(restaurantSlug, "payments");
    if (access.isSuperAdmin) return failure(403);
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
  } catch {
    return failure(403);
  }
  if (query.get("stream") === "1") return watch(request, access);
  const data = await readDeviceStatus(access.restaurant.id, id ?? undefined, query.get("compact") === "1");
  if (id && !data.order) return failure(404);
  return Response.json(data, { headers });
}
