import { OrderStatus, Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { scopedOrderWhere } from "@/lib/tenant-scope";
import { requireKitchenAccess } from "@/lib/tenant";
import { getStaffPermissionState } from "@/lib/staff-permissions";
import { restaurantDateRange } from "@/lib/restaurant-dates";
import { lateOrderWhere } from "@/lib/restaurant-followup";
import { receiptPaymentSelect } from "@/lib/order-payment-summary";
import { kitchenReleasedWhere, takeawayWindowSelect } from "@/lib/takeaway-slots";
import { ORDER_ACTIVE_STATUSES } from "./order-shared";

export type KitchenOrder = Awaited<ReturnType<typeof getKitchenOrders>>["orders"][number];

export async function getKitchenOrders(restaurantSlug: string, now = new Date()) {
  const access = await requireKitchenAccess(restaurantSlug);

  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: access.restaurant.id },
    select: {
      id: true,
      name: true,
      slug: true,
      currency: true,
      locale: true,
      timezone: true,
    },
  });

  const status = { in: [...ORDER_ACTIVE_STATUSES] };
  const [orders, next] = await Promise.all([prisma.order.findMany({
    where: scopedOrderWhere(restaurant.id, {
      status,
      ...kitchenReleasedWhere(now),
    }),
    orderBy: [{ createdAt: "asc" }, { orderNumber: "asc" }],
    select: {
      id: true,
      orderNumber: true,
      status: true,
      statusEnteredAt: true,
      customerName: true,
      customerPhone: true,
      fulfillmentType: true,
      kitchenReleaseAt: true,
      takeawaySlot: { select: takeawayWindowSelect },
      deliveryAddress: true,
      note: true,
      subtotalInCents: true,
      discountInCents: true,
      taxInCents: true,
      serviceInCents: true,
      totalInCents: true,
      currency: true,
      createdAt: true,
      updatedAt: true,
      table: {
        select: {
          id: true,
          name: true,
          code: true,
        },
      },
      items: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          quantity: true,
          unitPriceInCents: true,
          totalPriceInCents: true,
          itemNameSnapshot: true,
          menuItem: { select: { category: { select: { id: true, name: true } } } },
          itemNotes: true,
        },
      },
      payments: {
        where: { restaurantId: restaurant.id },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          amountInCents: true,
          currency: true,
          provider: true,
          status: true,
          createdAt: true,
        },
      },
    },
  }), prisma.order.findFirst({
    where: { restaurantId: restaurant.id, status, kitchenReleaseAt: { gt: now } },
    orderBy: { kitchenReleaseAt: "asc" },
    select: { kitchenReleaseAt: true },
  })]);

  const permissions = await getStaffPermissionState(access);
  orders.sort((a, b) => (a.kitchenReleaseAt ?? a.createdAt).valueOf() -
    (b.kitchenReleaseAt ?? b.createdAt).valueOf() || a.orderNumber - b.orderNumber);
  return { restaurant, orders, permissions, nextReleaseAt: next?.kitchenReleaseAt?.toISOString() ?? null, syncedAt: now.toISOString() };
}

export type ManagementOrderFilters = {
  search?: string;
  status?: string;
  tableId?: string;
  dateFrom?: string;
  dateTo?: string;
  currencyReview?: string;
  late?: string;
  page?: string;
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

export async function getManagementOrders(restaurantSlug: string, filters: ManagementOrderFilters) {
  const access = await requireKitchenAccess(restaurantSlug);

  const pageSize = 20;
  const page = Math.max(1, Number(filters.page) || 1);
  const search = filters.search?.trim() ?? "";
  const orderNumber = Number(search);
  const status = filters.status?.trim() ?? "";
  const statuses = MANAGEMENT_STATUS_FILTERS[status] ?? [];
  const currencyReview = filters.currencyReview === "1" ? "1" : "";
  const late = filters.late === "1" ? "1" : "";
  const tableId = filters.tableId?.trim() ?? "";
  const searchFilters: Prisma.OrderWhereInput[] = search
    ? [
        { id: { contains: search, mode: "insensitive" } },
        { table: { name: { contains: search, mode: "insensitive" } } },
        { table: { code: { contains: search, mode: "insensitive" } } },
        ...(Number.isInteger(orderNumber) && orderNumber >= 0 && orderNumber <= 2_147_483_647 ? [{ orderNumber }] : []),
      ]
    : [];

  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: access.restaurant.id },
    select: {
      id: true,
      name: true,
      slug: true,
      currency: true,
      locale: true,
      timezone: true,
      tables: {
        orderBy: { name: "asc" },
        select: { id: true, name: true, code: true },
      },
    },
  });

  const createdAt = restaurantDateRange(filters.dateFrom, filters.dateTo, restaurant.timezone);
  const where: Prisma.OrderWhereInput = {
    restaurantId: restaurant.id,
    status: statuses.length > 0 ? { in: statuses } : { not: "AWAITING_PAYMENT" },
    ...(currencyReview ? { currency: null } : {}),
    ...(tableId ? { tableId } : {}),
    ...(createdAt ? { createdAt } : {}),
    ...(late ? { AND: [lateOrderWhere()] } : {}),
    ...(searchFilters.length > 0 ? { OR: searchFilters } : {}),
  };

  const [orders, totalOrders] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: [{ createdAt: late ? "asc" : "desc" }, { id: late ? "asc" : "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        orderNumber: true,
        status: true,
        customerName: true,
        customerPhone: true,
        fulfillmentType: true,
        takeawaySlot: { select: takeawayWindowSelect },
        deliveryAddress: true,
        note: true,
        subtotalInCents: true,
        discountInCents: true,
        taxInCents: true,
        serviceInCents: true,
        totalInCents: true,
        currency: true,
        createdAt: true,
        updatedAt: true,
        table: { select: { id: true, name: true, code: true } },
        _count: access.role !== "KITCHEN_STAFF" ? { select: {
          messages: { where: { sender: "GUEST", staffReadAt: null } },
          changeRequests: { where: { status: { in: ["REQUESTED", "REFUND_REVIEW"] } } },
        } } : false,
        items: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            quantity: true,
            unitPriceInCents: true,
            totalPriceInCents: true,
            itemNameSnapshot: true,
            menuItem: { select: { category: { select: { id: true, name: true } } } },
            itemNotes: true,
          },
        },
        payments: {
          where: { restaurantId: restaurant.id },
          orderBy: { createdAt: "desc" },
          select: receiptPaymentSelect,
        },
      },
    }),
    prisma.order.count({ where }),
  ]);

  return {
    restaurant,
    orders: orders.map(({ _count, ...order }) => ({ ...order, unreadMessages: _count?.messages ?? 0, needsChangeReview: Boolean(_count?.changeRequests) })),
    canReadConversations: access.role !== "KITCHEN_STAFF",
    pagination: {
      page,
      pageSize,
      totalOrders,
      totalPages: Math.max(1, Math.ceil(totalOrders / pageSize)),
    },
    filters: {
      search,
      status,
      tableId,
      dateFrom: filters.dateFrom ?? "",
      dateTo: filters.dateTo ?? "",
      currencyReview,
      late,
    },
    permissions: await getStaffPermissionState(access),
  };
}
