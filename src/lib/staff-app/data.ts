import "server-only";
import { prisma } from "@/lib/prisma";
import { readModifierGroups } from "@/lib/menu-modifiers";
import { inventoryAvailability } from "@/lib/inventory";
import { itemAvailableAt, restaurantOperations } from "@/lib/restaurant-operation-options";
import { getRestaurantAnalytics } from "@/lib/restaurant-analytics";
import { staffPermissions } from "@/lib/staff-permission-options";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { qrCashBill, qrCashOrders } from "@/lib/qr-cash-bill";
import { orderCurrencyNeedsReview, refundReviewReason } from "@/lib/order-payment-summary";
import { requireAppOwner, requireAppPermission, type StaffIdentity } from "./auth";
import { StaffApiError } from "./errors";
import { issueOfflineCashGrant } from "./offline-cash";

export const ACTIVE_ORDER_STATUSES = ["NEW", "PLACED", "ACCEPTED", "PREPARING", "READY"] as const;

export async function appCatalog(identity: StaffIdentity) {
  const id = identity.access.restaurant.id;
  await assertRestaurantPlanFeature(prisma, id, "orders");
  const restaurant = await prisma.restaurant.findUniqueOrThrow({ where: { id }, select: {
    id: true, name: true, slug: true, currency: true, locale: true, timezone: true,
    operationsSettings: true, takeawayEnabled: true,
    categories: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: {
      id: true, name: true, isActive: true,
      menuItems: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: {
        id: true, categoryId: true, name: true, description: true, priceInCents: true,
        imageUrl: true, isAvailable: true, modifierGroups: true, inventoryRecipe: true, updatedAt: true,
      } },
    } },
  } });
  const projection = await inventoryAvailability(id, restaurant.timezone, restaurant.currency);
  const settings = restaurantOperations(restaurant.operationsSettings);
  const shift = identity.permissions.pos && identity.permissions.payments
    ? await prisma.posShift.findFirst({ where: { restaurantId: id, status: "OPEN" }, select: { id: true } }) : null;
  const { operationsSettings: _settings, categories, ...info } = restaurant;
  void _settings;
  return { restaurant: info, offlineCash: shift ? issueOfflineCashGrant(identity, shift.id, info.currency) : null, categories: categories.map(category => ({
    ...category, menuItems: category.menuItems.map(item => {
      const stock = projection(item);
      return { id: item.id, categoryId: item.categoryId, name: item.name, description: item.description,
        priceInCents: item.priceInCents, imageUrl: item.imageUrl, isAvailable: item.isAvailable,
        isOrderable: category.isActive && item.isAvailable && stock.stockAvailable && itemAvailableAt(settings, item.id, restaurant.timezone),
        modifierGroups: readModifierGroups(stock.modifierGroups), updatedAt: item.updatedAt };
    }),
  })) };
}

export async function appTables(identity: StaffIdentity) {
  const restaurantId = identity.access.restaurant.id;
  return prisma.table.findMany({ where: { restaurantId }, orderBy: [{ name: "asc" }, { code: "asc" }],
    select: { id: true, name: true, code: true, capacity: true, status: true, updatedAt: true,
      orders: { where: { restaurantId, status: { in: [...ACTIVE_ORDER_STATUSES] } }, select: { status: true } } },
  }).then(tables => tables.map(({ orders, ...table }) => ({ ...table, activeOrderCount: orders.length,
    readyCount: orders.filter(order => order.status === "READY").length })));
}

export async function appOrders(identity: StaffIdentity, url: URL) {
  const restaurantId = identity.access.restaurant.id;
  await assertRestaurantPlanFeature(prisma, restaurantId, "orders");
  const filter = url.searchParams.get("status") || "active";
  if (!["active", "all", "READY", "PREPARING", "COMPLETED", "NEW"].includes(filter)) throw new StaffApiError(400, "فیلتر سفارش معتبر نیست.");
  const cursor = url.searchParams.get("cursor");
  if (cursor && !await prisma.order.findFirst({ where: { id: cursor, restaurantId }, select: { id: true } })) throw new StaffApiError(400, "نشانگر صفحه معتبر نیست.");
  const scope = {
    restaurantId,
    status: { not: "AWAITING_PAYMENT" as const },
    ...(identity.access.role === "STAFF" ? { OR: [
      { tableId: { not: null }, fulfillmentType: "DINE_IN" as const },
      ...(identity.permissions.payments ? [qrCashOrders(restaurantId)] : []),
    ] } : {}),
  };
  const [orders, statusTotals] = await Promise.all([prisma.order.findMany({ where: {
    ...scope,
    ...(filter === "active" ? { status: { in: [...ACTIVE_ORDER_STATUSES] } } : filter === "all" ? {} : { status: filter as "READY" | "PREPARING" | "COMPLETED" | "NEW" }),
  }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 61,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: { id: true, idempotencyKey: true, orderNumber: true, status: true, note: true, fulfillmentType: true,
      customerName: true, totalInCents: true, currency: true, createdAt: true, updatedAt: true,
      table: { select: { id: true, name: true, code: true } },
      items: { select: { id: true, menuItemId: true, itemNameSnapshot: true, itemNotes: true, quantity: true, unitPriceInCents: true } },
      payments: { where: { restaurantId }, select: { provider: true, providerPaymentId: true, status: true, amountInCents: true, currency: true, paidAt: true, orderReviewReason: true } },
      _count: { select: { billParts: true } },
    },
  }), prisma.order.groupBy({ by: ["status"], where: scope, _count: { _all: true } })]);
  const byStatus = Object.fromEntries(statusTotals.map(row => [row.status, row._count._all]));
  const counts = {
    all: statusTotals.reduce((sum, row) => sum + row._count._all, 0),
    active: ACTIVE_ORDER_STATUSES.reduce((sum, status) => sum + (byStatus[status] || 0), 0),
    READY: byStatus.READY || 0, PREPARING: byStatus.PREPARING || 0,
  };
  const visible = orders.slice(0, 60);
  return { orders: visible.map(({ payments, idempotencyKey, _count, ...order }) => {
    if (!identity.permissions.payments) return order;
    const qr = qrCashBill({ ...order, idempotencyKey, restaurantId, payments, billPartCount: _count.billParts });
    const currencyNeedsReview = orderCurrencyNeedsReview({ ...order, payments });
    const received = payments.filter(payment => payment.status === "SUCCEEDED" && payment.currency === order.currency).reduce((sum, payment) => sum + payment.amountInCents, 0);
    const closed = order.status === "CANCELLED" || order.status === "REJECTED";
    const canCollectPos = !closed && order.status !== "DRAFT" && !_count.billParts && payments.some(payment => payment.providerPaymentId?.startsWith("pos:")) && !payments.some(payment => ["ZARINPAL", "STRIPE"].includes(payment.provider) || payment.status === "REFUNDED");
    const receipt = qr?.kind === "receipt" ? qr.payment : null;
    const qrReceipt = receipt?.status === "SUCCEEDED" && (receipt.provider === "CASH" || receipt.provider === "CARD") ? {
      method: receipt.provider, currency: receipt.currency, amountInCents: receipt.amountInCents,
    } : undefined;
    const refundPending = payments.some(payment => refundReviewReason(order.status, payment));
    const refunded = payments.some(payment => payment.status === "REFUNDED");
    return { ...order, receivedInCents: received, remainingInCents: closed || currencyNeedsReview ? 0 : Math.max(0, order.totalInCents - received),
      canCollect: !currencyNeedsReview && (canCollectPos || qr?.kind === "pending"), currencyNeedsReview, isQrCashBill: !!qr, qrReceipt, refundPending, refunded };
  }), counts, nextCursor: orders.length > 60 ? visible[visible.length - 1].id : null };
}

export async function appRequests(identity: StaffIdentity) {
  return prisma.waiterRequest.findMany({ where: { restaurantId: identity.access.restaurant.id, status: { not: "DONE" } },
    orderBy: { createdAt: "asc" }, take: 200,
    select: { id: true, type: true, message: true, status: true, createdAt: true, updatedAt: true,
      table: { select: { id: true, name: true, code: true } } },
  });
}

export async function appSummary(identity: StaffIdentity) {
  const restaurantId = identity.access.restaurant.id;
  const [activeOrders, readyOrders, openTables, requests, report] = await Promise.all([
    prisma.order.count({ where: { restaurantId, status: { in: [...ACTIVE_ORDER_STATUSES] } } }),
    prisma.order.count({ where: { restaurantId, status: "READY" } }),
    prisma.table.count({ where: { restaurantId, orders: { some: { restaurantId, status: { in: [...ACTIVE_ORDER_STATUSES] } } } } }),
    prisma.waiterRequest.count({ where: { restaurantId, status: { not: "DONE" } } }),
    identity.permissions.reports ? getRestaurantAnalytics(restaurantId, "today") : null,
  ]);
  return { activeOrders, readyOrders, openTables, requests,
    ...(report ? { revenue: report.revenue, totalOrders: report.orders.total } : {}), updatedAt: new Date() };
}

export async function appStaff(identity: StaffIdentity) {
  requireAppOwner(identity);
  await assertRestaurantPlanFeature(prisma, identity.access.restaurant.id, "staff");
  return prisma.restaurantUser.findMany({ where: { restaurantId: identity.access.restaurant.id }, orderBy: { createdAt: "asc" },
    select: { id: true, userId: true, role: true, isActive: true, permissions: true, updatedAt: true,
      user: { select: { name: true, email: true, isActive: true } } },
  }).then(members => members.map(member => ({ ...member, permissions: staffPermissions(member.role, member.permissions) })));
}

export function menuManagementAccess(identity: StaffIdentity) { requireAppPermission(identity, "menu"); }
