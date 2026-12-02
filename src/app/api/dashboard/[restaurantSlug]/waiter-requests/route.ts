import { NextResponse } from "next/server";

import { withApiErrorHandling } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { publishScopedRealtimeEvent } from "@/lib/realtime";
import { requireRestaurantAccess } from "@/lib/tenant";
import {
  WAITER_REQUEST_ACCESS_ROLES,
  waiterRequestUpdateSchema,
  waiterRequestPriority,
} from "@/lib/waiter-requests";

type RouteParams = {
  params: Promise<{ restaurantSlug: string }>;
};

function orderRequests<T extends { type: string; status: string; createdAt: Date | string }>(requests: T[]) {
  const statusPriority: Record<string, number> = {
    NEW: 0,
    SEEN: 1,
    IN_PROGRESS: 2,
    DONE: 3,
  };

  return requests.sort((left, right) => {
    const statusDelta = (statusPriority[left.status] ?? 9) - (statusPriority[right.status] ?? 9);
    if (statusDelta !== 0) return statusDelta;

    const typeDelta = waiterRequestPriority(left.type) - waiterRequestPriority(right.type);
    if (typeDelta !== 0) return typeDelta;

    return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
  });
}

async function handleGet(_request: Request, { params }: RouteParams) {
  const { restaurantSlug } = await params;
  const access = await requireRestaurantAccess(restaurantSlug, WAITER_REQUEST_ACCESS_ROLES);
  const requests = await prisma.waiterRequest.findMany({
    where: { restaurantId: access.restaurant.id },
    orderBy: { createdAt: "desc" },
    take: 80,
    include: {
      table: {
        select: { id: true, name: true, code: true },
      },
    },
  });

  return NextResponse.json({
    event: "waiter.request.snapshot",
    restaurant: access.restaurant,
    requests: orderRequests(requests),
  });
}

async function handlePatch(request: Request, { params }: RouteParams) {
  const { restaurantSlug } = await params;
  const access = await requireRestaurantAccess(restaurantSlug, WAITER_REQUEST_ACCESS_ROLES);
  const body = await request.json().catch(() => null);
  const parsed = waiterRequestUpdateSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid waiter request update." }, { status: 400 });
  }

  const updated = await prisma.waiterRequest.updateMany({
    where: {
      id: parsed.data.id,
      restaurantId: access.restaurant.id,
    },
    data: { status: parsed.data.status },
  });

  if (updated.count !== 1) {
    return NextResponse.json({ error: "Waiter request not found." }, { status: 404 });
  }

  const waiterRequest = await prisma.waiterRequest.findFirst({
    where: {
      id: parsed.data.id,
      restaurantId: access.restaurant.id,
    },
    include: {
      table: {
        select: { id: true, name: true, code: true },
      },
    },
  });

  if (waiterRequest) {
    await publishScopedRealtimeEvent({
      entity: "waiterRequest",
      type: "waiter.request.updated",
      restaurantId: waiterRequest.restaurantId,
      entityId: waiterRequest.id,
      payload: { request: waiterRequest },
      timestamp: waiterRequest.updatedAt,
    });
  }

  return NextResponse.json({
    event: "waiter.request.updated",
    waiterRequest,
  });
}

export const GET = withApiErrorHandling(handleGet, { module: "waiter" });
export const PATCH = withApiErrorHandling(handlePatch, { module: "waiter" });
