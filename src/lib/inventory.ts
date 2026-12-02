import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { AppError } from "./errors";
import { inventoryDay, inventoryUsage, readInventoryRecipe } from "./inventory-options";
import { readModifierGroups } from "./menu-modifiers";

const stockError = (message: string) => new AppError({ code: "ORD_220", module: "order", message, severity: "LOW", status: 409, retryable: false });
export async function reserveOrderInventory(tx: Prisma.TransactionClient, restaurantId: string, orderId: string, now = new Date(), pickupAt = now) {
  await tx.$queryRaw`SELECT id FROM orders WHERE id=${orderId} AND "restaurantId"=${restaurantId} FOR UPDATE`;
  const order = await tx.order.findFirst({ where: { id: orderId, restaurantId }, select: { inventoryHandledAt: true, currency: true, items: true, restaurant: { select: { timezone: true } } } });
  if (!order) throw stockError("سفارش این رستوران پیدا نشد.");
  if (order.inventoryHandledAt) return;
  const items = await tx.menuItem.findMany({ where: { restaurantId, id: { in: order.items.flatMap(item => item.menuItemId ? [item.menuItemId] : []) } }, select: { id: true, inventoryRecipe: true } });
  const required = new Map<string, number>();
  for (const line of order.items) {
    const item = items.find(item => item.id === line.menuItemId);
    if (!item?.inventoryRecipe) continue;
    const snapshot = line.modifiersSnapshot as { options?: { optionId: string }[] } | null;
    const consumption = inventoryUsage(readInventoryRecipe(item.inventoryRecipe), snapshot?.options?.map(option => option.optionId) ?? [], line.quantity);
    for (const [id, amount] of consumption) { const sum = (required.get(id) ?? 0) + amount; if (sum > 2_147_483_647) throw stockError("مقدار مصرف از سقف موجودی بیشتر است."); required.set(id, sum); }
  }
  if (!required.size) {
    await tx.order.updateMany({ where: { restaurantId, id: orderId }, data: { inventoryHandledAt: now } });
    return;
  }
  if (!order.currency) throw stockError("واحد پول این سفارش برای ثبت هزینهٔ موجودی نامشخص است.");
  const ids = [...required.keys()].sort();
  await tx.$queryRaw`SELECT id FROM "InventoryResource" WHERE "restaurantId"=${restaurantId} AND id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
  const resources = await tx.inventoryResource.findMany({ where: { restaurantId, id: { in: ids }, isActive: true } });
  if (resources.length !== ids.length) throw stockError("یکی از منابع موجودی دیگر فعال نیست؛ سفارش را بررسی کنید.");
  const day = inventoryDay(now, order.restaurant.timezone);
  const pickupDay = inventoryDay(pickupAt, order.restaurant.timezone);
  for (const resource of resources) {
    const quantityMilli = required.get(resource.id)!;
    if (resource.daily && pickupDay !== day) throw stockError(`موجودی روزانهٔ «${resource.name}» برای تاریخ دریافت هنوز قابل رزرو نیست.`);
    if (resource.currency !== order.currency || (resource.daily && resource.dayKey !== day) || resource.quantityMilli < quantityMilli) throw stockError(`موجودی «${resource.name}» کافی نیست؛ تعداد یا انتخاب‌های سفارش را تغییر دهید.`);
    const changed = await tx.inventoryResource.updateMany({ where: { id: resource.id, restaurantId, quantityMilli: { gte: quantityMilli }, updatedAt: resource.updatedAt }, data: { quantityMilli: { decrement: quantityMilli } } });
    if (changed.count !== 1) throw stockError("موجودی همزمان تغییر کرده؛ دوباره تلاش کنید.");
    await tx.inventoryAllocation.create({ data: { restaurantId, orderId, resourceId: resource.id, quantityMilli, unitCostInCents: resource.unitCostInCents,
      costInCents: BigInt(quantityMilli) * BigInt(resource.unitCostInCents) / BigInt(1000), currency: resource.currency, dayKey: resource.daily ? day : null, resourceName: resource.name, unit: resource.unit } });
    await tx.inventoryMovement.create({ data: { restaurantId, resourceId: resource.id, orderId, deltaMilli: -quantityMilli, balanceMilli: resource.quantityMilli - quantityMilli, kind: "ORDER", reason: "رزرو موجودی سفارش" } });
  }
  await tx.order.updateMany({ where: { restaurantId, id: orderId }, data: { inventoryHandledAt: now } });
}

export async function releaseOrderInventory(tx: Prisma.TransactionClient, restaurantId: string, orderId: string, restore: boolean, now = new Date()) {
  const allocations = await tx.inventoryAllocation.findMany({ where: { restaurantId, orderId, status: "DEDUCTED" }, orderBy: { resourceId: "asc" } });
  if (!allocations.length) return;
  const restaurant = await tx.restaurant.findUniqueOrThrow({ where: { id: restaurantId }, select: { timezone: true } });
  const today = inventoryDay(now, restaurant.timezone);
  for (const allocation of allocations) {
    await tx.$queryRaw`SELECT id FROM "InventoryResource" WHERE id=${allocation.resourceId} AND "restaurantId"=${restaurantId} FOR UPDATE`;
    const resource = await tx.inventoryResource.findFirstOrThrow({ where: { id: allocation.resourceId, restaurantId } });
    const canRestore = restore && (!resource.daily || (resource.dayKey === today && allocation.dayKey === today));
    const changed = await tx.inventoryAllocation.updateMany({ where: { id: allocation.id, restaurantId, status: "DEDUCTED" }, data: { status: canRestore ? "RESTORED" : "WASTED" } });
    if (!changed.count) continue;
    if (canRestore) {
      if (resource.quantityMilli + allocation.quantityMilli > 2_147_483_647) throw stockError("برگشت موجودی از سقف مجاز بیشتر است.");
      await tx.inventoryResource.updateMany({ where: { id: resource.id, restaurantId }, data: { quantityMilli: { increment: allocation.quantityMilli } } });
    }
    await tx.inventoryMovement.create({ data: { restaurantId, resourceId: resource.id, orderId, deltaMilli: canRestore ? allocation.quantityMilli : 0,
      balanceMilli: resource.quantityMilli + (canRestore ? allocation.quantityMilli : 0), kind: canRestore ? "RESTORE" : "WASTE", reason: canRestore ? "برگشت لغو پیش از آماده‌سازی" : "لغو پس از آماده‌سازی یا پایان روز؛ بدون برگشت به فروش" } });
  }
}

// Fresh public/POS projection; no stock quantity or supplier/cost data leaks.
export async function inventoryAvailability(restaurantId: string, timeZone: string, currency: string, now = new Date()) {
  const resources = await prisma.inventoryResource.findMany({ where: { restaurantId } });
  const day = inventoryDay(now, timeZone);
  const balances = new Map(resources.map(resource => [resource.id, resource.isActive && resource.currency === currency && (!resource.daily || resource.dayKey === day) ? resource.quantityMilli : 0]));
  return <T extends { inventoryRecipe?: unknown; modifierGroups?: unknown; isAvailable?: boolean }>(item: T) => {
    const { inventoryRecipe, ...view } = item;
    if (!inventoryRecipe) return { ...view, stockAvailable: true, stockIssue: null, stockUnavailableOptionIds: [] as string[] };
    const recipe = readInventoryRecipe(inventoryRecipe), groups = readModifierGroups(item.modifierGroups);
    const fits = (selected: string[]) => [...inventoryUsage(recipe, selected, 1)].every(([id, amount]) => (balances.get(id) ?? 0) >= amount);
    const stockUnavailableOptionIds: string[] = [];
    if (!fits([])) return { ...view, modifierGroups: groups, isAvailable: false, stockAvailable: false, stockIssue: "inventory" as const, stockUnavailableOptionIds };

    const adjusted = groups.map(group => ({ ...group, options: group.options.map(option => {
      if (!option.isAvailable || fits([option.id])) return option;
      stockUnavailableOptionIds.push(option.id);
      return { ...option, isAvailable: false };
    }) }));
    const available = adjusted.every(group => group.options.filter(option => option.isAvailable).length >= group.minSelections);
    return {
      ...view,
      modifierGroups: available ? adjusted : groups,
      isAvailable: item.isAvailable !== false && available,
      stockAvailable: available,
      stockIssue: available ? null : "required-options" as const,
      stockUnavailableOptionIds,
    };
  };
}
