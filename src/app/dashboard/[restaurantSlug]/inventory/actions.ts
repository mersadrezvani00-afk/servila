"use server";
import {recordSupplierPayment} from "@/lib/supplier-accounts";
import {recordStockDocument} from "@/lib/stock-documents";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner, requireAdminCrossTenantAccess } from "@/lib/tenant";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { inventoryDay, inventoryRecipeSchema, parseInventoryQuantity } from "@/lib/inventory-options";
import { readModifierGroups } from "@/lib/menu-modifiers";
import { parseShiftMoney } from "@/lib/pos-shifts";
import { AppError } from "@/lib/errors";
import type { ActionResult } from "@/lib/action-result";

async function context(form: FormData) {
  const slug = z.string().min(1).max(80).parse(form.get("restaurantSlug"));
  const access = await requireRestaurantOwner(slug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("Manage restaurant inventory", access.restaurant.id);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "orders");
  const restaurant = await prisma.restaurant.findUniqueOrThrow({ where: { id: access.restaurant.id }, select: { timezone: true, currency: true } });
  return { ...access, ...restaurant };
}
const value = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const failure = (error: unknown): ActionResult => ({ success: false, message: error instanceof AppError ? error.message : "موجودی ذخیره نشد؛ اطلاعات و آخرین تغییرات را بررسی و دوباره تلاش کنید." });

export async function paySupplier(form:FormData):Promise<ActionResult>{
  const access=await context(form);
  try{
    await recordSupplierPayment(access.user.id,access.restaurant.id,Object.fromEntries(form));
    return {success:true,message:"پرداخت تأمین‌کننده ثبت شد."};
  }catch(error){return failure(error)}
}

export async function saveDocument(form:FormData):Promise<ActionResult>{
  const access=await context(form);
  try{
    await recordStockDocument(access.user.id,access.restaurant.id,{
      kind:z.enum(["PURCHASE","TRANSFER_OUT","WASTE"]).parse(value(form,"kind")),
      quantityMilli:parseInventoryQuantity(value(form,"quantity"))??0,resourceId:value(form,"resourceId"),
      documentRef:value(form,"documentRef"),supplier:value(form,"supplier"),destinationId:value(form,"destinationId"),destinationWarehouse:value(form,"destinationWarehouse"),
      unitCost:value(form,"kind")==="PURCHASE"?parseShiftMoney(form.get("unitCost"),access.currency)??0:undefined,
    });
    return {success:true,message:"سند ثبت و موجودی به‌روز شد."};
  }catch(error){return failure(error)}
}

export async function saveInventoryResource(form: FormData): Promise<ActionResult> {
  const access = await context(form);
  const parsed = z.object({ id: z.string().cuid().or(z.literal("")), name: z.string().min(1).max(80), kind: z.enum(["PREPARED", "INGREDIENT"]), unit: z.enum(["UNIT", "KG", "LITER"]), reason: z.string().min(3).max(200), version: z.string().max(40) }).safeParse({ id: value(form, "id"), name: value(form, "name"), kind: value(form, "kind"), unit: value(form, "unit"), reason: value(form, "reason"), version: value(form, "version") });
  const quantity = parseInventoryQuantity(value(form, "quantity")), lowStock = parseInventoryQuantity(value(form, "lowStock")), unitCost = parseShiftMoney(form.get("unitCost"), access.currency);
  if (!parsed.success || quantity === null || lowStock === null || unitCost === null) return { success: false, message: "نام، واحد، مقدار، هزینه و دلیل تغییر را کامل و معتبر وارد کنید؛ حداکثر سه رقم اعشار برای مقدار." };
  try {
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Restaurant" WHERE id=${access.restaurant.id} FOR UPDATE`;
      const old = parsed.data.id ? await tx.inventoryResource.findFirst({ where: { id: parsed.data.id, restaurantId: access.restaurant.id } }) : null;
      if (parsed.data.id && (!old || old.updatedAt.toISOString() !== parsed.data.version)) throw new Error("STALE_STOCK");
      if (old && (old.unit !== parsed.data.unit || old.kind !== parsed.data.kind)) throw new Error("IMMUTABLE_STOCK_UNIT");
      if (!old && await tx.inventoryResource.count({ where: { restaurantId: access.restaurant.id } }) >= 500) throw new Error("STOCK_LIMIT");
      const warehouse=old?.warehouse??z.string().trim().min(1).max(50).parse(value(form,"warehouse")||"اصلی");
      const data = { warehouse, name: parsed.data.name, kind: parsed.data.kind, unit: parsed.data.unit, quantityMilli: quantity, lowStockMilli: lowStock, unitCostInCents: unitCost,
        currency: access.currency, daily: form.get("daily") === "on", dayKey: inventoryDay(new Date(), access.timezone), isActive: form.get("isActive") === "on" };
      const resource = old ? await tx.inventoryResource.update({ where: { id: old.id, restaurantId: access.restaurant.id }, data }) : await tx.inventoryResource.create({ data: { ...data, restaurantId: access.restaurant.id } });
      await tx.inventoryMovement.create({ data: { restaurantId: access.restaurant.id, resourceId: resource.id, actorUserId: access.user.id, deltaMilli: quantity - (old?.quantityMilli ?? 0), balanceMilli: quantity, kind: "ADJUSTMENT", reason: parsed.data.reason } });
      await tx.auditLog.create({ data: { restaurantId: access.restaurant.id, actorUserId: access.user.id, action: "inventory.adjusted", entityType: "InventoryResource", entityId: resource.id, metadata: { before: old?.quantityMilli ?? 0, after: quantity, unit: resource.unit } } });
    }, { isolationLevel: "Serializable" });
    return { success: true, message: "موجودی و سابقهٔ تغییر ذخیره شد." };
  } catch (error) { return failure(error); }
}

export async function saveInventoryRecipe(form: FormData): Promise<ActionResult> {
  const access = await context(form); const itemId = value(form, "menuItemId");
  let raw: unknown; try { raw = JSON.parse(value(form, "recipe")); } catch { return { success: false, message: "دستور مصرف معتبر نیست." }; }
  const parsed = inventoryRecipeSchema.safeParse(raw);
  if (!parsed.success || !z.string().cuid().safeParse(itemId).success) return { success: false, message: "آیتم و مقدار مصرف منابع را بررسی کنید." };
  try {
    await prisma.$transaction(async tx => {
      const item = await tx.menuItem.findFirstOrThrow({ where: { id: itemId, restaurantId: access.restaurant.id }, select: { modifierGroups: true, updatedAt: true } });
      if (item.updatedAt.toISOString() !== value(form, "version")) throw new Error("STALE_RECIPE");
      const ids = [...new Set([...parsed.data.base, ...parsed.data.options.flatMap(option => option.entries)].map(entry => entry.resourceId))];
      if (await tx.inventoryResource.count({ where: { restaurantId: access.restaurant.id, id: { in: ids }, isActive: true, currency: access.currency } }) !== ids.length) throw new Error("INVALID_RESOURCE");
      const options = new Set(readModifierGroups(item.modifierGroups).flatMap(group => group.options.map(option => option.id)));
      if (parsed.data.options.some(option => !options.has(option.optionId))) throw new Error("INVALID_OPTION");
      const changed = await tx.menuItem.updateMany({ where: { id: itemId, restaurantId: access.restaurant.id, updatedAt: item.updatedAt }, data: { inventoryRecipe: ids.length ? parsed.data as Prisma.InputJsonValue : Prisma.DbNull } });
      if (changed.count !== 1) throw new Error("STALE_RECIPE");
      await tx.auditLog.create({ data: { actorUserId: access.user.id, restaurantId: access.restaurant.id, action: "inventory.recipe_updated", entityType: "MenuItem", entityId: itemId } });
    }, { isolationLevel: "Serializable" });
    return { success: true, message: "دستور مصرف آیتم و افزودنی‌ها ذخیره شد." };
  } catch (error) { return failure(error); }
}
