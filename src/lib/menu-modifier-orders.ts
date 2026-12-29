import {planEntitlementWhere,selectionIds} from "./subscriptions";
import "server-only";
import type { Prisma } from "@prisma/client";
import { AppError } from "@/lib/errors";
import {
  MAX_ORDER_AMOUNT, modifierCartSchema, modifierLineKey, resolveModifiers,
  ModifierValidationError, type ModifierCartEntry,
} from "@/lib/menu-modifiers";

// Shared by public checkout and POS, inside their existing serializable transactions.
// All option names and prices come from a tenant-scoped MenuItem, never the request.
export async function priceModifierOrder(
  transaction: Prisma.TransactionClient,
  restaurantId: string,
  input: ModifierCartEntry[],
  tableId?:string|null,
) {
  try {
    const parsed = modifierCartSchema.safeParse(input);
    if (!parsed.success) throw new ModifierValidationError("سبد سفارش معتبر نیست.");
    const cart = parsed.data;
    const ids = [...new Set(cart.map((entry) => entry.id))];
    const active=await transaction.subscription.findFirst({where:{restaurantId,...planEntitlementWhere()},orderBy:{createdAt:"desc"},select:{selection:true}});
    const allowedItems=selectionIds(active?.selection,"items"),allowedTables=selectionIds(active?.selection,"tables");
    if((allowedItems && ids.some(id=>!allowedItems.includes(id))) || (tableId && allowedTables && !allowedTables.includes(tableId))) throw new ModifierValidationError("میز یا آیتم خارج از انتخاب پلن است. منو را تازه کنید.");
    const items = await transaction.menuItem.findMany({
      where: { restaurantId, id: { in: ids }, isAvailable: true,
        category: { restaurantId, isActive: true } },
      select: { id: true, name: true, priceInCents: true, modifierGroups: true, preparationMinutes: true },
    });
    if (items.length !== ids.length) throw new ModifierValidationError("یک یا چند آیتم سفارش دیگر در دسترس نیست.");
    const itemsById = new Map(items.map((item) => [item.id, item]));
    const seen = new Set<string>();
    let subtotalInCents = 0;
    const orderItems = cart.map((entry) => {
      const item = itemsById.get(entry.id)!;
      const resolved = resolveModifiers(item.priceInCents, item.modifierGroups, entry.selections);
      const key = modifierLineKey(item.id, resolved.selections);
      if (seen.has(key)) throw new ModifierValidationError("گزینه‌های یکسان را در یک ردیف سبد جمع کنید.");
      seen.add(key);
      if (entry.expectedUnitPriceInCents !== undefined && entry.expectedUnitPriceInCents !== resolved.unitPriceInCents) {
        throw new ModifierValidationError("قیمت آیتم تغییر کرده است. منو را تازه‌سازی و سفارش را بررسی کنید.", "ORD_211");
      }
      const totalPriceInCents = resolved.unitPriceInCents * entry.quantity;
      subtotalInCents += totalPriceInCents;
      if (subtotalInCents > MAX_ORDER_AMOUNT) throw new ModifierValidationError("مبلغ سفارش از سقف مجاز بیشتر است.");
      return {
        menuItemId: item.id, itemNameSnapshot: item.name, quantity: entry.quantity, preparationMinutes: item.preparationMinutes,
        unitPriceInCents: resolved.unitPriceInCents, totalPriceInCents,
        // Existing kitchen, receipts and order APIs already consume itemNotes.
        itemNotes: resolved.summary || null,
        modifiersSnapshot: resolved.snapshot.options.length ? resolved.snapshot as unknown as Prisma.InputJsonValue : undefined,
      };
    });
    const pricingLines = orderItems.map((line) => ({ menuItemId: line.menuItemId, quantity: line.quantity, unitPriceInCents: line.unitPriceInCents, basePriceInCents: itemsById.get(line.menuItemId)!.priceInCents }));
    return { subtotalInCents, orderItems, pricingLines };
  } catch (error) {
    if (error instanceof ModifierValidationError) throw new AppError({
      code: error.code, message: error.message, module: "order", severity: "LOW", status: 422, retryable: false,
    }, { context: { restaurantId } });
    throw error;
  }
}
