import { NextResponse } from "next/server";

import { AppError, attachErrorResponseSource, withApiErrorHandling } from "@/lib/errors";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import {
  realtimeTransport,
  subscribeToRestaurantEvents,
  type RealtimeEvent,
} from "@/lib/realtime";
import { requireKitchenAccess } from "@/lib/tenant";

const HEARTBEAT_INTERVAL_MS = 25_000;

type RouteParams = {
  params: Promise<{ restaurantSlug: string }>;
};

function encodeSse(event: string, data: unknown) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

async function handleGet(request: Request, { params }: RouteParams) {
  const { restaurantSlug } = await params;

  try {
    const access = await requireKitchenAccess(restaurantSlug);
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
    const { acquireSseConnection, sseAccessIsCurrent } = await import("@/lib/sse-security");
    const connection = await acquireSseConnection(access.user.id, access.restaurant.id);
    if (!connection) {
      return NextResponse.json(
        { error: "Too many realtime connections." },
        { status: 429, headers: { "Retry-After": "30" } },
      );
    }
    const allowedRoles = ["RESTAURANT_OWNER", "STAFF", "KITCHEN_STAFF"] as const;


    const encoder = new TextEncoder();
    let heartbeat: ReturnType<typeof setTimeout> | undefined;
    let authorizationCheck: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void | Promise<void>) | undefined;
    let closed = false;

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: RealtimeEvent) => {
          if (
            closed ||
            event.restaurantId !== access.restaurant.id ||
            !event.type.startsWith("order.")
          ) return;
          controller.enqueue(encoder.encode(encodeSse(event.type, event)));
        };

        const scheduleHeartbeat = () => {
          heartbeat = setTimeout(() => {
            if (closed) return;
            controller.enqueue(encoder.encode(encodeSse("realtime.heartbeat", { restaurantId: access.restaurant.id })));
            scheduleHeartbeat();
          }, HEARTBEAT_INTERVAL_MS);
        };

        const close = async () => {
          if (closed) return;
          closed = true;
          if (heartbeat) clearTimeout(heartbeat);
          if (authorizationCheck) clearTimeout(authorizationCheck);
          await unsubscribe?.();
          await connection.release();
          try {
            controller.close();
          } catch {
            // Client already disconnected.
          }
        };

        request.signal.addEventListener("abort", () => void close(), { once: true });
        unsubscribe = await subscribeToRestaurantEvents(access.restaurant.id, send);
        const scheduleAuthorizationCheck = () => {
          authorizationCheck = setTimeout(() => {
            void (async () => {
              if (closed) return;
              const authorized = await sseAccessIsCurrent({
                allowedRoles,
                adminWorkspaceTokenHash: access.adminWorkspaceTokenHash,
                adminSessionId: access.user.adminSessionId,
                sessionVersion: access.user.sessionVersion,
                restaurantId: access.restaurant.id,
                userId: access.user.id,
              });
              if (!authorized) {
                await close();
                return;
              }
              await connection.refresh();
              scheduleAuthorizationCheck();
            })().catch(() => void close());
          }, HEARTBEAT_INTERVAL_MS);
        };
        scheduleAuthorizationCheck();


        controller.enqueue(
          encoder.encode(
            encodeSse("realtime.connected", {
              restaurantId: access.restaurant.id,
              timestamp: new Date().toISOString(),
              transport: realtimeTransport(),
            }),
          ),
        );

        scheduleHeartbeat();
      },
      async cancel() {
        closed = true;
        if (heartbeat) clearTimeout(heartbeat);
        if (authorizationCheck) clearTimeout(authorizationCheck);
        await unsubscribe?.();
        await connection.release();
      },
    });

    return new Response(stream, {
      headers: {
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "Content-Type": "text/event-stream; charset=utf-8",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    if (error instanceof AppError && error.code === "SUB_403") {
      return attachErrorResponseSource(
        NextResponse.json(
          { error: "UPGRADE_REQUIRED", feature: "orders" },
          { status: 403 },
        ),
        error,
      );
    }
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
}

export const GET = withApiErrorHandling(handleGet, { module: "order" });
