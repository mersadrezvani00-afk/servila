import {settledSale} from "./settled-sales";
import "server-only";
import { createHash } from "node:crypto";
import { Prisma, type MenuVisitSource } from "@prisma/client";
import { z } from "zod";
import { prisma } from "./prisma";
import { publicMenuEnabled, publicMenuGate, publicRestaurantWhere } from "./public-menu-access";
import { localClock } from "./restaurant-operation-options";

export const visitSources = { LINK: "پیوند معمولی", MENU_QR: "QR منو", TABLE_QR: "پیوند میز" } satisfies Record<MenuVisitSource, string>;
export const menuVisitInput = z.object({
  browserKey: z.uuid(),
  qr: z.boolean().optional(),
  tableToken: z.string().min(1).max(80).optional(),
  items: z.array(z.cuid()).max(30).optional(),
  checkout: z.boolean().optional(),
}).strict();

export async function recordMenuVisit(slug: string, input: z.infer<typeof menuVisitInput>, now = new Date()) {
  const [platform, restaurant] = await Promise.all([
    prisma.platformSetting.findUnique({ where: { key: "platform" }, select: publicMenuGate }),
    prisma.restaurant.findFirst({ where: publicRestaurantWhere(slug), select: { id: true, timezone: true } }),
  ]);
  if (!restaurant || !publicMenuEnabled(platform)) return null;
  const table = input.tableToken ? await prisma.table.findFirst({
    where: { restaurantId: restaurant.id, publicToken: input.tableToken, status: "ACTIVE" }, select: { id: true },
  }) : null;
  const source: MenuVisitSource = table ? "TABLE_QR" : input.qr ? "MENU_QR" : "LINK";
  const dayKey = localClock(now, restaurant.timezone).date;
  const visitorKey = createHash("sha256").update(`${restaurant.id}:${dayKey}:${input.browserKey}`).digest("hex");
  const identity = { restaurantId: restaurant.id, dayKey, source, visitorKey };
  return prisma.$transaction(async tx => {
    // A native conflict handler also covers visits from multiple tabs opened simultaneously.
    const id = `visit-${createHash("sha256").update(`${visitorKey}:${source}`).digest("hex").slice(0, 32)}`;
    await tx.menuVisit.createMany({ data: { id, ...identity }, skipDuplicates: true });
    const visit = await tx.menuVisit.findUniqueOrThrow({ where: { visitDay: identity }, select: { id: true } });
    if (input.checkout) await tx.menuVisit.updateMany({ where: { id, checkoutAt: null }, data: { checkoutAt: now } });
    if (input.items?.length) {
      const items = await tx.menuItem.findMany({
        where: { restaurantId: restaurant.id, isAvailable: true, category: { isActive: true }, id: { in: input.items } }, select: { id: true },
      });
      if (items.length) await tx.menuItemView.createMany({ data: items.map(item => ({ visitId: id, itemId: item.id })), skipDuplicates: true });
    }
    return visit.id;
  });
}

export function activeMenuVisit(db: Prisma.TransactionClient, id: string | null, restaurantId: string, timezone: string, now: Date) {
  return id ? db.menuVisit.findFirst({
    where: { id, restaurantId, dayKey: localClock(now, timezone).date },
    select: { id: true },
  }) : null;
}

export async function restaurantMenuFunnel(restaurantId: string, from: string, until: string, source?: MenuVisitSource) {
  return prisma.$queryRaw<{ source: MenuVisitSource; visits: number; itemViews: number; checkouts: number; converted: number; orders: number; sales:number }[]>`
    SELECT v.source,
      count(*)::integer AS visits,
      coalesce(sum((SELECT count(*) FROM "MenuItemView" i WHERE i."visitId" = v.id)), 0)::integer AS "itemViews",
      count(v."checkoutAt")::integer AS checkouts,
      count(*) FILTER (WHERE counts.orders > 0)::integer AS converted,
      coalesce(sum(counts.orders), 0)::integer AS orders, coalesce(sum(counts.sales),0)::integer AS sales
    FROM "MenuVisit" v
    CROSS JOIN LATERAL (
      SELECT count(*) AS orders,count(*) FILTER (WHERE ${settledSale}) AS sales FROM orders o WHERE o."menuVisitId" = v.id AND o."restaurantId" = v."restaurantId"
        AND o.status NOT IN ('AWAITING_PAYMENT', 'DRAFT') AND o."onlinePaymentExpiredAt" IS NULL
    ) counts
    WHERE v."restaurantId" = ${restaurantId} AND v."dayKey" >= ${from} AND v."dayKey" <= ${until}
      ${source ? Prisma.sql`AND v.source = CAST(${source} AS "MenuVisitSource")` : Prisma.empty}
    GROUP BY v.source
  `;
}
