import "server-only";
import { planEntitlementWhere } from "@/lib/subscriptions";
import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createPosOrder } from "@/lib/restaurant-pos-actions";
import { updateOrderStatus } from "@/lib/restaurant-order-actions";
import { collectPosBill, withPosCollectionTransaction } from "@/lib/pos-bills";
import { modifierCartSchema, MAX_ITEM_PRICE, readModifierGroups, validateModifierPrices } from "@/lib/menu-modifiers";
import { staffPermissionSchema, staffPermissions, type StaffPermission } from "@/lib/staff-permission-options";
import { waiterPermissions } from "@/lib/waiter-permissions";
import { assertStaffPermission } from "@/lib/staff-permissions";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { publishScopedRealtimeEvent } from "@/lib/realtime";
import type { ActionResult } from "@/lib/action-result";
import { KDS_ORDER_STATUSES } from "@/lib/kitchen-order-status";
import { requireAppOwner, requireAppPermission, type StaffIdentity } from "./auth";
import { StaffApiError } from "./errors";
import { verifyOfflineCashGrant } from "./offline-cash";

function requireSuccess<T>(result: ActionResult<T>) {
  if (!result.success) throw new StaffApiError(result.errorCode === "SYS_403" || result.errorCode === "FORBIDDEN" ? 403
    : result.errorCode === "UNEXPECTED_ERROR" ? 500 : 409, result.message, result.errorCode || "ORDER_REJECTED");
  return result;
}

const orderSchema = z.object({
  idempotencyKey: z.guid(), tableId: z.string().cuid().or(z.literal("")),
  cart: modifierCartSchema, note: z.string().trim().max(500).default(""),
  customerName: z.string().trim().max(80).default(""), customerPhone: z.string().trim().max(20).default(""),
}).strict();

export async function placeAppOrder(identity: StaffIdentity, input: unknown) {
  requireAppPermission(identity, "pos");
  const data = orderSchema.parse(input);
  if (identity.access.role === "STAFF" && !data.tableId) throw new StaffApiError(400, "میز مشتری را انتخاب کنید.", "TABLE_REQUIRED");
  const form = new FormData();
  form.set("restaurantSlug", identity.access.restaurant.slug);
  for (const key of ["idempotencyKey", "tableId", "note", "customerName", "customerPhone"] as const) form.set(key, data[key]);
  form.set("fulfillmentType", "DINE_IN");
  form.set("paymentMethod", "UNPAID");
  form.set("cart", JSON.stringify(data.cart));
  return requireSuccess(await createPosOrder(form, identity.access));
}

export async function syncOfflineCashOrder(identity: StaffIdentity, input: unknown) {
  requireAppPermission(identity, "pos");
  requireAppPermission(identity, "payments");
  const { order, grant, capturedAt, amountInCents } = z.object({
    order: orderSchema, grant: z.string().min(1).max(1024), capturedAt: z.iso.datetime(), amountInCents: z.number().int().positive().max(2_147_483_647),
  }).strict().parse(input);
  if (identity.access.role === "STAFF" && !order.tableId) throw new StaffApiError(400, "میز مشتری را انتخاب کنید.", "TABLE_REQUIRED");
  if (order.cart.some(line => line.expectedUnitPriceInCents === undefined)) throw new StaffApiError(400, "قیمت ذخیره‌شدهٔ آیتم موجود نیست.", "INVALID_INPUT");
  const at = new Date(capturedAt);
  const claims = verifyOfflineCashGrant(identity, grant, at);
  const form = new FormData();
  form.set("restaurantSlug", identity.access.restaurant.slug);
  for (const key of ["idempotencyKey", "tableId", "note", "customerName"] as const) form.set(key, order[key]);
  form.set("fulfillmentType", "DINE_IN");
  form.set("paymentMethod", "CASH");
  form.set("cart", JSON.stringify(order.cart));
  return requireSuccess(await createPosOrder(form, identity.access, { capturedAt, amountInCents, currency: claims.currency, shiftId: claims.shiftId }));
}

export async function changeAppOrderStatus(identity: StaffIdentity, orderId: string, input: unknown) {
  const data = z.object({ status: z.enum(KDS_ORDER_STATUSES) }).strict().parse(input);
  z.string().cuid().parse(orderId);
  if (identity.access.role === "STAFF" && data.status !== "COMPLETED") throw new StaffApiError(403, "گارسون فقط تحویل سفارش آماده را ثبت می‌کند.", "MANAGER_REQUIRED");
  if (identity.access.role === "STAFF") {
    requireAppPermission(identity, "pos");
    const order = await prisma.order.findFirst({ where: { id: orderId, restaurantId: identity.access.restaurant.id, fulfillmentType: "DINE_IN", tableId: { not: null } }, select: { id: true } });
    if (!order) throw new StaffApiError(404, "سفارش سالن پیدا نشد.", "NOT_FOUND");
  }
  const form = new FormData();
  form.set("restaurantSlug", identity.access.restaurant.slug);
  form.set("orderId", orderId);
  form.set("status", data.status);
  return requireSuccess(await updateOrderStatus(form, identity.access));
}

export async function collectAppPayment(identity: StaffIdentity, orderId: string, input: unknown) {
  requireAppPermission(identity, "payments");
  const data = z.object({ idempotencyKey: z.guid(), method: z.enum(["CASH", "CARD"]),
    amountInCents: z.number().int().positive().max(2_147_483_647).optional() }).strict().parse(input);
  z.string().cuid().parse(orderId);
  const result = await withPosCollectionTransaction(async tx => {
    await assertStaffPermission(identity.access, "payments", tx);
    await assertRestaurantPlanFeature(tx, identity.access.restaurant.id, "orders");
    return collectPosBill(tx, { restaurantId: identity.access.restaurant.id, orderId,
      actorUserId: identity.access.user.id, requestId: data.idempotencyKey, method: data.method, amountInCents: data.amountInCents });
  });
  if (result.changed) await publishScopedRealtimeEvent({ entity: "order", type: "order.updated", restaurantId: identity.access.restaurant.id,
    entityId: orderId, payload: { orderId }, timestamp: new Date() });
  if (result.source === "QR" && !result.changed) {
    const method = result.paymentMethod === "CASH" ? "دریافت نقدی" : "کارتخوان";
    return { success: true, message: `این صورتحساب قبلاً با ${method} تسویه شده است.`, data: result };
  }
  return { success: true, message: result.remaining === 0 ? "صورتحساب تسویه شد." : "دریافت وجه ثبت شد.", data: result };
}

export async function changeAppRequest(identity: StaffIdentity, id: string, input: unknown) {
  const data = z.object({ status: z.enum(["SEEN", "IN_PROGRESS", "DONE"]) }).strict().parse(input);
  z.string().cuid().parse(id);
  const updated = await prisma.waiterRequest.updateMany({ where: { id, restaurantId: identity.access.restaurant.id }, data });
  if (!updated.count) throw new StaffApiError(404, "درخواست پیدا نشد.", "NOT_FOUND");
  const request = await prisma.waiterRequest.findFirstOrThrow({ where: { id, restaurantId: identity.access.restaurant.id },
    include: { table: { select: { id: true, name: true, code: true } } } });
  await publishScopedRealtimeEvent({ entity: "waiterRequest", type: "waiter.request.updated", restaurantId: identity.access.restaurant.id,
    entityId: id, payload: { request }, timestamp: request.updatedAt });
  return { success: true, message: "وضعیت درخواست به‌روزرسانی شد." };
}

const menuFields = z.object({ name: z.string().trim().min(1).max(120), description: z.string().trim().max(1000),
  priceInCents: z.number().int().positive().max(MAX_ITEM_PRICE), isAvailable: z.boolean() });
export async function saveAppMenuItem(identity: StaffIdentity, id: string | null, input: unknown) {
  requireAppPermission(identity, "menu");
  const data = (id ? menuFields.extend({ version: z.string().datetime() })
    : menuFields.extend({ categoryId: z.string().cuid() })).strict().parse(input);
  await prisma.$transaction(async tx => {
    await assertStaffPermission(identity.access, "menu", tx);
    await assertRestaurantPlanFeature(tx, identity.access.restaurant.id, "menuSettings");
    if (id) {
      const item = await tx.menuItem.findFirst({ where: { restaurantId: identity.access.restaurant.id, id }, select: { modifierGroups: true } });
      if (!item) throw new StaffApiError(404, "آیتم پیدا نشد.");
      validateModifierPrices(data.priceInCents, readModifierGroups(item.modifierGroups));
      const changed = await tx.menuItem.updateMany({ where: { restaurantId: identity.access.restaurant.id, id, updatedAt: new Date((data as { version: string }).version) },
        data: { name: data.name, description: data.description || null, priceInCents: data.priceInCents, isAvailable: data.isAvailable } });
      if (!changed.count) throw new StaffApiError(409, "آیتم هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.", "STALE_ITEM");
    } else {
      const categoryId = (data as { categoryId: string }).categoryId;
      if (!await tx.category.findFirst({ where: { id: categoryId, restaurantId: identity.access.restaurant.id, isActive: true }, select: { id: true } })) throw new StaffApiError(400, "دسته‌بندی معتبر انتخاب کنید.");
      const plan = await tx.subscription.findFirst({ where: { restaurantId: identity.access.restaurant.id, ...planEntitlementWhere() }, orderBy: { createdAt: "desc" }, select: { plan: { select: { maxMenuItems: true } } } });
      if (plan?.plan.maxMenuItems != null && await tx.menuItem.count({ where: { restaurantId: identity.access.restaurant.id } }) >= plan.plan.maxMenuItems) throw new StaffApiError(409, "سقف آیتم‌های پلن تکمیل شده است.");
      const created = await tx.menuItem.create({ data: { restaurantId: identity.access.restaurant.id, categoryId,
        name: data.name, slug: `item-${randomUUID().slice(0, 12)}`, description: data.description || null,
        priceInCents: data.priceInCents, isAvailable: data.isAvailable } });
      id = created.id;
    }
    await tx.auditLog.create({ data: { restaurantId: identity.access.restaurant.id, actorUserId: identity.access.user.id,
      action: "staff_app.menu_saved", entityType: "MenuItem", entityId: id!, metadata: { priceInCents: data.priceInCents, isAvailable: data.isAvailable } } });
  }, { isolationLevel: "Serializable" });
  return { success: true, message: "آیتم منو ذخیره شد." };
}

export async function createAppCategory(identity: StaffIdentity, input: unknown) {
  requireAppPermission(identity, "menu");
  const data = z.object({ name: z.string().trim().min(1).max(100) }).strict().parse(input);
  await prisma.$transaction(async tx => {
    await assertStaffPermission(identity.access, "menu", tx);
    await assertRestaurantPlanFeature(tx, identity.access.restaurant.id, "menuSettings");
    const plan = await tx.subscription.findFirst({ where: { restaurantId: identity.access.restaurant.id, ...planEntitlementWhere() }, orderBy: { createdAt: "desc" }, select: { plan: { select: { maxCategories: true } } } });
    if (plan?.plan.maxCategories != null && await tx.category.count({ where: { restaurantId: identity.access.restaurant.id } }) >= plan.plan.maxCategories) throw new StaffApiError(409, "سقف دسته‌بندی‌های پلن تکمیل شده است.");
    await tx.category.create({ data: { restaurantId: identity.access.restaurant.id, name: data.name, slug: `category-${randomUUID().slice(0, 12)}` } });
  }, { isolationLevel: "Serializable" });
  return { success: true, message: "دسته‌بندی اضافه شد." };
}

async function ensureOwner(tx: Prisma.TransactionClient, identity: StaffIdentity) {
  const member = await tx.restaurantUser.findFirst({ where: { restaurantId: identity.access.restaurant.id, userId: identity.access.user.id,
    role: "RESTAURANT_OWNER", isActive: true, user: { isActive: true } }, select: { id: true } });
  if (!member) throw new StaffApiError(403, "دسترسی مدیریت تغییر کرده است.", "MANAGER_REQUIRED");
}

export async function saveAppStaff(identity: StaffIdentity, id: string | null, input: unknown) {
  requireAppOwner(identity);
  const data = (id ? z.object({ isActive: z.boolean(), permissions: staffPermissionSchema, version: z.string().datetime() })
    : z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().email().max(200), password: z.string().min(12).max(128) })).strict().parse(input);
  const newAccount = id ? null : data as { name: string; email: string; password: string };
  const passwordHash = newAccount ? await hash(newAccount.password, 12) : null;
  await prisma.$transaction(async tx => {
    await ensureOwner(tx, identity);
    await tx.$queryRaw`SELECT id FROM "Restaurant" WHERE id=${identity.access.restaurant.id} FOR UPDATE`;
    await assertRestaurantPlanFeature(tx, identity.access.restaurant.id, "staff");
    const plan = await tx.subscription.findFirst({ where: { restaurantId: identity.access.restaurant.id, ...planEntitlementWhere() }, orderBy: { createdAt: "desc" }, select: { plan: { select: { maxStaffUsers: true } } } });
    const count = await tx.restaurantUser.count({ where: { restaurantId: identity.access.restaurant.id, isActive: true, role: { in: ["STAFF", "KITCHEN_STAFF"] } } });
    const limit = plan?.plan.maxStaffUsers;
    if (newAccount) {
      if (limit != null && count >= limit) throw new StaffApiError(409, "سقف کارکنان پلن تکمیل شده است.");
      if (await tx.user.findUnique({ where: { email: newAccount.email.toLowerCase() }, select: { id: true } })) throw new StaffApiError(409, "این ایمیل از قبل حساب دارد؛ ایمیل دیگری وارد کنید.");
      const user = await tx.user.create({ data: { name: newAccount.name, email: newAccount.email.toLowerCase(), passwordHash,
        restaurantUsers: { create: { restaurantId: identity.access.restaurant.id, role: "STAFF", permissions: waiterPermissions() } } } });
      await tx.auditLog.create({ data: { restaurantId: identity.access.restaurant.id, actorUserId: identity.access.user.id, action: "staff.created", entityType: "User", entityId: user.id, metadata: { source: "companion" } } });
    } else {
      const edit = data as { isActive: boolean; permissions: z.infer<typeof staffPermissionSchema>; version: string };
      const member = await tx.restaurantUser.findFirst({ where: { id: id!, restaurantId: identity.access.restaurant.id }, select: { role: true, isActive: true, userId: true, permissions: true } });
      if (!member || member.role === "RESTAURANT_OWNER") throw new StaffApiError(403, "حساب مالک از این بخش قابل تغییر نیست.");
      if (!member.isActive && edit.isActive && limit != null && count >= limit) throw new StaffApiError(409, "سقف کارکنان پلن تکمیل شده است.");
      const changed = await tx.restaurantUser.updateMany({ where: { id: id!, restaurantId: identity.access.restaurant.id, updatedAt: new Date(edit.version) }, data: { isActive: edit.isActive, permissions: edit.permissions } });
      if (!changed.count) throw new StaffApiError(409, "حساب هم‌زمان تغییر کرده است؛ فهرست را تازه کنید.");
      const previous = staffPermissions(member.role, member.permissions);
      const next = staffPermissions(member.role, edit.permissions);
      if (member.isActive !== edit.isActive || (Object.keys(next) as StaffPermission[]).some((key) => next[key] !== previous[key])) {
        await tx.user.update({ where: { id: member.userId }, data: { sessionVersion: { increment: 1 } } });
      }
      await tx.auditLog.create({ data: { restaurantId: identity.access.restaurant.id, actorUserId: identity.access.user.id, action: "staff.permissions_updated", entityType: "RestaurantUser", entityId: id!, metadata: { source: "companion", isActive: edit.isActive } } });
    }
  }, { isolationLevel: "Serializable", timeout: 15_000 });
  return { success: true, message: newAccount ? "حساب گارسون ساخته شد." : "دسترسی کارکنان ذخیره شد." };
}

export async function saveAppTable(identity: StaffIdentity, id: string | null, input: unknown) {
  requireAppPermission(identity, "tables");
  const fields = z.object({ name: z.string().trim().min(1).max(80), code: z.string().trim().min(1).max(40),
    capacity: z.number().int().min(1).max(100).nullable(), status: z.enum(["ACTIVE", "DISABLED"]) });
  const data = (id ? fields.extend({ version: z.string().datetime() }) : fields).strict().parse(input);
  await prisma.$transaction(async tx => {
    await assertStaffPermission(identity.access, "tables", tx);
    await assertRestaurantPlanFeature(tx, identity.access.restaurant.id, "tableManagement");
    if (id) {
      if (data.status === "DISABLED" && await tx.order.count({ where: { restaurantId: identity.access.restaurant.id, tableId: id, status: { in: ["NEW", "PLACED", "ACCEPTED", "PREPARING", "READY"] } } })) throw new StaffApiError(409, "میز دارای سفارش در جریان است.");
      const updated = await tx.table.updateMany({ where: { id, restaurantId: identity.access.restaurant.id, updatedAt: new Date(z.string().datetime().parse("version" in data ? data.version : undefined)) },
        data: { name: data.name, code: data.code, capacity: data.capacity, status: data.status } });
      if (!updated.count) throw new StaffApiError(409, "میز تغییر کرده یا پیدا نشد؛ فهرست را تازه کنید.");
    } else {
      const plan = await tx.subscription.findFirst({ where: { restaurantId: identity.access.restaurant.id, ...planEntitlementWhere() }, orderBy: { createdAt: "desc" }, select: { plan: { select: { maxTables: true } } } });
      if (plan?.plan.maxTables != null && await tx.table.count({ where: { restaurantId: identity.access.restaurant.id } }) >= plan.plan.maxTables) throw new StaffApiError(409, "سقف میزهای پلن تکمیل شده است.");
      const table = await tx.table.create({ data: { restaurantId: identity.access.restaurant.id, name: data.name, code: data.code, capacity: data.capacity, status: data.status } });
      id = table.id;
    }
    await tx.auditLog.create({ data: { restaurantId: identity.access.restaurant.id, actorUserId: identity.access.user.id, action: "staff_app.table_saved", entityType: "Table", entityId: id! } });
  }, { isolationLevel: "Serializable" });
  return { success: true, message: "اطلاعات میز ذخیره شد." };
}
