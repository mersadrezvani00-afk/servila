import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { deviceOfflineAfter, terminalTimeout } from "./device-options";

const jobFields = {
  id: true,
  deviceId: true,
  orderId: true,
  status: true,
  reference: true,
  amountRial: true,
  updatedAt: true,
  createdAt: true,
  device: { select: { label: true, kind: true } },
  order: { select: { orderNumber: true } },
} satisfies Prisma.DeviceJobSelect;

function serialize(job: Prisma.DeviceJobGetPayload<{ select: typeof jobFields }>, now: number) {
  return {
    ...job,
    amountRial: job.amountRial?.toString() ?? null,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    status: job.status === "SENT" && now - job.updatedAt.getTime() >= terminalTimeout ? "REVIEW" : job.status,
  };
}

// Keep the order balance and its pending terminal hold in the same database snapshot.
export async function readDeviceStatus(restaurantId: string, orderId?: string, compact = false) {
  return prisma.$transaction(
    async (tx) => {
      const [links, pending, history, order] = await Promise.all([
        tx.deviceLink.findMany({
          where: {
            restaurantId,
            revokedAt: null,
            ...(compact ? { kind: { in: ["KITCHEN", "RECEIPT", "TERMINAL", "MANUAL"] } } : {}),
          },
          select: {
            id: true,
            label: true,
            kind: true,
            lastSeenAt: true,
            categoryIds: true,
            jobs: {
              where: { restaurantId },
              select: { orderId: true, status: true, updatedAt: true, order: { select: { orderNumber: true } } },
              orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
              take: 1,
            },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        }),
        tx.deviceJob.findMany({
          where: { restaurantId, pendingOrderId: { not: null } },
          select: jobFields,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        }),
        tx.deviceJob.findMany({
          where: {
            restaurantId,
            pendingOrderId: null,
            ...(orderId ? { orderId } : {}),
            ...(compact ? { status: "RECORDED" } : {}),
          },
          select: jobFields,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          take: compact ? 1 : 30,
        }),
        orderId
          ? tx.order.findFirst({
              where: { restaurantId, id: orderId },
              select: {
                id: true,
                orderNumber: true,
                totalInCents: true,
                currency: true,
                status: true,
                payments: { where: { restaurantId, status: "SUCCEEDED" }, select: { amountInCents: true } },
                _count: { select: { billParts: true } },
              },
            })
          : null,
      ]);
      const now = Date.now();
      const devices = links.map(({ jobs, lastSeenAt, ...link }) => {
        const latest = jobs[0];
        const connection =
          link.kind === "MANUAL"
            ? "manual"
            : !lastSeenAt
              ? "waiting"
              : now - lastSeenAt.getTime() > deviceOfflineAfter
                ? "offline"
                : "online";
        return {
          ...link,
          connection,
          lastSeenAt: lastSeenAt?.toISOString() ?? null,
          latest: latest
            ? {
                orderId: latest.orderId,
                orderNumber: latest.order.orderNumber,
                status:
                  latest.status === "SENT" && now - latest.updatedAt.getTime() >= terminalTimeout
                    ? "REVIEW"
                    : latest.status,
              }
            : null,
        };
      });
      const due = order ? order.totalInCents - order.payments.reduce((sum, p) => sum + p.amountInCents, 0) : 0;
      const rial = order?.currency === "TOMAN" ? due * 10 : order?.currency === "IRR" ? due : 0;
      return {
        devices,
        pending: pending.map((job) => serialize(job, now)),
        history: history.map((job) => serialize(job, now)),
        order: order
          ? {
              id: order.id,
              orderNumber: order.orderNumber,
              status: order.status,
              split: order._count.billParts > 0,
              rial,
            }
          : null,
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
export type DeviceSnapshot = Awaited<ReturnType<typeof readDeviceStatus>>;
