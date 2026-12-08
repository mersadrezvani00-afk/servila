"use server";
import { planEntitlementWhere } from "@/lib/subscriptions";
import { z } from "zod";
import { hash } from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner, requireAdminCrossTenantAccess, requireRecentAdminVerification } from "@/lib/tenant";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { STAFF_PERMISSIONS, staffPermissions, staffPermissionSchema, type StaffPermission } from "@/lib/staff-permission-options";
import { AppError } from "@/lib/errors";
import type { ActionResult } from "@/lib/action-result";
export async function saveStaffAccess(form: FormData): Promise<ActionResult> {
  const slug = z.string().min(1).max(80).parse(form.get("restaurantSlug")), access = await requireRestaurantOwner(slug);
  if (access.isSuperAdmin) {
    await requireRecentAdminVerification(`/dashboard/${access.restaurant.slug}/staff`);
    await requireAdminCrossTenantAccess("Manage restaurant staff permissions", access.restaurant.id);
  }
  try {
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "staff");
    const membershipId = z.string().cuid().or(z.literal("")).parse(form.get("membershipId") ?? "");
    const rights = staffPermissionSchema.parse(Object.fromEntries(Object.keys(STAFF_PERMISSIONS).map(key => [key, form.get(`permission:${key}`) === "on"])));
    const newUser = membershipId ? null : z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().email().max(200), password: z.string().min(12).max(128), role: z.enum(["STAFF", "KITCHEN_STAFF"]) }).parse({ name: form.get("name"), email: form.get("email"), password: form.get("password"), role: form.get("role") });
    const passwordHash = newUser ? await hash(newUser.password, 12) : undefined;
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Restaurant" WHERE id=${access.restaurant.id} FOR UPDATE`;
      await assertRestaurantPlanFeature(tx, access.restaurant.id, "staff");
      const isActive = form.get("isActive") === "on";
      const membership = membershipId ? await tx.restaurantUser.findFirst({ where: { id: membershipId, restaurantId: access.restaurant.id }, select: { id: true, role: true, userId: true, updatedAt: true, isActive: true, permissions: true } }) : null;
      if (membershipId && (!membership || membership.role === "RESTAURANT_OWNER" || membership.userId === access.user.id || membership.updatedAt.toISOString() !== String(form.get("version")))) throw new Error("INVALID_MEMBER");
      const plan = await tx.subscription.findFirst({ where: { restaurantId: access.restaurant.id, ...planEntitlementWhere() }, orderBy: { createdAt: "desc" }, select: { plan: { select: { maxStaffUsers: true } } } });
      const limit = plan?.plan.maxStaffUsers;
      if (isActive && !membership?.isActive && limit != null && await tx.restaurantUser.count({ where: { restaurantId: access.restaurant.id, isActive: true, role: { in: ["STAFF", "KITCHEN_STAFF"] } } }) >= limit) throw new Error("STAFF_LIMIT");
      let targetId = membership?.id;
      if (newUser) {
        if (await tx.user.findUnique({ where: { email: newUser.email.toLowerCase() }, select: { id: true } })) throw new Error("EXISTING_ACCOUNT");
        const user = await tx.user.create({ data: { name: newUser.name, email: newUser.email.toLowerCase(), passwordHash } });
        const created = await tx.restaurantUser.create({ data: { restaurantId: access.restaurant.id, userId: user.id, role: newUser.role, isActive, permissions: rights } }); targetId = created.id;
      } else if (membership) {
        const changed = await tx.restaurantUser.updateMany({ where: { restaurantId: access.restaurant.id, id: membership.id, updatedAt: membership.updatedAt }, data: { permissions: rights, isActive } });
        if (changed.count !== 1) throw new Error("STALE_MEMBER");
        const previous = staffPermissions(membership.role, membership.permissions);
        const next = staffPermissions(membership.role, rights);
        if (membership.isActive !== isActive || (Object.keys(next) as StaffPermission[]).some((key) => next[key] !== previous[key])) {
          await tx.user.update({ where: { id: membership.userId }, data: { sessionVersion: { increment: 1 } } });
        }
      }
      if (!targetId) throw new Error("INVALID_MEMBER");
      await tx.auditLog.create({ data: { restaurantId: access.restaurant.id, actorUserId: access.user.id, action: newUser ? "staff.created" : "staff.permissions_updated", entityType: "RestaurantUser", entityId: targetId, metadata: { permissions: rights, isActive } } });
    }, { isolationLevel: "Serializable", timeout: 10000 });
    return { success: true, message: "حساب و مجوزهای کارکنان ذخیره شد؛ نشست‌های فعال نیز از درخواست بعدی محدود می‌شوند." };
  } catch (error) {
    const known: Record<string, string> = { STAFF_LIMIT: "سقف کاربران پلن تکمیل شده است.", EXISTING_ACCOUNT: "این ایمیل از قبل حساب دارد؛ برای اتصال حساب موجود با مدیر پلتفرم تماس بگیرید." };
    return { success: false, message: error instanceof AppError ? error.message : error instanceof Error && known[error.message] ? known[error.message] : "اطلاعات، رمز عبور و آخرین وضعیت عضو را بررسی کنید؛ تغییری ذخیره نشد." };
  }
}
