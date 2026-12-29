import type { Prisma } from "@prisma/client";
import { withPaymentTransaction } from "./payments/order-hold";
import { PAYMENT_PENDING_TTL_MINUTES } from "./payments/pending-ttl";
import { selectionIds, planEntitlementWhere } from "./subscriptions";

type Selection = { items: string[]; tables: string[] };
export function selectedForPlan<T extends { id: string }>(
  rows: T[],
  value: Prisma.JsonValue | undefined,
  key: keyof Selection,
  max: number | null,
) {
  if (max === null) return rows;
  const ids = selectionIds(value, key);
  if (!Array.isArray(ids)) return rows.slice(0, max);
  const selected = new Set(ids);
  return rows.filter((row) => selected.has(row.id)).slice(0, max);
}

export class PlanChoiceError extends Error {}
export function activateFreePlan(input: {
  restaurantId: string;
  actorUserId: string;
  planId: string;
  itemIds: string[];
  tableIds: string[];
}) {
  const { restaurantId, actorUserId, planId } = input;
  return withPaymentTransaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Restaurant" WHERE id=${restaurantId} FOR UPDATE`;
    const [plan, owner, settings, active, pending] = await Promise.all([
      tx.subscriptionPlan.findFirst({ where: { id: planId, isActive: true, publiclyListed: true, priceInCents: 0 } }),
      tx.restaurantUser.findFirst({
        where: {
          restaurantId,
          userId: actorUserId,
          isActive: true,
          role: "RESTAURANT_OWNER",
          user: { isActive: true },
          restaurant: { status: "ACTIVE" },
        },
      }),
      tx.platformSetting.findUnique({ where: { key: "platform" } }),
      tx.subscription.findFirst({
        where: { restaurantId, ...planEntitlementWhere() },
        orderBy: { createdAt: "desc" },
        include: { plan: true },
      }),
      tx.payment.findFirst({
        where: {
          restaurantId,
          subscriptionId: { not: null },
          status: "PENDING",
          createdAt: { gte: new Date(Date.now() - PAYMENT_PENDING_TTL_MINUTES * 60000) },
        },
      }),
    ]);
    if (!owner || !plan || settings?.maintenanceMode || settings?.enableSubscriptions === false)
      throw new PlanChoiceError("فعال‌سازی این پلن در دسترس نیست.");
    if (pending) throw new PlanChoiceError("ابتدا وضعیت پرداخت اشتراک در انتظار را مشخص کنید.");
    if (active?.status === "ACTIVE" && active.plan.priceInCents > 0)
      throw new PlanChoiceError("تا پایان اشتراک پرداخت‌شده، پلن فعلی حفظ می‌شود.");
    const selection: Partial<Selection> = {};
    for (const [key, ids, limit] of [
      ["items", input.itemIds, plan.maxMenuItems],
      ["tables", input.tableIds, plan.maxTables],
    ] as const) {
      const where = { restaurantId };
      const count = key === "items" ? await tx.menuItem.count({ where }) : await tx.table.count({ where });
      if (limit === null || count <= limit) continue;
      const allowed = { restaurantId, id: { in: ids } };
      if (
        ids.length > limit ||
        (limit > 0 && !ids.length) ||
        (key === "items" ? await tx.menuItem.count({ where: allowed }) : await tx.table.count({ where: allowed })) !==
          ids.length
      ) {
        throw new PlanChoiceError(
          "انتخاب " + (key === "items" ? "آیتم‌ها" : "میزها") + " را بررسی کنید. سقف مجاز " + limit + " است.",
        );
      }
      selection[key] = ids;
    }
    if (active?.planId === planId && active.status === "ACTIVE") {
      await tx.subscription.update({ where: { id: active.id }, data: { selection } });
      return active.id;
    }
    const now = new Date();
    await tx.restaurant.update({ where: { id: restaurantId }, data: { updatedAt: now } });
    await tx.subscription.updateMany({
      where: { restaurantId, status: { in: ["ACTIVE", "TRIALING", "PAST_DUE"] } },
      data: { status: "CANCELLED", cancelledAt: now },
    });
    const row = await tx.subscription.create({
      data: {
        restaurantId,
        planId,
        selection,
        status: "ACTIVE",
        currentPeriodStart: now,
        currentPeriodEnd: new Date("9999-01-01T00:00:00Z"),
      },
    });
    await tx.auditLog.create({
      data: {
        actorUserId,
        restaurantId,
        entityType: "Subscription",
        entityId: row.id,
        action: "subscription.free_activated",
        metadata: { planId },
      },
    });
    return row.id;
  });
}
