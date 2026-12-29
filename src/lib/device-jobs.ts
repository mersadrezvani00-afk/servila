import "server-only";
import { z } from "zod";
import type { DeviceLink, Prisma } from "@prisma/client";
import { hashOpaqueToken, newOpaqueToken, opaqueTokenPattern } from "./auth/security-token";
import {
  deviceOfflineAfter,
  deviceHeartbeatInterval,
  deviceKinds,
  terminalTimeout,
  tracePattern,
} from "./device-options";
import { assertRestaurantPlanFeature } from "./plan-features";
import { assertStaffPermission } from "./staff-permissions";
import { operationError } from "./restaurant-operations";
import { terminalBalance, collectPosBill, withPosCollectionTransaction } from "./pos-bills";
import { OPEN_KITCHEN_ORDER_STATUSES } from "./kitchen-order-status";
import { notifyDeviceChange, recentCaller } from "./realtime";
import { toLatinDigits } from "./mobile-phone";
import { AppError } from "./errors";

type Tx = Prisma.TransactionClient;
const denied = () => operationError("دستگاه یا درخواست معتبر نیست. دسترسی و وضعیت فاکتور را بررسی کنید.");
const active = (restaurantId: string, userId: string, sessionVersion?: number) => ({
  restaurantId,
  userId,
  isActive: true,
  role: "RESTAURANT_OWNER" as const,
  user: { isActive: true, sessionVersion },
  restaurant: { status: "ACTIVE" as const },
});
export async function registerLink(tx: Tx, restaurantId: string, ownerId: string, input: unknown) {
  const { label, kind, categoryIds } = z
    .object({
      label: z.string().trim().min(2).max(64),
      kind: z.enum(Object.keys(deviceKinds) as [keyof typeof deviceKinds, ...(keyof typeof deviceKinds)[]]),
      categoryIds: z.array(z.cuid()).max(100).default([]),
    })
    .parse(input);
  const m = await tx.restaurantUser.findFirst({
    where: active(restaurantId, ownerId),
    select: { user: { select: { sessionVersion: true } } },
  });
  if (!m) throw denied();
  await assertRestaurantPlanFeature(tx, restaurantId, "orders");
  if (
    categoryIds.length &&
    (kind !== "KITCHEN" ||
      (await tx.category.count({ where: { restaurantId, id: { in: categoryIds } } })) !== categoryIds.length)
  )
    throw denied();
  const token = newOpaqueToken();
  const device = await tx.deviceLink.create({
    data: {
      ownerId,
      restaurantId,
      sessionVersion: m.user.sessionVersion,
      tokenHash: hashOpaqueToken(token),
      kind,
      label,
      categoryIds,
    },
    select: { id: true },
  });
  return { ...device, token };
}
export async function deviceIdentity(tx: Tx, token: string) {
  if (!opaqueTokenPattern.test(token)) throw denied();
  const link = await tx.deviceLink.findUnique({ where: { tokenHash: hashOpaqueToken(token) } });
  if (!link || link.revokedAt) throw denied();
  const member = await tx.restaurantUser.findFirst({
    where: active(link.restaurantId, link.ownerId, link.sessionVersion),
    select: { restaurant: { select: { id: true, name: true, slug: true } } },
  });
  if (!member) throw denied();
  await assertRestaurantPlanFeature(tx, link.restaurantId, "orders");
  if (!link.lastSeenAt || Date.now() - link.lastSeenAt.getTime() > deviceHeartbeatInterval)
    await tx.deviceLink.update({ where: { id: link.id, revokedAt: null }, data: { lastSeenAt: new Date() } });
  return { ...link, restaurant: member.restaurant };
}
export async function requestJob(tx: Tx, restaurantId: string, actorId: string, raw: unknown) {
  const { requestKey, deviceId, orderId, expectedRial } = z
    .object({
      requestKey: z.guid(),
      deviceId: z.cuid(),
      orderId: z.cuid(),
      expectedRial: z.number().int().positive().optional(),
    })
    .parse(raw);
  const link = await tx.deviceLink.findFirst({ where: { id: deviceId, restaurantId, revokedAt: null } });
  if (
    !link ||
    !["TERMINAL", "MANUAL", "RECEIPT", "KITCHEN"].includes(link.kind) ||
    !(await tx.restaurantUser.findFirst({ where: active(restaurantId, link.ownerId, link.sessionVersion) }))
  )
    throw denied();
  const terminal = link.kind === "TERMINAL" || link.kind === "MANUAL";
  if (link.kind === "TERMINAL" && (!link.lastSeenAt || Date.now() - link.lastSeenAt.getTime() > deviceOfflineAfter))
    throw operationError("کارت‌خوان متصل نیست. رابط صندوق را راه‌اندازی کنید.");
  if (
    link.kind === "TERMINAL" &&
    (await tx.deviceJob.findFirst({ where: { deviceId, pendingOrderId: { not: null } }, select: { id: true } }))
  )
    throw operationError("ابتدا تراکنش قبلی این کارت‌خوان را تطبیق دهید.");
  const order = await tx.order.findFirst({ where: { id: orderId, restaurantId }, select: { id: true } });
  if (!order) throw denied();
  const amountRial = terminal ? (await terminalBalance(tx, restaurantId, orderId)).amountRial : null;
  if (terminal && amountRial !== expectedRial)
    throw operationError("مانده تغییر کرده است. مبلغ به‌روز فاکتور را پیش از ارسال دوباره بررسی کنید.");
  return tx.deviceJob.create({
    data: {
      deviceId,
      restaurantId,
      orderId,
      requestKey,
      actorId,
      status: link.kind === "MANUAL" ? "MANUAL" : "WAITING",
      amountRial,
      pendingOrderId: terminal ? orderId : null,
    },
  });
}
export async function reconcileJob(
  tx: Tx,
  restaurantId: string,
  actorId: string,
  id: string,
  paid: boolean,
  reference: string,
) {
  const job = await tx.deviceJob.findFirst({ where: { id, restaurantId, pendingOrderId: { not: null } } });
  if (!job || (job.status === "SENT" && Date.now() - job.updatedAt.getTime() < terminalTimeout)) throw denied();
  if (
    paid &&
    (job.status === "WAITING" || !tracePattern.test(reference) || (job.reference && job.reference !== reference))
  )
    throw operationError("شمارهٔ پیگیری را با رسید موفق تطبیق دهید.");
  if (!paid && job.status === "APPROVED")
    throw operationError("پاسخ موفق ثبت شده است. پیش از هر دریافت دیگر مغایرت را با شرکت پرداخت بررسی کنید.");
  const data = {
    pendingOrderId: null,
    reconciledBy: actorId,
    status: paid ? "RECORDED" : "CANCELLED",
    reference: paid ? reference : null,
  };
  const changed = await tx.deviceJob.updateMany({
    where: { id, restaurantId, status: job.status, pendingOrderId: job.orderId },
    data,
  });
  if (!changed.count) throw denied();
  if (paid) {
    const balance = await terminalBalance(tx, restaurantId, job.orderId);
    if (BigInt(balance.amountRial) !== job.amountRial) throw denied();
    const receipt = await collectPosBill(tx, {
      restaurantId,
      orderId: job.orderId,
      actorUserId: actorId,
      requestId: id,
      method: "CARD",
      amountInCents: balance.amount,
    });
    if (!receipt.changed) throw denied();
  }
  await tx.auditLog.create({
    data: {
      restaurantId,
      actorUserId: actorId,
      action: "pos.terminal_reconciled",
      entityType: "Order",
      entityId: job.orderId,
      metadata: { jobId: id, status: data.status },
    },
  });
  return job.orderId;
}

const isKitchen = (device: DeviceLink) => device.kind === "KITCHEN";
async function nextPrint(tx: Tx, link: Awaited<ReturnType<typeof deviceIdentity>>) {
  const { restaurantId, id: deviceId, categoryIds } = link;
  const kitchen = isKitchen(link);
  const waiting = await tx.deviceJob.findFirst({
    where: { deviceId, status: "WAITING" },
    orderBy: { createdAt: "asc" },
  });
  if (!waiting && !kitchen) return { job: null, changed: false };
  const scope: Prisma.OrderWhereInput = kitchen
    ? {
        status: { in: [...OPEN_KITCHEN_ORDER_STATUSES] },
        OR: [{ kitchenReleaseAt: null }, { kitchenReleaseAt: { lte: new Date() } }],
      }
    : {};
  const filter: Prisma.OrderItemWhereInput = categoryIds.length
    ? { menuItem: { restaurantId, categoryId: { in: categoryIds } } }
    : {};
  const auto: Prisma.OrderWhereInput = {
    createdAt: { gte: link.createdAt },
    deviceJobs: { none: { deviceId } },
    AND: [{ OR: [{ idempotencyPayloadHash: null }, { idempotencyPayloadHash: { not: { startsWith: "offline:" } } }] }],
  };
  const order = await tx.order.findFirst({
    where: { restaurantId, ...scope, ...(waiting ? { id: waiting.orderId } : auto), items: { some: filter } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: { table: { select: { name: true } }, items: { where: filter, orderBy: { id: "asc" } } },
  });
  if (!order) {
    if (waiting) await tx.deviceJob.update({ where: { id: waiting.id }, data: { status: "EXPIRED" } });
    return { job: null, changed: !!waiting };
  }
  const job = waiting
    ? await tx.deviceJob.update({ where: { id: waiting.id, status: "WAITING" }, data: { status: "SENT" } })
    : await tx.deviceJob.create({
        data: {
          restaurantId,
          deviceId,
          orderId: order.id,
          requestKey: "auto:" + deviceId + ":" + order.id,
          status: "SENT",
        },
      });
  const lines = [
    link.restaurant.name,
    link.label,
    (waiting && kitchen ? "چاپ دستی · " : "") +
      "سفارش " +
      order.orderNumber +
      (order.table ? " · " + order.table.name : ""),
    new Intl.DateTimeFormat("fa-IR", { timeZone: "Asia/Tehran", dateStyle: "short", timeStyle: "short" }).format(
      order.createdAt,
    ),
  ];
  for (const item of order.items) {
    lines.push(
      item.quantity +
        " × " +
        item.itemNameSnapshot +
        (kitchen ? "" : " · " + item.totalPriceInCents.toLocaleString("fa-IR")),
    );
    const mods = z.object({ options: z.array(z.object({ optionName: z.string() })) }).safeParse(item.modifiersSnapshot);
    if (mods.success && mods.data.options.length) lines.push(mods.data.options.map((o) => o.optionName).join("، "));
    if (item.itemNotes) lines.push("توضیح قلم · " + item.itemNotes);
  }
  if (order.note) lines.push("یادداشت · " + order.note);
  if (!kitchen) {
    const currency = order.currency === "IRR" ? "ریال" : order.currency === "TOMAN" ? "تومان" : null;
    if (!currency) {
      await tx.deviceJob.update({ where: { id: job.id }, data: { status: "REVIEW" } });
      return { job: null, changed: true };
    }
    if (order.discountInCents) lines.push("تخفیف " + order.discountInCents.toLocaleString("fa-IR"));
    lines.push(
      "خدمات " + order.serviceInCents.toLocaleString("fa-IR"),
      "مالیات " + order.taxInCents.toLocaleString("fa-IR"),
      "جمع فاکتور " + order.totalInCents.toLocaleString("fa-IR") + " " + currency,
      "این برگه گواه پرداخت نیست",
    );
  }
  return {
    changed: true,
    job: {
      id: job.id,
      kind: "PRINT" as const,
      lines: lines.map((line) => line.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, " ")),
    },
  };
}

async function nextSale(tx: Tx, link: DeviceLink) {
  const job = await tx.deviceJob.findFirst({
    where: { deviceId: link.id, status: "WAITING" },
    orderBy: { createdAt: "asc" },
  });
  if (!job) return { job: null, changed: false };
  const { restaurantId, orderId, id } = job;
  try {
    if (!job.actorId || Date.now() - job.createdAt.getTime() > 60000) throw denied();
    await assertStaffPermission(
      {
        user: { id: job.actorId, role: "USER" },
        restaurant: { id: restaurantId, name: "", slug: "" },
        isSuperAdmin: false,
      },
      "payments",
      tx,
    );
    const b = await terminalBalance(tx, restaurantId, orderId, id);
    if (BigInt(b.amountRial) !== job.amountRial) throw denied();
    await tx.deviceJob.update({ where: { id, status: "WAITING" }, data: { status: "SENT" } });
    return { changed: true, job: { kind: "SALE" as const, id, amountRial: b.amountRial, orderNumber: b.orderNumber } };
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    await tx.deviceJob.update({ where: { id, status: "WAITING" }, data: { status: "EXPIRED", pendingOrderId: null } });
    return { job: null, changed: true };
  }
}
export async function callerEvent(token: string, raw: unknown) {
  const input = z
    .object({ op: z.literal("call"), phone: z.string().max(20) })
    .strict()
    .parse(raw);
  const phone = toLatinDigits(input.phone).replace(/^(?:\+98|0098)/, "0");
  if (!/^0[1-9]\d{9}$/.test(phone)) throw denied();
  const d = await withPosCollectionTransaction((tx) => deviceIdentity(tx, token));
  if (d.kind !== "CALLER") throw denied();
  await recentCaller(d.restaurantId, phone);
  return { accepted: true };
}
const event = z.discriminatedUnion("op", [
  z.object({ op: z.literal("poll") }).strict(),
  z
    .object({
      op: z.literal("result"),
      id: z.guid(),
      status: z.enum(["APPROVED", "DECLINED", "AMOUNT_SENT", "REVIEW", "QUEUED"]),
      amountRial: z.number().int().positive().optional(),
      reference: z.string().regex(tracePattern).optional(),
    })
    .strict(),
]);
export async function deviceExchange(token: string, raw: unknown) {
  const input = event.parse(raw);
  const result = await withPosCollectionTransaction(async (tx) => {
    const link = await deviceIdentity(tx, token);
    if (!["KITCHEN", "RECEIPT", "TERMINAL"].includes(link.kind)) throw denied();
    const terminal = link.kind === "TERMINAL";
    if (input.op === "poll") {
      const heartbeat = !link.lastSeenAt || Date.now() - link.lastSeenAt.getTime() > deviceHeartbeatInterval;
      const { job, changed } = terminal ? await nextSale(tx, link) : await nextPrint(tx, link);
      return { response: { job }, notify: changed || heartbeat ? link.restaurantId : null };
    }
    const job = await tx.deviceJob.findFirst({
      where: { id: input.id, deviceId: link.id, restaurantId: link.restaurantId },
    });
    const { status, reference } = input;
    if (
      !job ||
      (terminal
        ? status === "QUEUED" || Number(job.amountRial) !== input.amountRial
        : !["QUEUED", "REVIEW"].includes(status)) ||
      (status === "APPROVED") !== !!reference
    )
      throw denied();
    if (job.status === "SENT")
      await tx.deviceJob.update({
        where: { id: job.id, status: "SENT" },
        data: { status, reference, ...(status === "DECLINED" ? { pendingOrderId: null } : {}) },
      });
    else if (job.status !== status || job.reference !== (reference ?? null)) throw denied();
    return { response: { accepted: true }, notify: job.status === "SENT" ? link.restaurantId : null };
  });
  if (result.notify) notifyDeviceChange(result.notify);
  return result.response;
}
