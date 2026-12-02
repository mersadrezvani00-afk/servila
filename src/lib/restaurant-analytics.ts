import type {
  OrderStatus,
  PaymentStatus,
  RestaurantOrderMode,
} from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { calendarDateKey, restaurantCalendar, shiftCalendarDate, utcCalendarDate, type CalendarDate } from "./restaurant-dates";
import {
  scopedMenuItemWhere,
  scopedOrderWhere,
  scopedPaymentWhere,
} from "@/lib/tenant-scope";

export const analyticsPeriods = ["today", "week", "month"] as const;

export type AnalyticsPeriod = (typeof analyticsPeriods)[number];

type PaymentState = "paid" | "pending" | "failed";

export type RestaurantAnalytics = {
  period: AnalyticsPeriod;
  periodLabel: string;
  periodRange: { gte: Date; lt: Date };
  reportCurrency: string;
  currencyOptions: string[];
  unknownCurrencyOrderCount: number;
  restaurant: {
    currency: string;
    locale: string;
    name: string;
    orderMode: RestaurantOrderMode;
    timezone: string;
  };
  revenue: {
    today: number;
    week: number;
    month: number;
    selected: number;
    online: number;
    cash: number;
    card: number;
    other: number;
    daily: Array<{ key: string; label: string; value: number }>;
  };
  orders: {
    total: number;
    averageValue: number;
    byPaymentState: Record<PaymentState, number>;
    byEntryMode: {
      table: number;
      open: number;
      hybridConfigured: number;
      historicalHybridAvailable: false;
    };
  };
  menu: {
    topSelling: Array<{ id: string; name: string; quantity: number }>;
    leastSelling: Array<{ id: string; name: string; quantity: number }>;
  };
};

function getRanges(now: Date, { dateAt, startOfDay }: ReturnType<typeof restaurantCalendar>) {
  const todayParts = dateAt(now);
  const today = startOfDay(todayParts);
  const week = startOfDay(shiftCalendarDate(todayParts, -6));
  const month = startOfDay({ ...todayParts, day: 1 });
  const tomorrow = startOfDay(shiftCalendarDate(todayParts, 1));
  const end = new Date(Math.min(tomorrow.valueOf(), now.valueOf() + 1));

  return { month, today, todayParts, week, end };
}

function paymentEventDate(payment: { createdAt: Date; paidAt: Date | null }) {
  return payment.paidAt ?? payment.createdAt;
}

function paymentState(
  statuses: PaymentStatus[],
  orderStatus: OrderStatus,
  received: number,
  total: number,
): PaymentState {
  if (statuses.includes("SUCCEEDED") && received >= total) return "paid";
  if (orderStatus === "CANCELLED" || orderStatus === "REJECTED") return "failed";
  if (received > 0 || statuses.includes("PENDING") || statuses.length === 0) return "pending";
  return "failed";
}

function periodStart(
  period: AnalyticsPeriod,
  ranges: ReturnType<typeof getRanges>,
) {
  if (period === "today") return ranges.today;
  if (period === "week") return ranges.week;
  return ranges.month;
}

function periodLabel(period: AnalyticsPeriod) {
  return {
    month: "این ماه",
    today: "امروز",
    week: "۷ روز اخیر",
  }[period];
}

function dayLabel(parts: CalendarDate, formatter: Intl.DateTimeFormat) {
  return formatter.format(utcCalendarDate(parts));
}

function earliestDate(...values: Date[]) {
  return new Date(Math.min(...values.map((value) => value.getTime())));
}

export async function getRestaurantAnalytics(
  restaurantId: string,
  period: AnalyticsPeriod,
  now = new Date(),
  requestedCurrency?: string,
): Promise<RestaurantAnalytics> {
  const restaurant = await prisma.restaurant.findUniqueOrThrow({
    where: { id: restaurantId },
    select: {
      currency: true,
      locale: true,
      name: true,
      orderMode: true,
      timezone: true,
    },
  });
  const calendar = restaurantCalendar(restaurant.timezone);
  const ranges = getRanges(now, calendar);
  const selectedStart = periodStart(period, ranges);
  const revenueStart = earliestDate(ranges.month, ranges.week, ranges.today);

  const [grossPayments, selectedOrders, itemSales, menuItems, refunds] =
    await Promise.all([
      prisma.payment.findMany({
        where: scopedPaymentWhere(restaurantId, {
          order: { restaurantId },
          AND: [{ OR: [{ status: "SUCCEEDED" }, { status: "REFUNDED", posRefund: { isNot: null } }] }],
          OR: [
            { paidAt: { gte: revenueStart, lt: ranges.end } },
            { paidAt: null, createdAt: { gte: revenueStart, lt: ranges.end } },
          ],
        }),
        select: {
          amountInCents: true,
          currency: true,
          createdAt: true,
          paidAt: true,
          provider: true,
        },
      }),
      prisma.order.findMany({
        where: scopedOrderWhere(restaurantId, {
          createdAt: { gte: selectedStart, lt: ranges.end },
          status: { not: "AWAITING_PAYMENT" },
        }),
        select: {
          id: true,
          status: true,
          tableId: true,
          totalInCents: true,
          currency: true,
          payments: {
            where: { restaurantId },
            select: { status: true, amountInCents: true, currency: true },
          },
        },
      }),
      prisma.orderItem.groupBy({
        by: ["menuItemId"],
        where: {
          menuItemId: { not: null },
          order: {
            createdAt: { gte: selectedStart, lt: ranges.end },
            restaurantId,
            status: { notIn: ["CANCELLED", "REJECTED", "DRAFT", "AWAITING_PAYMENT"] },
          },
        },
        _sum: { quantity: true },
      }),
      prisma.menuItem.findMany({
        where: scopedMenuItemWhere(restaurantId),
        select: { id: true, name: true },
      }),
      prisma.posRefund.findMany({ where: { restaurantId, createdAt: { gte: revenueStart, lt: ranges.end } }, select: { amountInCents: true, currency: true, createdAt: true, provider: true } }),
    ]);
  const currencyOptions = [...new Set([restaurant.currency, ...grossPayments.map(payment => payment.currency), ...refunds.map(refund => refund.currency),
    ...selectedOrders.flatMap(order => order.currency ? [order.currency] : [])])];
  const reportCurrency = requestedCurrency && currencyOptions.includes(requestedCurrency) ? requestedCurrency : restaurant.currency;
  const successfulPayments = [...grossPayments, ...refunds.map(refund => ({ ...refund, amountInCents: -refund.amountInCents, paidAt: refund.createdAt }))]
    .filter(payment => payment.currency === reportCurrency);

  const revenueForRange = (start: Date) =>
    successfulPayments.reduce((total, payment) => {
      const occurredAt = paymentEventDate(payment);
      return occurredAt >= start && occurredAt < ranges.end
        ? total + payment.amountInCents
        : total;
    }, 0);

  const selectedPayments = successfulPayments.filter((payment) => {
    const occurredAt = paymentEventDate(payment);
    return occurredAt >= selectedStart && occurredAt < ranges.end;
  });
  const selectedRevenue = selectedPayments.reduce(
    (total, payment) => total + payment.amountInCents,
    0,
  );

  const dailyRevenue = new Map<string, number>();
  for (const payment of selectedPayments) {
    const key = calendarDateKey(calendar.dateAt(paymentEventDate(payment)));
    dailyRevenue.set(
      key,
      (dailyRevenue.get(key) ?? 0) + payment.amountInCents,
    );
  }

  const daily: RestaurantAnalytics["revenue"]["daily"] = [];
  const selectedParts = calendar.dateAt(selectedStart);
  const labelFormatter = new Intl.DateTimeFormat(restaurant.locale || "fa-IR", {
    calendar: "persian",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  for (
    let cursor = selectedParts;
    calendarDateKey(cursor) <= calendarDateKey(ranges.todayParts);
    cursor = shiftCalendarDate(cursor, 1)
  ) {
    const key = calendarDateKey(cursor);
    daily.push({
      key,
      label: dayLabel(cursor, labelFormatter),
      value: dailyRevenue.get(key) ?? 0,
    });
  }

  const byPaymentState: Record<PaymentState, number> = {
    failed: 0,
    paid: 0,
    pending: 0,
  };
  let tableOrders = 0;
  let openOrders = 0;
  let paidOrderValue = 0;
  let paidOrderCount = 0;

  for (const order of selectedOrders) {
    const paymentsInOrderCurrency = order.payments.filter(payment => payment.currency === order.currency);
    const state = paymentState(
      paymentsInOrderCurrency.map(({ status }) => status),
      order.status,
      paymentsInOrderCurrency.filter(payment => payment.status === "SUCCEEDED").reduce((sum, payment) => sum + payment.amountInCents, 0),
      order.totalInCents,
    );
    byPaymentState[state] += 1;
    if (state === "paid" && order.currency === reportCurrency) {
      paidOrderValue += order.totalInCents;
      paidOrderCount += 1;
    }
    if (order.tableId) tableOrders += 1;
    else openOrders += 1;
  }

  const soldQuantities = new Map(
    itemSales
      .filter(
        (item): item is typeof item & { menuItemId: string } =>
          Boolean(item.menuItemId),
      )
      .map((item) => [item.menuItemId, item._sum.quantity ?? 0]),
  );
  const menuPerformance = menuItems.map((item) => ({
    ...item,
    quantity: soldQuantities.get(item.id) ?? 0,
  }));
  const topSelling = [...menuPerformance]
    .filter((item) => item.quantity > 0)
    .sort((left, right) => right.quantity - left.quantity)
    .slice(0, 5);
  const leastSelling = [...menuPerformance]
    .sort(
      (left, right) =>
        left.quantity - right.quantity || left.name.localeCompare(right.name),
    )
    .slice(0, 5);

  return {
    period,
    periodLabel: periodLabel(period),
    periodRange: { gte: selectedStart, lt: ranges.end },
    reportCurrency,
    currencyOptions,
    unknownCurrencyOrderCount: selectedOrders.filter(order => !order.currency).length,
    restaurant,
    revenue: {
      cash: selectedPayments
        .filter(({ provider }) => provider === "CASH")
        .reduce((total, payment) => total + payment.amountInCents, 0),
      card: selectedPayments
        .filter(({ provider }) => provider === "CARD")
        .reduce((total, payment) => total + payment.amountInCents, 0),
      daily,
      month: revenueForRange(ranges.month),
      online: selectedPayments
        .filter(({ provider }) => provider === "ZARINPAL" || provider === "STRIPE")
        .reduce((total, payment) => total + payment.amountInCents, 0),
      other: selectedPayments
        .filter(({ provider }) => provider === "MANUAL")
        .reduce((total, payment) => total + payment.amountInCents, 0),
      selected: selectedRevenue,
      today: revenueForRange(ranges.today),
      week: revenueForRange(ranges.week),
    },
    orders: {
      averageValue:
        paidOrderCount > 0
          ? Math.round(paidOrderValue / paidOrderCount)
          : 0,
      byEntryMode: {
        historicalHybridAvailable: false,
        hybridConfigured:
          restaurant.orderMode === "HYBRID" ? selectedOrders.length : 0,
        open: openOrders,
        table: tableOrders,
      },
      byPaymentState,
      total: selectedOrders.length,
    },
    menu: {
      leastSelling,
      topSelling,
    },
  };
}
