import "server-only";
import { compare } from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { RestaurantAccess } from "@/lib/tenant";
import { staffPermissions, type StaffPermission } from "@/lib/staff-permission-options";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { getSecurityRedisClient } from "@/lib/rate-limit";
import { allowPasswordAttempt, resetPasswordAttempts } from "@/lib/auth/security-throttle";
import { credentialStamp, issueStaffToken, verifyStaffToken, type StaffToken } from "./tokens";
import { StaffApiError } from "./errors";

export type StaffIdentity = {
  access: RestaurantAccess;
  permissions: Record<StaffPermission, boolean>;
  claims: StaffToken;
};
const globalRevocations = globalThis as typeof globalThis & { staffRevocations?: Map<string, number> };
const localRevocations = globalRevocations.staffRevocations ??= new Map();

async function revocationClient() {
  const client = await getSecurityRedisClient();
  if (!client?.isOpen && process.env.NODE_ENV === "production") {
    throw new StaffApiError(503, "سرویس نشست‌های ورود موقتاً در دسترس نیست؛ دوباره تلاش کنید.", "SESSION_SERVICE_UNAVAILABLE");
  }
  return client;
}

export async function revokeStaffToken(claims: StaffToken) {
  const redis = await revocationClient();
  if (redis?.isOpen) await redis.set(`staff-app:revoked:${claims.jti}`, "1", { EX: Math.max(1, claims.exp - Math.floor(Date.now() / 1000)) });
  else localRevocations.set(claims.jti, claims.exp * 1000);
}

async function identityForClaims(claims: StaffToken): Promise<StaffIdentity> {
  const redis = await revocationClient();
  const revoked = redis?.isOpen ? await redis.get(`staff-app:revoked:${claims.jti}`) : localRevocations.get(claims.jti);
  if (revoked) throw new StaffApiError(401, "از این حساب خارج شده‌اید؛ دوباره وارد شوید.", "SESSION_REVOKED");
  for (const [key, expiry] of localRevocations) if (expiry <= Date.now()) localRevocations.delete(key);
  const [user, member] = await Promise.all([
    prisma.user.findUnique({ where: { id: claims.sub }, select: { id: true, name: true, email: true, role: true, isActive: true, passwordHash: true, sessionVersion: true } }),
    prisma.restaurantUser.findUnique({ where: { userId_restaurantId: { userId: claims.sub, restaurantId: claims.rid } },
      select: { role: true, isActive: true, permissions: true, restaurant: { select: { id: true, slug: true, name: true, status: true } } } }),
  ]);
  if (!user?.isActive || user.role === "SUPER_ADMIN" || !user.passwordHash || credentialStamp(user.passwordHash, user.sessionVersion) !== claims.stamp || !member?.isActive || member.restaurant.status !== "ACTIVE") {
    throw new StaffApiError(401, "دسترسی حساب تغییر کرده است؛ دوباره وارد شوید.", "ACCESS_REVOKED");
  }
  if (member.role !== "RESTAURANT_OWNER" && member.role !== "STAFF") throw new StaffApiError(403, "این اپ برای حساب مدیر رستوران و گارسون است.", "ROLE_NOT_SUPPORTED");
  if (member.role === "STAFF") await assertRestaurantPlanFeature(prisma, member.restaurant.id, "staff");
  const { id, name, email, role } = user;
  return {
    access: { user: { id, name, email, role }, restaurant: member.restaurant, role: member.role, isSuperAdmin: false },
    permissions: staffPermissions(member.role, member.permissions), claims,
  };
}

export async function requireStaffIdentity(request: Request) {
  const match = request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_.-]+)$/);
  if (!match) throw new StaffApiError(401, "برای استفاده از اپ وارد حساب شوید.", "LOGIN_REQUIRED");
  return identityForClaims(verifyStaffToken(match[1]));
}

export function requireAppOwner(identity: StaffIdentity) {
  if (identity.access.role !== "RESTAURANT_OWNER") throw new StaffApiError(403, "این بخش مخصوص مدیر رستوران است.", "MANAGER_REQUIRED");
}
export function requireAppPermission(identity: StaffIdentity, permission: StaffPermission) {
  if (!identity.permissions[permission]) throw new StaffApiError(403, "مجوز انجام این کار برای حساب شما فعال نیست.", "PERMISSION_REQUIRED");
}

export async function staffSessionView(identity: StaffIdentity) {
  const memberships = await prisma.restaurantUser.findMany({
    where: { userId: identity.access.user.id, isActive: true, role: { in: ["RESTAURANT_OWNER", "STAFF"] }, restaurant: { status: "ACTIVE" } },
    orderBy: { createdAt: "asc" }, select: { role: true, restaurant: { select: { id: true, name: true, slug: true } } },
  });
  return { user: identity.access.user, restaurant: identity.access.restaurant, role: identity.access.role,
    permissions: identity.permissions, restaurants: memberships.map(member => ({ ...member.restaurant, role: member.role })) };
}

const loginSchema = z.object({ email: z.string().trim().email().max(200), password: z.string().min(8).max(128), restaurantSlug: z.string().max(80).optional() }).strict();
export async function loginStaffApp(request: Request, input: unknown) {
  const data = loginSchema.parse(input), email = data.email.toLowerCase();
  if (!await allowPasswordAttempt(email, request.headers)) throw new StaffApiError(429, "تعداد تلاش‌های ورود زیاد است؛ کمی بعد دوباره امتحان کنید.", "RATE_LIMITED");
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, passwordHash: true, isActive: true, role: true, sessionVersion: true } });
  if (!user?.isActive || user.role === "SUPER_ADMIN" || !user.passwordHash || !await compare(data.password, user.passwordHash)) throw new StaffApiError(401, "ایمیل یا رمز عبور اشتباه است.", "INVALID_CREDENTIALS");
  await resetPasswordAttempts(email);
  const memberships = await prisma.restaurantUser.findMany({
    where: { userId: user.id, isActive: true, role: { in: ["RESTAURANT_OWNER", "STAFF"] }, restaurant: { status: "ACTIVE" } },
    orderBy: { createdAt: "asc" }, select: { restaurantId: true, restaurant: { select: { slug: true } } },
  });
  const active = data.restaurantSlug ? memberships.find(member => member.restaurant.slug === data.restaurantSlug) : memberships[0];
  if (!active) throw new StaffApiError(403, "حساب شما به رستوران فعالی با نقش مدیر یا گارسون متصل نیست.", "NO_RESTAURANT");
  const token = issueStaffToken(user.id, active.restaurantId, user.passwordHash, Date.now(), user.sessionVersion);
  const identity = await identityForClaims(token.claims);
  return { accessToken: token.accessToken, expiresAt: token.expiresAt, ...await staffSessionView(identity) };
}

export async function switchStaffRestaurant(identity: StaffIdentity, slug: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: identity.access.user.id }, select: { passwordHash: true, sessionVersion: true } });
  const membership = await prisma.restaurantUser.findFirst({ where: { userId: identity.access.user.id, isActive: true,
    role: { in: ["RESTAURANT_OWNER", "STAFF"] }, restaurant: { slug, status: "ACTIVE" } }, select: { restaurantId: true } });
  if (!membership || !user.passwordHash || credentialStamp(user.passwordHash, user.sessionVersion) !== identity.claims.stamp) throw new StaffApiError(403, "دسترسی به این رستوران مجاز نیست.", "FORBIDDEN");
  const token = issueStaffToken(identity.access.user.id, membership.restaurantId, user.passwordHash, Date.now(), user.sessionVersion);
  const next = await identityForClaims(token.claims);
  await revokeStaffToken(identity.claims);
  return { accessToken: token.accessToken, expiresAt: token.expiresAt, ...await staffSessionView(next) };
}
