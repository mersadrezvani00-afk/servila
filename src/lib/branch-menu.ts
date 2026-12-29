import "server-only";
import { z } from "zod";
import { ownedAccountingBranches } from "./branch-accounting";
import { withPaymentTransaction } from "./payments/order-hold";
import { readModifierGroups, validateModifierPrices } from "./menu-modifiers";
import { customerError } from "./customer-auth";
import { assertRestaurantPlanFeature } from "./plan-features";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

export async function branchMenuDiff(
  ownerId: string,
  source: string,
  target: string,
  db: Prisma.TransactionClient = prisma,
) {
  const branches = await ownedAccountingBranches(ownerId, db);
  const from = branches.find((b) => b.id === source),
    to = branches.find((b) => b.id === target);
  if (!from || !to || source === target || from.currency !== to.currency)
    throw customerError("مالکیت یا ارز شعبه معتبر نیست.");
  for (const id of [source, target]) await assertRestaurantPlanFeature(db, id, "menuSettings");
  const items = await db.menuItem.findMany({
    where: { restaurantId: { in: [source, target] } },
    select: {
      id: true,
      slug: true,
      restaurantId: true,
      name: true,
      priceInCents: true,
      modifierGroups: true,
      updatedAt: true,
    },
    orderBy: { slug: "asc" },
  });
  const dest = new Map(items.filter((i) => i.restaurantId === target).map((i) => [i.slug, i]));
  const rows = items
    .filter((i) => i.restaurantId === source)
    .flatMap((item) => {
      const local = dest.get(item.slug);
      if (!local || (item.name === local.name && item.priceInCents === local.priceInCents)) return [];
      return [
        { item, local, version: [item.id, item.updatedAt.getTime(), local.id, local.updatedAt.getTime()].join(".") },
      ];
    });
  return { from, to, rows };
}
export async function syncBranchMenu(ownerId: string, source: string, target: string, raw: unknown) {
  const { versions, prices, names } = z
    .object({ versions: z.array(z.string().max(180)).min(1).max(200), prices: z.boolean(), names: z.boolean() })
    .parse(raw);
  if (!prices && !names) throw customerError("حداقل یک فیلد را انتخاب کنید.");
  return withPaymentTransaction(async (tx) => {
    const { rows, to } = await branchMenuDiff(ownerId, source, target, tx);
    const selected = rows.filter((r) => versions.includes(r.version));
    if (selected.length !== versions.length) throw customerError("منو تغییر کرده است. پیش‌نمایش را تازه کنید.");
    for (const { item, local } of selected) {
      if (prices) validateModifierPrices(item.priceInCents, readModifierGroups(local.modifierGroups));
      const data = { ...(prices ? { priceInCents: item.priceInCents } : {}), ...(names ? { name: item.name } : {}) };
      await tx.menuItem.update({ where: { id: local.id, restaurantId: target, updatedAt: local.updatedAt }, data });
      await tx.auditLog.create({
        data: {
          restaurantId: target,
          actorUserId: ownerId,
          action: "menu.branch_sync",
          entityType: "MenuItem",
          entityId: local.id,
          metadata: {
            source,
            sourceId: item.id,
            before: { name: local.name, priceInCents: local.priceInCents },
            after: data,
          },
        },
      });
    }
    return { slug: to.slug, count: selected.length };
  });
}
