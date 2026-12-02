import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { AppError } from "./errors";
import { staffPermissions, type StaffPermission } from "./staff-permission-options";
import type { RestaurantAccess } from "./tenant";
export async function assertStaffPermission(access: Pick<RestaurantAccess, "restaurant" | "user" | "isSuperAdmin">, permission: StaffPermission, db: Prisma.TransactionClient = prisma) {
  if (access.isSuperAdmin) return; // Caller retains the explicit admin cross-tenant audit.
  const membership = await db.restaurantUser.findFirst({ where: { restaurantId: access.restaurant.id, userId: access.user.id, isActive: true, user: { isActive: true } }, select: { role: true, permissions: true } });
  if (!membership || !staffPermissions(membership.role, membership.permissions)[permission]) throw new AppError({ code: "SYS_403", message: "مجوز انجام این کار را ندارید؛ با مدیر رستوران تماس بگیرید.", module: "system", severity: "LOW", status: 403, retryable: false });
}
export async function requireStaffFeatureAccess(slug: string, permission: StaffPermission) {
  const { requireRestaurantAccess, requireAdminCrossTenantAccess } = await import("./tenant");
  const access = await requireRestaurantAccess(slug, ["RESTAURANT_OWNER", "STAFF"]);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess(`Access restaurant ${permission}`, access.restaurant.id);
  await assertStaffPermission(access, permission);
  return access;
}
export async function getStaffPermissionState(access: Pick<RestaurantAccess, "restaurant" | "user" | "role" | "isSuperAdmin">) {
  if (access.isSuperAdmin) return staffPermissions("SUPER_ADMIN", null);
  const member = await prisma.restaurantUser.findFirst({ where: { restaurantId: access.restaurant.id, userId: access.user.id, isActive: true, user: { isActive: true } }, select: { role: true, permissions: true } });
  return member ? staffPermissions(member.role, member.permissions) : staffPermissions("STAFF", {});
}
