import { NextResponse } from "next/server";
import { OrderStatus, Prisma } from "@prisma/client";

import { AppError, attachErrorResponseSource, withApiErrorHandling } from "@/lib/errors";
import { assertRestaurantPlanFeature, type PlanFeature } from "@/lib/plan-features";
import { prisma } from "@/lib/prisma";
import { assertStaffPermission, getStaffPermissionState, requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { requireKitchenAccess } from "@/lib/tenant";
import { restaurantDateRange } from "@/lib/restaurant-dates";
import { lateOrderWhere } from "@/lib/restaurant-followup";
import { receiptPaymentSelect, summarizeOrderReceipt } from "@/lib/order-payment-summary";

const MAX_EXPORT_ROWS = 5_000;
const ORDER_EXPORT_BATCH_SIZE = 500;
const ORDER_EXPORT_TIMEOUT_MS = 120_000;
const EXPORT_RESOURCES = ["menu", "categories", "orders", "tables"] as const;

type ExportResource = (typeof EXPORT_RESOURCES)[number];
type RouteParams = {
  params: Promise<{ restaurantSlug: string; resource: string }>;
};

const MANAGEMENT_STATUS_FILTERS: Record<string, OrderStatus[]> = {
  pending: ["NEW", "PLACED", "ACCEPTED"],
  preparing: ["PREPARING"],
  ready: ["READY"],
  completed: ["COMPLETED", "SERVED"],
  rejected: ["REJECTED"],
  cancelled: ["CANCELLED"],
  NEW: ["NEW"],
  PLACED: ["PLACED"],
  ACCEPTED: ["ACCEPTED"],
  PREPARING: ["PREPARING"],
  READY: ["READY"],
  COMPLETED: ["COMPLETED"],
  SERVED: ["SERVED"],
  REJECTED: ["REJECTED"],
  CANCELLED: ["CANCELLED"],
};

function isExportResource(value: string): value is ExportResource {
  return EXPORT_RESOURCES.includes(value as ExportResource);
}

function csvValue(value: unknown) {
  if (value === null || value === undefined) return "";
  const text = value instanceof Date ? value.toISOString() : String(value);
  const neutralized = typeof value === "string" && /^[\t\r\n ]*[=+\-@]/.test(text)
    ? `'${text}`
    : text;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function toCsv(headers: string[], rows: Array<Array<unknown>>) {
  return [headers, ...rows]
    .map(csvRow)
    .join("\r\n");
}

function csvRow(values: unknown[]) {
  return values.map(csvValue).join(",");
}

function csvResponse(resource: ExportResource, restaurantSlug: string, csv: string | ReadableStream<Uint8Array>, rowCount?: number) {
  const fileName = `${restaurantSlug}-${resource}-${new Date().toISOString().slice(0, 10)}.csv`;
  return new NextResponse(typeof csv === "string" ? `\uFEFF${csv}` : csv, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Content-Type": "text/csv; charset=utf-8",
      ...(rowCount === undefined ? {} : { "X-Total-Count": String(rowCount) }),
    },
  });
}

function planFeatureForResource(resource: ExportResource): PlanFeature {
  if (resource === "orders") return "orders";
  if (resource === "tables") return "tableManagement";
  return "menuSettings";
}

async function getAccessForExport(restaurantSlug: string, resource: ExportResource) {
  if (resource === "orders") return requireKitchenAccess(restaurantSlug);
  return requireStaffFeatureAccess(restaurantSlug, resource === "tables" ? "tables" : "menu");
}

async function exportCategories(restaurantId: string) {
  const categories = await prisma.category.findMany({
    where: { restaurantId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    take: MAX_EXPORT_ROWS,
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      sortOrder: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      _count: { select: { menuItems: true } },
    },
  });

  return toCsv(
    ["id", "name", "slug", "description", "sortOrder", "isActive", "menuItemsCount", "createdAt", "updatedAt"],
    categories.map((category) => [
      category.id,
      category.name,
      category.slug,
      category.description,
      category.sortOrder,
      category.isActive,
      category._count.menuItems,
      category.createdAt,
      category.updatedAt,
    ]),
  );
}

async function exportMenu(restaurantId: string) {
  const items = await prisma.menuItem.findMany({
    where: { restaurantId },
    orderBy: [
      { category: { sortOrder: "asc" } },
      { sortOrder: "asc" },
      { name: "asc" },
    ],
    take: MAX_EXPORT_ROWS,
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      imageUrl: true,
      priceInCents: true,
      sortOrder: true,
      isAvailable: true,
      isFeatured: true,
      createdAt: true,
      updatedAt: true,
      category: { select: { name: true, slug: true } },
    },
  });

  return toCsv(
    [
      "id",
      "name",
      "slug",
      "description",
      "categoryName",
      "categorySlug",
      "priceInCents",
      "sortOrder",
      "isAvailable",
      "isFeatured",
      "imageUrl",
      "createdAt",
      "updatedAt",
    ],
    items.map((item) => [
      item.id,
      item.name,
      item.slug,
      item.description,
      item.category.name,
      item.category.slug,
      item.priceInCents,
      item.sortOrder,
      item.isAvailable,
      item.isFeatured,
      item.imageUrl,
      item.createdAt,
      item.updatedAt,
    ]),
  );
}

async function exportTables(restaurantId: string) {
  const tables = await prisma.table.findMany({
    where: { restaurantId },
    orderBy: [{ code: "asc" }, { name: "asc" }],
    take: MAX_EXPORT_ROWS,
    select: {
      id: true,
      name: true,
      code: true,
      capacity: true,
      qrCodeUrl: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      sessions: {
        orderBy: { startedAt: "desc" },
        take: 1,
        select: { status: true, lastActivityAt: true },
      },
    },
  });

  return toCsv(
    ["id", "name", "code", "capacity", "status", "lastSessionStatus", "lastActivityAt", "qrCodeUrl", "createdAt", "updatedAt"],
    tables.map((table) => {
      const session = table.sessions[0] ?? null;
      return [
        table.id,
        table.name,
        table.code,
        table.capacity,
        table.status,
        session?.status,
        session?.lastActivityAt,
        table.qrCodeUrl,
        table.createdAt,
        table.updatedAt,
      ];
    }),
  );
}

function buildOrderWhere(restaurantId: string, timeZone: string, request: Request) {
  const url = new URL(request.url);
  const search = url.searchParams.get("search")?.trim() ?? "";
  const status = url.searchParams.get("status")?.trim() ?? "";
  const currencyReview = url.searchParams.get("currencyReview") === "1";
  const late = url.searchParams.get("late") === "1";
  const statuses = MANAGEMENT_STATUS_FILTERS[status] ?? [];
  const tableId = url.searchParams.get("tableId")?.trim() ?? "";
  const createdAt = restaurantDateRange(url.searchParams.get("dateFrom"), url.searchParams.get("dateTo"), timeZone);
  const searchFilters: Prisma.OrderWhereInput[] = search
    ? [
        { id: { contains: search, mode: "insensitive" } },
        { table: { name: { contains: search, mode: "insensitive" } } },
        { table: { code: { contains: search, mode: "insensitive" } } },
        ...(Number.isFinite(Number(search)) ? [{ orderNumber: Number(search) }] : []),
      ]
    : [];

  return {
    restaurantId,
    status: statuses.length > 0 ? { in: statuses } : { not: "AWAITING_PAYMENT" },
    ...(currencyReview ? { currency: null } : {}),
    ...(tableId ? { tableId } : {}),
    ...(createdAt ? { createdAt } : {}),
    ...(late ? { AND: [lateOrderWhere()] } : {}),
    ...(searchFilters.length > 0 ? { OR: searchFilters } : {}),
  } satisfies Prisma.OrderWhereInput;
}

function orderExportSelect(restaurantId: string, includeContact: boolean) {
  return {
    id: true,
    orderNumber: true,
    status: true,
    customerName: includeContact,
    customerPhone: includeContact,
    fulfillmentType: true,
    deliveryAddress: includeContact,
    note: includeContact,
    subtotalInCents: true,
    taxInCents: true,
    serviceInCents: true,
    totalInCents: true,
    currency: true,
    createdAt: true,
    updatedAt: true,
    table: { select: { name: true, code: true } },
    items: {
      orderBy: { createdAt: "asc" },
      select: { quantity: true, itemNameSnapshot: true },
    },
    payments: {
      where: { restaurantId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: receiptPaymentSelect,
    },
  } satisfies Prisma.OrderSelect;
}

function orderExportColumns(includeContact: boolean) {
  return [
  "id",
  "orderNumber",
  "status",
  "tableName",
  "tableCode",
  ...(includeContact ? ["customerName", "customerPhone"] : []),
  "fulfillmentType",
  ...(includeContact ? ["deliveryAddress"] : []),
  "itemsCount",
  "itemsSummary",
  "paymentStatus",
  "paymentProvider",
  "subtotalInCents",
  "taxInCents",
  "serviceInCents",
  "totalInCents",
  "currency",
  ...(includeContact ? ["note"] : []),
  "createdAt",
  "updatedAt",
  "receivedInCents",
  "refundedInCents",
  "netPaidInCents",
  "remainingInCents",
  "currencyNeedsReview",
  "receiptTotalsByCurrency",
  ];
}

function orderCsvRow(order: Prisma.OrderGetPayload<{ select: ReturnType<typeof orderExportSelect> }>, includeContact: boolean) {
  const receipt = summarizeOrderReceipt(order);
  const invoiceTotals = receipt.totals.find(total => total.currency === receipt.currency);
  const providers = [...new Set(receipt.lines.map(({ payment }) => payment.provider))];
  const itemsSummary = order.items.map(item => `${item.quantity}× ${item.itemNameSnapshot}`).join(" | ");
  return csvRow([
    order.id,
    order.orderNumber,
    order.status,
    order.table?.name,
    order.table?.code,
    ...(includeContact ? [order.customerName, order.customerPhone] : []),
    order.fulfillmentType,
    ...(includeContact ? [order.deliveryAddress] : []),
    order.items.length,
    itemsSummary,
    receipt.status,
    providers.length ? providers.join(" | ") : order.payments[0]?.provider,
    order.subtotalInCents,
    order.taxInCents,
    order.serviceInCents,
    order.totalInCents,
    order.currency ?? "UNKNOWN",
    ...(includeContact ? [order.note] : []),
    order.createdAt,
    order.updatedAt,
    invoiceTotals?.received,
    invoiceTotals?.refunded,
    invoiceTotals?.net,
    receipt.remaining,
    receipt.currencyNeedsReview,
    JSON.stringify(receipt.totals),
  ]);
}

async function exportOrders(restaurant: { id: string; slug: string }, request: Request, includeContact: boolean) {
  const { timezone } = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { timezone: true } });
  const direction = new URL(request.url).searchParams.get("late") === "1" ? "asc" : "desc";
  const advance = direction === "asc" ? "gt" : "lt";
  const where = buildOrderWhere(restaurant.id, timezone, request);
  const select = orderExportSelect(restaurant.id, includeContact);
  const { readable, writable } = new TransformStream<Uint8Array>();
  const writer = writable.getWriter();
  const reader = readable.getReader();
  let stopBody!: (reason: unknown) => void;
  let stopped = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      stopBody = reason => {
        stopped = true;
        controller.error(reason);
        void reader.cancel(reason).catch(() => undefined);
      };
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (stopped) return;
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      stopped = true;
      return reader.cancel(reason);
    },
  }, { highWaterMark: 0 });
  const encoder = new TextEncoder();
  let publishCount!: (count: number) => void;
  let rejectCount!: (error: unknown) => void;
  const countReady = new Promise<number>((resolve, reject) => {
    publishCount = resolve;
    rejectCount = reject;
  });
  const abort = () => stopBody(request.signal.reason);
  request.signal.addEventListener("abort", abort, { once: true });
  const deadline = setTimeout(() => {
    stopBody(new Error("Order CSV export timed out."));
  }, ORDER_EXPORT_TIMEOUT_MS);

  // The count and batches share a snapshot. Awaiting each write bounds memory
  // even when the connection reads more slowly than the database.
  const exportJob = prisma.$transaction(async tx => {
    request.signal.throwIfAborted();
    const count = await tx.order.count({ where });
    publishCount(count);
    await writer.write(encoder.encode(`\uFEFF${csvRow(orderExportColumns(includeContact))}`));
    let cursor: { createdAt: Date; id: string } | undefined;
    let remaining = count;
    while (remaining > 0) {
      const boundary: Prisma.OrderWhereInput | undefined = cursor ? {
        OR: [
          { createdAt: { [advance]: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: { [advance]: cursor.id } },
        ],
      } : undefined;
      const orders = await tx.order.findMany({
        where: boundary ? { AND: [where, boundary] } : where,
        orderBy: [{ createdAt: direction }, { id: direction }],
        take: Math.min(remaining, ORDER_EXPORT_BATCH_SIZE),
        select,
      });
      const lastOrder = orders.at(-1);
      if (!lastOrder) throw new Error("Order CSV snapshot ended before its row count.");
      cursor = { createdAt: lastOrder.createdAt, id: lastOrder.id };
      remaining -= orders.length;
      await writer.write(encoder.encode(`\r\n${orders.map((order) => orderCsvRow(order, includeContact)).join("\r\n")}`));
    }
  }, { isolationLevel: "RepeatableRead", timeout: ORDER_EXPORT_TIMEOUT_MS });

  void exportJob.then(
    () => writer.close(),
    error => {
      rejectCount(error);
      return writer.abort(error);
    },
  ).catch(() => undefined).finally(() => {
    clearTimeout(deadline);
    request.signal.removeEventListener("abort", abort);
  });
  return csvResponse("orders", restaurant.slug, body, await countReady);
}

async function handleGet(request: Request, { params }: RouteParams) {
  const { restaurantSlug, resource: rawResource } = await params;

  if (!isExportResource(rawResource)) {
    return NextResponse.json({ message: "Export resource not found." }, { status: 404 });
  }

  try {
    const access = await getAccessForExport(restaurantSlug, rawResource);
    if (rawResource === "orders") {
      const includeContact = new URL(request.url).searchParams.get("contact") === "1";
      const rights = await getStaffPermissionState(access);
      if (!rights.exports || (includeContact && !rights.exportCustomerContact)) {
        throw new AppError({ code: "SYS_403", module: "system", status: 403, severity: "LOW", retryable: false, message: "مجوز دریافت این خروجی را ندارید." });
      }
      await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
      if (includeContact) {
        await prisma.auditLog.create({ data: {
          actorUserId: access.user.id, restaurantId: access.restaurant.id, action: "order.customer_contact_exported",
          entityType: "Restaurant", entityId: access.restaurant.id,
        } });
      }
      return await exportOrders(access.restaurant, request, includeContact);
    }

    await assertStaffPermission(access, "exports");
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, planFeatureForResource(rawResource));

    const csv = rawResource === "menu"
      ? await exportMenu(access.restaurant.id)
      : rawResource === "categories"
        ? await exportCategories(access.restaurant.id)
        : await exportTables(access.restaurant.id);

    return csvResponse(rawResource, access.restaurant.slug, csv);
  } catch (error) {
    if (error instanceof AppError && error.code === "SUB_403") {
      return attachErrorResponseSource(
        NextResponse.json(
          { error: "UPGRADE_REQUIRED", feature: planFeatureForResource(rawResource) },
          { status: 403 },
        ),
        error,
      );
    }
    throw error;
  }
}

export const GET = withApiErrorHandling(handleGet, { module: "restaurant" });
