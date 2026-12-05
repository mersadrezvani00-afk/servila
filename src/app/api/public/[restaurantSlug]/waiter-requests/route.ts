import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { withApiErrorHandling } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, clientIpFromHeaders } from "@/lib/rate-limit";
import { publishScopedRealtimeEvent } from "@/lib/realtime";
import { scheduleNotification } from "@/lib/sms/notification-service";
import { closeExpiredTableSessions, tableSessionTimeoutDate } from "@/lib/table-sessions";
import {
  waiterRequestCreateSchema,
  waiterRequestPriority,
} from "@/lib/waiter-requests";

const COOLDOWN_MS = 30_000;

type RouteParams = {
  params: Promise<{ restaurantSlug: string }>;
};

function mergeMessage(existingMessage: string | null, nextMessage?: string) {
  const trimmed = nextMessage?.trim();
  if (!trimmed) return existingMessage;
  if (!existingMessage) return trimmed;
  if (existingMessage.includes(trimmed)) return existingMessage;
  return `${existingMessage}\n${trimmed}`.slice(0, 400);
}

async function handlePost(request: Request, { params }: RouteParams) {
  const { restaurantSlug } = await params;
  const body = await request.json().catch(() => null);
  const parsed = waiterRequestCreateSchema.safeParse(body);

  if (!parsed.success || !parsed.data.tableId) {
    return NextResponse.json(
      { error: "Valid table context is required." },
      { status: 400 },
    );
  }

  const ip = clientIpFromHeaders(request.headers);
  const [networkLimit, sessionLimit] = await Promise.all([
    ip === "unknown" ? { allowed: true, retryAfterSeconds: 0 } : checkRateLimit({
      identifier: `${ip}:${restaurantSlug}`,
      limit: 20,
      scope: "waiter-network",
      windowMs: 5 * 60 * 1_000,
    }),
    checkRateLimit({
      identifier: `${restaurantSlug}:${parsed.data.tableSessionId}`,
      limit: 4,
      scope: "waiter-session",
      windowMs: 60 * 1_000,
    }),
  ]);
  if (!networkLimit.allowed || !sessionLimit.allowed) {
    const retryAfter = Math.max(
      networkLimit.retryAfterSeconds,
      sessionLimit.retryAfterSeconds,
    );
    return NextResponse.json(
      { error: "Too many waiter requests. Please wait before trying again." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  }

  const now = new Date();
  const cooldownAfter = new Date(now.getTime() - COOLDOWN_MS);

  try {
    const result = await prisma.$transaction(
      async (transaction) => {
        const restaurant = await transaction.restaurant.findFirst({
          where: {
            slug: restaurantSlug,
            status: "ACTIVE",
          },
          select: { id: true, slug: true },
        });

        if (!restaurant) throw new Error("RESTAURANT_NOT_AVAILABLE");

        const table = await transaction.table.findFirst({
          where: {
            restaurantId: restaurant.id,
            status: "ACTIVE",
            id: parsed.data.tableId,
            publicToken: parsed.data.tableToken,
          },
          select: { id: true, name: true, code: true },
        });

        if (!table) throw new Error("TABLE_NOT_AVAILABLE");

        await closeExpiredTableSessions(transaction, restaurant.id, now);

        const tableSession = await transaction.tableSession.findFirst({
          where: {
            id: parsed.data.tableSessionId,
            restaurantId: restaurant.id,
            tableId: table.id,
            status: "ACTIVE",
            lastActivityAt: { gte: tableSessionTimeoutDate(now) },
          },
          select: { id: true },
        });

        if (!tableSession) throw new Error("TABLE_SESSION_NOT_AVAILABLE");

        await transaction.tableSession.update({
          where: { id: tableSession.id },
          data: { lastActivityAt: now },
        });

        const recentRequest = await transaction.waiterRequest.findFirst({
          where: {
            restaurantId: restaurant.id,
            tableId: table.id,
            status: { not: "DONE" },
            createdAt: { gte: cooldownAfter },
          },
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            type: true,
            message: true,
          },
        });

        if (recentRequest) {
          const nextType =
            waiterRequestPriority(parsed.data.type) < waiterRequestPriority(recentRequest.type)
              ? parsed.data.type
              : recentRequest.type;
          const waiterRequest = await transaction.waiterRequest.update({
            where: { id: recentRequest.id },
            data: {
              type: nextType,
              message: mergeMessage(recentRequest.message, parsed.data.message),
              status: "NEW",
            },
            include: {
              table: {
                select: { id: true, name: true, code: true },
              },
            },
          });

          return {
            event: "waiter.request.updated",
            merged: true,
            waiterRequest,
          };
        }

        const waiterRequest = await transaction.waiterRequest.create({
          data: {
            restaurantId: restaurant.id,
            tableId: table.id,
            type: parsed.data.type,
            message: parsed.data.message?.trim() || null,
            status: "NEW",
          },
          include: {
            table: {
              select: { id: true, name: true, code: true },
            },
          },
        });

        return {
          event: "waiter.request.created",
          merged: false,
          waiterRequest,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    if (!result.merged) {
      await publishScopedRealtimeEvent({
        entity: "waiterRequest",
        type: "waiter.request.created",
        restaurantId: result.waiterRequest.restaurantId,
        entityId: result.waiterRequest.id,
        payload: {
          request: result.waiterRequest,
        },
        timestamp: result.waiterRequest.updatedAt,
      });
      scheduleNotification({
        entityId: result.waiterRequest.id,
        restaurantId: result.waiterRequest.restaurantId,
        type: "WAITER_CALL",
      });
    }

    return NextResponse.json(result, { status: result.merged ? 200 : 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "RESTAURANT_NOT_AVAILABLE") {
      return NextResponse.json({ error: "Restaurant is not available." }, { status: 404 });
    }

    if (error instanceof Error && error.message === "TABLE_NOT_AVAILABLE") {
      return NextResponse.json({ error: "Table is invalid or inactive." }, { status: 400 });
    }

    if (error instanceof Error && error.message === "TABLE_SESSION_NOT_AVAILABLE") {
      return NextResponse.json({ error: "Table session is invalid or expired." }, { status: 400 });
    }

    return NextResponse.json({ error: "Unable to create waiter request." }, { status: 500 });
  }
}

export const POST = withApiErrorHandling(handlePost, { module: "waiter" });
