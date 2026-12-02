import "server-only";
import { Prisma } from "@prisma/client";
import { deliveredOrderStatuses, servedOrderStatuses } from "./order-feedback";
import { prisma } from "./prisma";

type Scores = { count: number; total: number; low: number };
type ShiftGroup = { shiftId: string | null; dated: boolean };
type ShiftTotals = ShiftGroup & {
  openedAt: Date | null;
  deliveries: number;
  responses: number;
  serviceCount: number;
  serviceTotal: number;
  serviceLow: number;
};
type FoodTotals = ShiftGroup & Scores & { menuItemId: string | null; name: string };
type FoodScores = Scores & { key: string; name: string };
type DateRange = { gte: Date; lt: Date };

function shiftKey(row: ShiftGroup) {
  return row.shiftId ?? (row.dated ? "unassigned" : "undated");
}

function byLowScores(a: FoodScores, b: FoodScores) {
  return b.low - a.low || b.count - a.count || a.name.localeCompare(b.name, "fa");
}

export async function getOrderFeedbackReport(restaurantId: string, range: DateRange) {
  const cohort = Prisma.sql`
    WITH cohort AS (
      SELECT o."id", o."fulfilledAt", f."orderId" AS "feedbackId", f."serviceRating",
        shift."id" AS "shiftId", shift."openedAt", o."fulfilledAt" IS NOT NULL AS "dated"
      FROM "orders" o
      LEFT JOIN "OrderFeedback" f
        ON f."orderId" = o."id" AND f."restaurantId" = o."restaurantId" AND f."createdAt" < ${range.lt}
      LEFT JOIN LATERAL (
        SELECT s."id", s."openedAt"
        FROM "PosShift" s
        WHERE s."restaurantId" = o."restaurantId" AND s."openedAt" <= o."fulfilledAt"
          AND (s."closedAt" IS NULL OR o."fulfilledAt" < s."closedAt")
        ORDER BY s."openedAt" DESC, s."id" DESC
        LIMIT 1
      ) shift ON TRUE
      WHERE o."restaurantId" = ${restaurantId}
        AND ((o."fulfillmentType" = 'DELIVERY' AND o."deliveryStatus" = 'DELIVERED'
              AND o."status"::text IN (${Prisma.join(deliveredOrderStatuses)}))
          OR (o."fulfillmentType" IS DISTINCT FROM 'DELIVERY'
              AND o."status"::text IN (${Prisma.join(servedOrderStatuses)})))
        AND ((o."fulfilledAt" >= ${range.gte} AND o."fulfilledAt" < ${range.lt}
              AND EXISTS (SELECT 1 FROM "OrderItem" i WHERE i."orderId" = o."id"))
          OR (o."fulfilledAt" IS NULL AND f."createdAt" >= ${range.gte}))
    )
  `;
  const [shiftRows, foodRows] = await prisma.$transaction([
    prisma.$queryRaw<ShiftTotals[]>`${cohort}
      SELECT "shiftId", "openedAt", "dated",
        COUNT(*) FILTER (WHERE "dated")::int AS "deliveries",
        COUNT("feedbackId")::int AS "responses",
        COUNT("serviceRating")::int AS "serviceCount",
        COALESCE(SUM("serviceRating"), 0)::int AS "serviceTotal",
        COUNT(*) FILTER (WHERE "serviceRating" <= 2)::int AS "serviceLow"
      FROM cohort
      GROUP BY "shiftId", "openedAt", "dated"
      ORDER BY "openedAt" DESC NULLS LAST, "shiftId", "dated" DESC
    `,
    prisma.$queryRaw<FoodTotals[]>`${cohort}
      SELECT c."shiftId", c."dated", r."menuItemIdSnapshot" AS "menuItemId",
        COALESCE(m."name", MAX(r."itemNameSnapshot")) AS "name",
        COUNT(*)::int AS "count", SUM(r."rating")::int AS "total",
        COUNT(*) FILTER (WHERE r."rating" <= 2)::int AS "low"
      FROM cohort c
      JOIN "OrderFoodRating" r ON r."orderId" = c."feedbackId"
      LEFT JOIN "MenuItem" m ON m."id" = r."menuItemIdSnapshot" AND m."restaurantId" = ${restaurantId}
      GROUP BY c."shiftId", c."dated", r."menuItemIdSnapshot", m."name",
        CASE WHEN r."menuItemIdSnapshot" IS NULL THEN r."itemNameSnapshot" END
    `,
  ], { isolationLevel: "RepeatableRead" });

  const foodsByKey = new Map<string, FoodScores>();
  const foodsByShift = new Map<string, FoodScores[]>();
  for (const row of foodRows) {
    const key = row.menuItemId ? `id:${row.menuItemId}` : `name:${row.name}`;
    const scores = { key, name: row.name, count: row.count, total: row.total, low: row.low };
    const group = shiftKey(row);
    const shiftFoods = foodsByShift.get(group) ?? [];
    shiftFoods.push(scores);
    foodsByShift.set(group, shiftFoods);
    const totals = foodsByKey.get(key);
    if (totals) {
      totals.count += scores.count;
      totals.total += scores.total;
      totals.low += scores.low;
    } else {
      foodsByKey.set(key, { ...scores });
    }
  }
  const shifts = shiftRows.map(row => ({
    key: shiftKey(row),
    openedAt: row.openedAt,
    dated: row.dated,
    deliveries: row.deliveries,
    responses: row.responses,
    service: { count: row.serviceCount, total: row.serviceTotal, low: row.serviceLow },
    foods: (foodsByShift.get(shiftKey(row)) ?? []).sort(byLowScores),
  }));
  return {
    deliveries: shifts.reduce((sum, shift) => sum + shift.deliveries, 0),
    datedResponses: shifts.reduce((sum, shift) => sum + (shift.dated ? shift.responses : 0), 0),
    responses: shifts.reduce((sum, shift) => sum + shift.responses, 0),
    foods: [...foodsByKey.values()].sort(byLowScores),
    shifts,
  };
}

export type OrderFeedbackReport = Awaited<ReturnType<typeof getOrderFeedbackReport>>;
