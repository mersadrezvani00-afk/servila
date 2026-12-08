import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { customerError } from "./customer-auth";
import { geoPointSchema } from "./delivery-geo";
import { prisma } from "./prisma";
import { publicMenuEnabled, publicMenuGate } from "./public-menu-access";

const tripWindow = 4 * 60 * 60_000;
const publicPositionWindow = 5 * 60_000;
const eligibleStatuses = ["READY", "COMPLETED"] as const;
export const courierPointInput = geoPointSchema.extend({ accuracy: z.number().finite().min(0).max(10000).optional(), sampledAt: z.number().int().positive() });
export type CourierPoint = z.infer<typeof courierPointInput>;

export async function listCourierTrips(restaurantId: string, userId: string) {
  const orders = await prisma.order.findMany({
    where: { restaurantId, courierUserId: userId, fulfillmentType: "DELIVERY", deliveryStatus: { in: ["ASSIGNED", "OUT_FOR_DELIVERY"] },
      status: { notIn: ["CANCELLED", "REJECTED", "AWAITING_PAYMENT", "DRAFT"] },
    },
    orderBy: { createdAt: "asc" }, take: 100,
    select: { id: true, status: true, orderNumber: true, deliveryStatus: true, customerName: true, customerPhone: true, deliveryAddress: true, deliveryZoneSnapshot: true },
  });
  return orders.map(({ deliveryZoneSnapshot, ...order }) => ({
    ...order,
    point: geoPointSchema.safeParse((deliveryZoneSnapshot as { point?: unknown } | null)?.point).data,
  }));
}

type Trip = { id: string; status: string; fulfillmentType: string | null; deliveryStatus: string | null; courierUserId: string | null; courierStartedAt: Date | null };
export function courierTripActive(trip: Trip) {
  return trip.fulfillmentType === "DELIVERY" && trip.deliveryStatus === "OUT_FOR_DELIVERY" && Boolean(trip.courierUserId && trip.courierStartedAt) &&
    eligibleStatuses.some(status => status === trip.status);
}

function tripProof(restaurantId: string, order: Trip) {
  const secret = process.env.ORDER_TRACKING_SECRET || process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret || secret.length < 32 || !order.courierStartedAt) return null;
  return createHmac("sha256", secret).update(`servila-live-delivery:${restaurantId}:${order.id}:${order.courierUserId}:${order.courierStartedAt.toISOString()}`).digest("base64url");
}

export function liveCourierHref(restaurant: { id: string; slug: string }, order: Trip, now = Date.now()) {
  if (!courierTripActive(order) || now - Number(order.courierStartedAt) > tripWindow) return null;
  const proof = tripProof(restaurant.id, order);
  return proof ? `/m/${restaurant.slug}/orders/${order.id}/courier?proof=${proof}` : null;
}

async function ownedTrip(tx: Prisma.TransactionClient, restaurantId: string, orderId: string, userId: string) {
  await tx.$queryRaw`SELECT id FROM "orders" WHERE id=${orderId} AND "restaurantId"=${restaurantId} FOR UPDATE`;
  const order = await tx.order.findFirst({
    where: { restaurantId, id: orderId, courierUserId: userId, fulfillmentType: "DELIVERY",
      status: { in: [...eligibleStatuses] }, restaurant: { status: "ACTIVE", users: { some: { userId, isActive: true, user: { isActive: true } } } },
    },
    select: { id: true, status: true, courierUserId: true, courierStartedAt: true, deliveryStatus: true, fulfillmentType: true },
  });
  if (!order) throw customerError("سفر آماده یا در دسترس شما نیست.", 409);
  return order;
}

export async function advanceOwnCourierTrip(restaurantId: string, orderId: string, userId: string, next: "OUT_FOR_DELIVERY" | "DELIVERED") {
  return prisma.$transaction(async tx => {
    const order = await ownedTrip(tx, restaurantId, orderId, userId);
    if (order.deliveryStatus === next) return true;
    if (order.deliveryStatus !== (next === "OUT_FOR_DELIVERY" ? "ASSIGNED" : "OUT_FOR_DELIVERY")) throw customerError("ترتیب خروج و تحویل سفارش را بررسی کنید.", 409);
    const now = new Date();
    await tx.order.update({ where: { id: orderId }, data: next === "OUT_FOR_DELIVERY" ? { deliveryStatus: next, courierStartedAt: now } : { deliveryStatus: next, fulfilledAt: now } });
    if (next === "DELIVERED") await tx.courierPosition.deleteMany({ where: { orderId, restaurantId } });
    await tx.auditLog.create({ data: { restaurantId, actorUserId: userId, action: next === "OUT_FOR_DELIVERY" ? "delivery.rider_departed" : "delivery.rider_delivered",
      entityId: orderId, entityType: "Order",
    } });
    return true;
  });
}

export async function recordCourierPosition(restaurantId: string, orderId: string, userId: string, input: CourierPoint) {
  const parsed = courierPointInput.safeParse(input);
  const now = new Date();
  if (!parsed.success || Math.abs(+now - parsed.data.sampledAt) > 2 * 60_000) throw customerError("موقعیت تازه ارسال کنید.");
  return prisma.$transaction(async tx => {
    const order = await ownedTrip(tx, restaurantId, orderId, userId);
    if (!courierTripActive(order) || +now - Number(order.courierStartedAt) > tripWindow) throw customerError("ارسال موقعیت این سفر بسته شده است.", 409);
    const previous = await tx.courierPosition.findUnique({ where: { orderId }, select: { receivedAt: true } });
    if (previous && +now - +previous.receivedAt < 8_000) return false;
    const data = { latitude: input.lat, longitude: input.lng, accuracy: input.accuracy, receivedAt: now };
    await tx.courierPosition.upsert({ where: { orderId }, create: { orderId, restaurantId, ...data }, update: data });
    return true;
  });
}

export async function readPublicCourierPosition(slug: string, id: string, proof: string, now = Date.now()) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(proof)) return null;
  const [platform, order] = await Promise.all([
    prisma.platformSetting.findUnique({ where: { key: "platform" }, select: publicMenuGate }),
    prisma.order.findFirst({
      where: { id, restaurant: { slug, status: "ACTIVE" } },
      select: { id: true, restaurantId: true, status: true, fulfillmentType: true, deliveryStatus: true, courierUserId: true, courierStartedAt: true, orderNumber: true,
        restaurant: { select: { name: true, timezone: true } }, courierPosition: { select: { latitude: true, longitude: true, receivedAt: true } },
      },
    }),
  ]);
  if (!order || !publicMenuEnabled(platform) || !liveCourierHref({ id: order.restaurantId, slug }, order, now)) return null;
  const expected = tripProof(order.restaurantId, order);
  if (!expected || !timingSafeEqual(Buffer.from(expected), Buffer.from(proof))) return null;
  const point = order.courierPosition;
  return { orderNumber: order.orderNumber, name: order.restaurant.name, timezone: order.restaurant.timezone,
    receivedAt: point?.receivedAt.toISOString() ?? null,
    position: point && now - +point.receivedAt <= publicPositionWindow ? { lat: point.latitude, lng: point.longitude } : null,
  };
}
