import { prisma } from "@/lib/prisma";
import { readModifierGroups } from "@/lib/menu-modifiers";
import { inventoryAvailability } from "@/lib/inventory";
import { itemAvailableAt, restaurantOperations } from "@/lib/restaurant-operation-options";
import { pendingQrCashOrders, pendingQrCashPayment } from "@/lib/qr-cash-bill";
import { PosTerminal } from "./pos-terminal-view";
import { PendingPosPayments } from "./pending-pos-payments";
import { orderCurrencyNeedsReview } from "@/lib/order-payment-summary";

export async function RestaurantPosContent({
  canHandlePayments,
  restaurantId,
  restaurantSlug,
}: {
  canHandlePayments: boolean;
  restaurantId: string;
  restaurantSlug: string;
}) {
  const [restaurant, pendingPayments] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({
    where: { id: restaurantId },
    select: {
      name: true,
      currency: true,
      locale: true,
      timezone: true,
      takeawayEnabled: true,
      deliveryEnabled: true,
      customerAccountEnabled: true,
      operationsSettings: true,
      categories: {
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          menuItems: {
            where: { isAvailable: true },
            orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
            select: {
              id: true,
              name: true,
              description: true,
              imageUrl: true,
              priceInCents: true,
              modifierGroups: true,
              inventoryRecipe: true,
            },
          },
        },
      },
      tables: {
        where: { status: "ACTIVE" },
        orderBy: [{ name: "asc" }, { code: "asc" }],
        select: { id: true, name: true, code: true },
      },
    },
    }),
    prisma.payment.findMany({
      where: {
        restaurantId,
        OR: [
          { provider: "MANUAL", status: "PENDING", providerPaymentId: { startsWith: "pos:" }, order: { restaurantId, status: { notIn: ["CANCELLED", "REJECTED"] } } },
          { ...pendingQrCashPayment, order: { restaurantId, ...pendingQrCashOrders(restaurantId) } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: {
        id: true,
        orderId: true,
        provider: true,
        amountInCents: true,
        createdAt: true,
        order: {
          select: {
            orderNumber: true,
            currency: true,
            table: { select: { name: true } },
            payments: { where: { restaurantId, status: { in: ["PENDING", "SUCCEEDED", "REFUNDED"] } }, select: { status: true, currency: true } },
            billParts: { select: { id: true }, take: 1 },
          },
        },
      },
    }),
  ]);

  const stockProjection = await inventoryAvailability(restaurantId, restaurant.timezone, restaurant.currency);
  const operations = restaurantOperations(restaurant.operationsSettings);
  return (
    <PosTerminal
      categories={restaurant.categories.map((category) => ({ ...category,
        menuItems: category.menuItems.map((item) => { const view = stockProjection(item); return { ...view, modifierGroups: readModifierGroups(view.modifierGroups) }; }).filter(item => item.stockAvailable && itemAvailableAt(operations, item.id, restaurant.timezone)),
      }))}
      currency={restaurant.currency}
      locale={restaurant.locale}
      restaurantName={restaurant.name}
      restaurantSlug={restaurantSlug}
      tables={restaurant.tables}
      takeawayEnabled={restaurant.takeawayEnabled}
      deliveryEnabled={restaurant.deliveryEnabled}
      deliveryZones={operations.deliveryZones}
      customerAccountsEnabled={restaurant.customerAccountEnabled}
      canHandlePayments={canHandlePayments}
      pendingPayments={
        canHandlePayments ? <PendingPosPayments
          key="pending-pos-payments"
          locale={restaurant.locale}
          timeZone={restaurant.timezone}
          payments={pendingPayments.flatMap((payment) =>
            payment.orderId && payment.order ? [{
              id: payment.id,
              orderId: payment.orderId,
              orderNumber: payment.order.orderNumber,
              amountInCents: payment.amountInCents,
              currency: orderCurrencyNeedsReview(payment.order) ? null : payment.order.currency,
              createdAt: payment.createdAt.toISOString(),
              tableName: payment.order.table?.name ?? null,
              isQrCashBill: payment.provider === "CASH",
              hasPartialPayment: payment.order.payments.some(receipt => receipt.status === "SUCCEEDED" || receipt.status === "REFUNDED") || payment.order.billParts.length > 0,
            }] : [],
          )}
          restaurantSlug={restaurantSlug}
        /> : null
      }
    />
  );
}
