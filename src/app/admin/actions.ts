"use server";

import { Prisma } from "@prisma/client";
import { hash } from "bcryptjs";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";

import {
  actionError,
  actionSuccess,
  type ActionResult,
  unexpectedActionError,
} from "@/lib/action-result";
import { prisma } from "@/lib/prisma";
import { formatLocalizedDate } from "@/lib/localization";
import { schedulePlatformSmsEvent } from "@/lib/sms/platform-events";
import {
  requireAdminCrossTenantAccess,
  requireRecentAdminVerification,
  requireSuperAdmin,
} from "@/lib/tenant";
import {
  adminPaymentFormSchema,
  adminPlanDeleteFormSchema,
  adminPlanFormSchema,
  adminPlatformSettingsSchema,
  adminRestaurantAccessFormSchema,
  adminRestaurantAccessRemoveFormSchema,
  adminRestaurantFormSchema,
  adminSubscriptionFormSchema,
  adminUserActiveFormSchema,
  adminUserFormSchema,
  paymentStatusSchema,
  restaurantStatusSchema,
  subscriptionStatusSchema,
} from "@/lib/admin/schemas";
import {
  slugify,
  toBoolean,
  toOptionalDate,
  toOptionalInt,
  toOptionalString,
  toString,
} from "@/lib/admin";
import {
  createDefaultRestaurantSubscription,
  defaultPlanPayload,
} from "@/lib/default-plan";
import { createUniqueRestaurantSlug } from "@/lib/restaurant-public-slugs";

function returnTo(formData: FormData) {
  const path = toString(formData.get("returnTo"));
  return path.startsWith("/") ? path : undefined;
}

function finish(formData: FormData, type: "success" | "error" | "info", message: string) {
  return type === "error"
    ? actionError(message)
    : actionSuccess(message, { type, redirectTo: returnTo(formData) });
}

function logActionFailure(action: string, error: unknown) {
  console.error(`[admin-action:${action}]`, error);
}

function actionErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof Error)) return fallback;
  const expected: Record<string, string> = {
    "User email already exists.": "این ایمیل قبلاً استفاده شده است.",
    "Plan slug already exists.": "شناسه پلن قبلاً استفاده شده است.",
    "A restaurant owner cannot be assigned to another restaurant.":
      "مالک رستوران را نمی‌توان به رستوران دیگری اختصاص داد.",
    "A restaurant owner cannot access another restaurant.":
      "مالک رستوران نمی‌تواند به رستوران دیگری دسترسی داشته باشد.",
    "You cannot remove the last active Super Admin.":
      "آخرین مدیر کل فعال را نمی‌توان غیرفعال کرد.",
    "A restaurant must keep at least one active owner.":
      "هر رستوران باید حداقل یک مالک فعال داشته باشد.",
    "Subscription does not belong to this restaurant.":
      "اشتراک به این رستوران تعلق ندارد.",
    "Order does not belong to this restaurant.":
      "سفارش به این رستوران تعلق ندارد.",
  };
  return expected[error.message] ?? fallback;
}

function restaurantStatusMessage(status: string) {
  const labels: Record<string, string> = {
    ACTIVE: "فعال",
    SUSPENDED: "تعلیق‌شده",
    ARCHIVED: "آرشیوشده",
  };

  return labels[status] ?? status;
}

async function requestMeta() {
  const requestHeaders = await headers();
  return {
    ipAddress:
      requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      requestHeaders.get("x-real-ip") ||
      null,
    userAgent: requestHeaders.get("user-agent"),
  };
}

function revalidateAdmin() {
  revalidatePath("/admin");
  revalidatePath("/admin/restaurants");
  revalidatePath("/admin/users");
  revalidatePath("/admin/subscription-plans");
  revalidatePath("/admin/payments");
  revalidatePath("/admin/settings");
  revalidatePath("/admin/sms");
  revalidatePath("/dashboard");
  revalidatePath("/dashboard", "layout");
  revalidatePath("/dashboard/admin");
  revalidatePath("/m", "layout");
}

function revalidateRestaurant(id: string, slug: string) {
  revalidatePath(`/admin/restaurants/${id}`);
  revalidatePath(`/dashboard/${slug}`);
  revalidatePath(`/kitchen/${slug}`);
  revalidatePath(`/m/${slug}/main`);
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

async function logAudit(params: {
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  restaurantId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const metadata = params.metadata ? (JSON.parse(JSON.stringify(params.metadata)) as Prisma.InputJsonValue) : undefined;
  await prisma.auditLog.create({
    data: {
      actorUserId: params.actorUserId ?? null,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      restaurantId: params.restaurantId ?? null,
      metadata,
      ...(await requestMeta()),
    },
  });
}

async function createNotification(params: {
  title: string;
  message: string;
  type: "INFO" | "WARNING" | "ERROR" | "SUCCESS";
  roleTarget?: "SUPER_ADMIN" | "USER" | null;
  userId?: string | null;
}) {
  await prisma.notification.create({
    data: {
      title: params.title,
      message: params.message,
      type: params.type,
      roleTarget: params.roleTarget ?? null,
      userId: params.userId ?? null,
    },
  });
}

async function assertUniqueUserEmail(email: string, currentId?: string) {
  const existing = await prisma.user.findFirst({
    where: {
      email,
      ...(currentId ? { id: { not: currentId } } : {}),
    },
    select: { id: true },
  });

  if (existing) throw new Error("User email already exists.");
}

async function assertUniquePlanSlug(slug: string, currentId?: string) {
  const existing = await prisma.subscriptionPlan.findFirst({
    where: {
      slug,
      ...(currentId ? { id: { not: currentId } } : {}),
    },
    select: { id: true },
  });

  if (existing) throw new Error("Plan slug already exists.");
}

async function ensureOwnerAccessPolicy(userId: string, targetRestaurantId: string, targetRole: string) {
  const activeMemberships = await prisma.restaurantUser.findMany({
    where: {
      userId,
      isActive: true,
    },
    select: {
      restaurantId: true,
      role: true,
    },
  });

  const activeOwnerMemberships = activeMemberships.filter((membership) => membership.role === "RESTAURANT_OWNER");
  const otherRestaurants = activeMemberships.filter((membership) => membership.restaurantId !== targetRestaurantId);

  if (targetRole === "RESTAURANT_OWNER" && otherRestaurants.length > 0) {
    throw new Error("A restaurant owner cannot be assigned to another restaurant.");
  }

  if (activeOwnerMemberships.some((membership) => membership.restaurantId !== targetRestaurantId)) {
    throw new Error("A restaurant owner cannot access another restaurant.");
  }
}

async function ensureSuperAdminCountNotBroken(nextRole: "USER" | "SUPER_ADMIN", userId: string, isActive?: boolean) {
  const currentUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, isActive: true },
  });

  if (!currentUser) return;

  const activeCount = await prisma.user.count({
    where: {
      role: "SUPER_ADMIN",
      isActive: true,
    },
  });

  const nextIsActive = isActive ?? currentUser.isActive;
  const nextIsSuperAdmin = nextRole === "SUPER_ADMIN";

  if (currentUser.role === "SUPER_ADMIN" && (!nextIsSuperAdmin || !nextIsActive) && activeCount <= 1) {
    throw new Error("You cannot remove the last active Super Admin.");
  }
}

async function ensureRestaurantKeepsActiveOwner(params: {
  restaurantId: string;
  membershipId: string;
  currentRole: string;
  currentIsActive: boolean;
  nextRole?: string;
  nextIsActive?: boolean;
}) {
  const nextRole = params.nextRole ?? params.currentRole;
  const nextIsActive = params.nextIsActive ?? params.currentIsActive;

  if (params.currentRole !== "RESTAURANT_OWNER" || !params.currentIsActive) return;
  if (nextRole === "RESTAURANT_OWNER" && nextIsActive) return;

  const otherActiveOwners = await prisma.restaurantUser.count({
    where: {
      restaurantId: params.restaurantId,
      role: "RESTAURANT_OWNER",
      isActive: true,
      id: { not: params.membershipId },
    },
  });

  if (otherActiveOwners === 0) {
    throw new Error("A restaurant must keep at least one active owner.");
  }
}

async function getRestaurantUsage(restaurantId: string) {
  const [counts, subscription] = await Promise.all([
    prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        _count: {
          select: {
            categories: true,
            menuItems: true,
            tables: true,
            users: true,
          },
        },
      },
    }),
    prisma.subscription.findFirst({
      where: {
        restaurantId,
        status: { in: ["TRIALING", "ACTIVE", "PAST_DUE"] },
      },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    }),
  ]);

  return {
    counts: counts?._count ?? { categories: 0, menuItems: 0, tables: 0, users: 0 },
    subscription,
  };
}

async function checkPlanWarnings(restaurantId: string) {
  const { counts, subscription } = await getRestaurantUsage(restaurantId);
  const plan = subscription?.plan;
  if (!plan) return [];

  const warnings: string[] = [];
  if (plan.maxCategories !== null && counts.categories > plan.maxCategories) warnings.push("دسته‌بندی‌ها");
  if (plan.maxMenuItems !== null && counts.menuItems > plan.maxMenuItems) warnings.push("آیتم‌های منو");
  if (plan.maxTables !== null && counts.tables > plan.maxTables) warnings.push("میزها");
  if (plan.maxStaffUsers !== null && counts.users > plan.maxStaffUsers) warnings.push("کاربران تیم");
  return warnings;
}

async function assertPaymentLinksBelongToRestaurant(params: {
  restaurantId: string;
  subscriptionId?: string | null;
  orderId?: string | null;
}) {
  if (params.subscriptionId) {
    const subscription = await prisma.subscription.findFirst({
      where: {
        id: params.subscriptionId,
        restaurantId: params.restaurantId,
      },
      select: { id: true },
    });

    if (!subscription) throw new Error("Subscription does not belong to this restaurant.");
  }

  if (params.orderId) {
    const order = await prisma.order.findFirst({
      where: {
        id: params.orderId,
        restaurantId: params.restaurantId,
      },
      select: { id: true },
    });

    if (!order) throw new Error("Order does not belong to this restaurant.");
  }
}

async function saveRestaurantAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const result = adminRestaurantFormSchema.safeParse({
    id: toString(formData.get("id")),
    name: toString(formData.get("name")),
    slug: slugify(toString(formData.get("slug"))),
    description: toOptionalString(formData.get("description")),
    logoUrl: toOptionalString(formData.get("logoUrl")),
    coverUrl: toOptionalString(formData.get("coverUrl")),
    phone: toOptionalString(formData.get("phone")),
    address: toOptionalString(formData.get("address")),
    currency: toString(formData.get("currency")).toUpperCase() || "USD",
    locale: toString(formData.get("locale")) || "en-US",
    timezone: toString(formData.get("timezone")) || "UTC",
    status: restaurantStatusSchema.parse(toString(formData.get("status")) || "ACTIVE"),
  });

  if (!result.success) {
    return finish(formData, "error", "فیلدهای رستوران را بررسی و دوباره تلاش کنید.");
  }

  const data = result.data;
  const nextSlug = await createUniqueRestaurantSlug(data.slug || data.name, data.id || undefined);
  const payload = {
    name: data.name,
    slug: nextSlug,
    description: data.description,
    logoUrl: data.logoUrl,
    coverUrl: data.coverUrl,
    phone: data.phone,
    address: data.address,
    currency: data.currency,
    locale: data.locale,
    timezone: data.timezone,
    status: data.status,
  } as const;

  if (data.id) {
    const restaurant = await prisma.restaurant.update({
      where: { id: data.id },
      data: payload,
      select: { id: true, slug: true },
    });
    await logAudit({
      actorUserId: actor.id,
      action: "restaurant.updated",
      entityType: "Restaurant",
      entityId: restaurant.id,
      restaurantId: restaurant.id,
      metadata: payload,
    });
    revalidateRestaurant(restaurant.id, restaurant.slug);
    revalidateAdmin();
    return finish(formData, "success", "رستوران ذخیره شد.");
  }

  const restaurant = await prisma.$transaction(async (transaction) => {
    const created = await transaction.restaurant.create({
      data: {
        ...payload,
        themeSetting: { create: {} },
      },
      select: { id: true, slug: true },
    });
    await createDefaultRestaurantSubscription(transaction, created.id);
    return created;
  });

  await logAudit({
    actorUserId: actor.id,
    action: "restaurant.created",
    entityType: "Restaurant",
    entityId: restaurant.id,
    restaurantId: restaurant.id,
    metadata: payload,
  });

  await createNotification({
    roleTarget: "SUPER_ADMIN",
    type: "SUCCESS",
    title: "رستوران جدید ایجاد شد",
    message: `${data.name} اکنون در پنل مدیریت در دسترس است.`,
  });
  schedulePlatformSmsEvent({
    params: [data.name],
    restaurantId: restaurant.id,
    type: "RESTAURANT_CREATED",
  });

  revalidateRestaurant(restaurant.id, restaurant.slug);
  revalidateAdmin();
  return finish(formData, "success", "رستوران ایجاد شد.");
}

async function deleteRestaurantAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const restaurantId = toString(formData.get("id"));
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    select: { id: true, slug: true, name: true },
  });

  if (!restaurant) return finish(formData, "error", "رستوران پیدا نشد.");

  await logAudit({
    actorUserId: actor.id,
    action: "restaurant.deleted",
    entityType: "Restaurant",
    entityId: restaurant.id,
    restaurantId: restaurant.id,
    metadata: { slug: restaurant.slug, name: restaurant.name },
  });

  await prisma.restaurant.update({
    where: { id: restaurantId },
    data: { status: "ARCHIVED" },
  });
  revalidateRestaurant(restaurant.id, restaurant.slug);
  revalidateAdmin();
  return finish(formData, "success", "رستوران آرشیو شد.");
}

async function bulkSetRestaurantStatusAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const status = restaurantStatusSchema.parse(toString(formData.get("status")) || "ACTIVE");
  const ids = formData.getAll("restaurantIds").map((value) => toString(value)).filter(Boolean);

  if (ids.length === 0) return finish(formData, "error", "حداقل یک رستوران را انتخاب کنید.");

  await prisma.$transaction(async (tx) => {
    const restaurants = await tx.restaurant.findMany({
      where: { id: { in: ids } },
      select: { id: true, slug: true, name: true },
    });

    await tx.restaurant.updateMany({
      where: { id: { in: ids } },
      data: { status },
    });

    for (const restaurant of restaurants) {
      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: `restaurant.${status.toLowerCase()}`,
          entityType: "Restaurant",
          entityId: restaurant.id,
          restaurantId: restaurant.id,
          metadata: { status },
          ...(await requestMeta()),
        },
      });
    }
  });

  revalidateAdmin();
  return finish(formData, "success", `رستوران‌های انتخاب‌شده به وضعیت ${restaurantStatusMessage(status)} تغییر کردند.`);
}

async function setRestaurantStatusAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const restaurantId = toString(formData.get("id"));
  const status = restaurantStatusSchema.parse(toString(formData.get("status")) || "ACTIVE");

  const restaurant = await prisma.restaurant.update({
    where: { id: restaurantId },
    data: { status },
    select: { id: true, slug: true, name: true },
  });

  await logAudit({
    actorUserId: actor.id,
    action: `restaurant.${status.toLowerCase()}`,
    entityType: "Restaurant",
    entityId: restaurant.id,
    restaurantId: restaurant.id,
    metadata: { status },
  });

  if (status === "SUSPENDED") {
    await createNotification({
      roleTarget: "SUPER_ADMIN",
      type: "WARNING",
      title: "رستوران تعلیق شد",
      message: `${restaurant.name} توسط مدیر تعلیق شد.`,
    });
  }

  revalidateRestaurant(restaurant.id, restaurant.slug);
  revalidateAdmin();
  return finish(formData, "success", `وضعیت رستوران ${restaurantStatusMessage(status)} شد.`);
}

async function saveUserAction(formData: FormData) {
  const actor = await requireRecentAdminVerification("/admin/users");
  const result = adminUserFormSchema.safeParse({
    id: toString(formData.get("id")),
    name: toString(formData.get("name")),
    email: toString(formData.get("email")).toLowerCase(),
    password: toString(formData.get("password")),
    role: toString(formData.get("role")) || "USER",
  });

  if (!result.success) {
    logActionFailure("saveUser.validation", result.error.flatten());
    return finish(formData, "error", "فیلدهای کاربر را بررسی و دوباره تلاش کنید.");
  }

  const data = result.data;

  if (data.id) {
    const previous = await prisma.user.findUnique({ where: { id: data.id }, select: { role: true, email: true, updatedAt: true } });
    if (!previous) return finish(formData, "error", "کاربر پیدا نشد.");
    try {
      await assertUniqueUserEmail(data.email, data.id);
      await ensureSuperAdminCountNotBroken(data.role, data.id, true);
    } catch (error) {
      logActionFailure("saveUser.policy", error);
      return finish(formData, "error", actionErrorMessage(error, "به‌روزرسانی کاربر مجاز نیست."));
    }

    const payload: {
      name: string;
      email: string;
      role: "USER" | "SUPER_ADMIN";
      passwordHash?: string;
    } = {
      name: data.name,
      email: data.email,
      role: data.role,
    };

    if (data.password) {
      payload.passwordHash = await hash(data.password, 12);
    }
    const revoke = Boolean(data.password) || previous.role !== data.role || previous.email !== data.email;

    try {
      await prisma.user.update({
        where: { id: data.id, updatedAt: previous.updatedAt },
        data: {
          ...payload,
          ...(revoke ? { sessionVersion: { increment: 1 } } : {}),
          ...(previous.email !== data.email ? { emailVerified: null, resetTokenHash: null, resetExpiresAt: null, resetRequestedAt: null } : {}),
        },
      });
    } catch (error) {
      logActionFailure("saveUser.update", error);
      return finish(formData, "error", "به‌روزرسانی کاربر انجام نشد.");
    }

    await logAudit({
      actorUserId: actor.id,
      action: "user.updated",
      entityType: "User",
      entityId: data.id,
      metadata: { role: data.role, email: data.email },
    });

    revalidateAdmin();
    return finish(formData, "success", "کاربر ذخیره شد.");
  }

  if (!data.password) {
    return finish(formData, "error", "رمز عبور برای کاربران جدید الزامی است.");
  }

  try {
    await assertUniqueUserEmail(data.email);
  } catch (error) {
    logActionFailure("saveUser.unique", error);
    return finish(formData, "error", actionErrorMessage(error, "ایمیل کاربر از قبل وجود دارد."));
  }

  let user: { id: string };
  try {
    user = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        passwordHash: await hash(data.password, 12),
        role: data.role,
      },
      select: { id: true },
    });
  } catch (error) {
    logActionFailure("saveUser.create", error);
    return finish(formData, "error", "ایجاد کاربر انجام نشد.");
  }

  await logAudit({
    actorUserId: actor.id,
    action: "user.created",
    entityType: "User",
    entityId: user.id,
    metadata: { role: data.role, email: data.email },
  });

  revalidateAdmin();
  return finish(formData, "success", "کاربر ایجاد شد.");
}

async function setUserActiveAction(formData: FormData) {
  const actor = await requireRecentAdminVerification("/admin/users");
  const result = adminUserActiveFormSchema.safeParse({
    id: toString(formData.get("id")),
    isActive: toBoolean(formData.get("isActive")),
  });

  if (!result.success) {
    logActionFailure("setUserActive.validation", result.error.flatten());
    return finish(formData, "error", "فیلدهای فعال‌سازی کاربر را بررسی و دوباره تلاش کنید.");
  }

  const { id: userId, isActive } = result.data;

  const targetUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, email: true, isActive: true, updatedAt: true },
  });

  if (!targetUser) return finish(formData, "error", "کاربر پیدا نشد.");

  if (targetUser.role === "SUPER_ADMIN") {
    try {
      await ensureSuperAdminCountNotBroken("SUPER_ADMIN", targetUser.id, isActive);
    } catch (error) {
      logActionFailure("setUserActive.policy", error);
      return finish(formData, "error", actionErrorMessage(error, "تغییر وضعیت فعال‌سازی کاربر مجاز نیست."));
    }
  }

  try {
    await prisma.user.update({
      where: { id: userId, updatedAt: targetUser.updatedAt },
      data: { isActive, ...(targetUser.isActive !== isActive ? { sessionVersion: { increment: 1 } } : {}) },
    });
  } catch (error) {
    logActionFailure("setUserActive.update", error);
    return finish(formData, "error", "به‌روزرسانی وضعیت فعال‌سازی انجام نشد.");
  }

  await logAudit({
    actorUserId: actor.id,
    action: isActive ? "user.activated" : "user.deactivated",
    entityType: "User",
    entityId: userId,
    metadata: { isActive },
  });

  revalidateAdmin();
  return finish(formData, "success", isActive ? "کاربر فعال شد." : "کاربر غیرفعال شد.");
}

async function saveRestaurantAccessAction(formData: FormData) {
  const actor = await requireRecentAdminVerification("/admin/restaurants");
  const result = adminRestaurantAccessFormSchema.safeParse({
    id: toString(formData.get("id")),
    userId: toString(formData.get("userId")),
    restaurantId: toString(formData.get("restaurantId")),
    role: toString(formData.get("role")) || "STAFF",
    isActive: toBoolean(formData.get("isActive")),
  });

  if (!result.success) {
    logActionFailure("saveRestaurantAccess.validation", result.error.flatten());
    return finish(formData, "error", "فیلدهای دسترسی رستوران را بررسی و دوباره تلاش کنید.");
  }

  const data = result.data;
  try {
    await ensureOwnerAccessPolicy(data.userId, data.restaurantId, data.role);
  } catch (error) {
    logActionFailure("saveRestaurantAccess.ownerPolicy", error);
    return finish(formData, "error", actionErrorMessage(error, "تغییر دسترسی رستوران مجاز نیست."));
  }
  const [targetUser, targetRestaurant] = await Promise.all([
    prisma.user.findUnique({ where: { id: data.userId }, select: { id: true } }),
    prisma.restaurant.findUnique({ where: { id: data.restaurantId }, select: { id: true } }),
  ]);

  if (!targetUser || !targetRestaurant) {
    return finish(formData, "error", "کاربر یا رستوران پیدا نشد.");
  }

  const existing = data.id
    ? await prisma.restaurantUser.findUnique({
        where: { id: data.id },
        select: { id: true, userId: true, restaurantId: true, role: true, isActive: true },
      })
    : await prisma.restaurantUser.findUnique({
        where: {
          userId_restaurantId: {
            userId: data.userId,
            restaurantId: data.restaurantId,
          },
        },
        select: { id: true, userId: true, restaurantId: true, role: true, isActive: true },
      });

  if (existing && (existing.userId !== data.userId || existing.restaurantId !== data.restaurantId)) {
    return finish(formData, "error", "رکورد دسترسی رستوران با کاربر و رستوران ارسال‌شده مطابقت ندارد.");
  }

  try {
    if (existing) {
      await ensureRestaurantKeepsActiveOwner({
        restaurantId: existing.restaurantId,
        membershipId: existing.id,
        currentRole: existing.role,
        currentIsActive: existing.isActive,
        nextRole: data.role,
        nextIsActive: data.isActive,
      });

      await prisma.$transaction(async (tx) => {
        await tx.restaurantUser.update({
          where: { id: existing.id, role: existing.role, isActive: existing.isActive },
          data: { role: data.role, isActive: data.isActive },
        });
        if (existing.role !== data.role || existing.isActive !== data.isActive) {
          await tx.user.update({ where: { id: data.userId }, data: { sessionVersion: { increment: 1 } } });
        }
      });
    } else {
      await prisma.$transaction(async (tx) => {
        await tx.restaurantUser.create({ data: {
          userId: data.userId, restaurantId: data.restaurantId, role: data.role, isActive: data.isActive,
        } });
        if (data.isActive) await tx.user.update({ where: { id: data.userId }, data: { sessionVersion: { increment: 1 } } });
      });
    }
  } catch (error) {
    logActionFailure("saveRestaurantAccess.write", error);
    return finish(formData, "error", actionErrorMessage(error, "ذخیره دسترسی رستوران انجام نشد."));
  }

  await logAudit({
    actorUserId: actor.id,
    action: existing ? "restaurant_access.updated" : "restaurant_access.assigned",
    entityType: "RestaurantUser",
    entityId: existing?.id ?? `${data.userId}:${data.restaurantId}`,
    restaurantId: data.restaurantId,
    metadata: { userId: data.userId, role: data.role, isActive: data.isActive },
  });

  revalidateAdmin();
  return finish(formData, "success", "دسترسی رستوران ذخیره شد.");
}

async function removeRestaurantAccessAction(formData: FormData) {
  const actor = await requireRecentAdminVerification("/admin/restaurants");
  const result = adminRestaurantAccessRemoveFormSchema.safeParse({
    id: toString(formData.get("id")),
  });

  if (!result.success) {
    logActionFailure("removeRestaurantAccess.validation", result.error.flatten());
    return finish(formData, "error", "فیلدهای دسترسی رستوران را بررسی و دوباره تلاش کنید.");
  }

  const restaurantUserId = result.data.id;

  const membership = await prisma.restaurantUser.findUnique({
    where: { id: restaurantUserId },
    select: {
      role: true,
      restaurantId: true,
      userId: true,
      isActive: true,
    },
  });

  if (!membership) return finish(formData, "error", "دسترسی رستوران پیدا نشد.");

  try {
    await ensureRestaurantKeepsActiveOwner({
      restaurantId: membership.restaurantId,
      membershipId: restaurantUserId,
      currentRole: membership.role,
      currentIsActive: membership.isActive,
      nextIsActive: false,
    });
  } catch (error) {
    logActionFailure("removeRestaurantAccess.ownerPolicy", error);
    return finish(formData, "error", actionErrorMessage(error, "حذف دسترسی رستوران مجاز نیست."));
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.restaurantUser.delete({ where: { id: restaurantUserId, isActive: membership.isActive, role: membership.role } });
      await tx.user.update({ where: { id: membership.userId }, data: { sessionVersion: { increment: 1 } } });
    });
  } catch (error) {
    logActionFailure("removeRestaurantAccess.delete", error);
    return finish(formData, "error", "حذف دسترسی رستوران انجام نشد.");
  }
  await logAudit({
    actorUserId: actor.id,
    action: "restaurant_access.removed",
    entityType: "RestaurantUser",
    entityId: restaurantUserId,
    restaurantId: membership.restaurantId,
    metadata: { userId: membership.userId },
  });
  revalidateAdmin();
  return finish(formData, "success", "دسترسی رستوران حذف شد.");
}

async function saveSubscriptionPlanAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const normalized = {
    id: toString(formData.get("id")),
    name: toString(formData.get("name")),
    slug: slugify(toString(formData.get("slug"))),
    description: toOptionalString(formData.get("description")),
    priceInCents: toOptionalInt(formData.get("priceInCents")) ?? 0,
    currency: toString(formData.get("currency")).toUpperCase() || "USD",
    interval: toString(formData.get("interval")).toUpperCase(),
    publiclyListed: toBoolean(formData.get("publiclyListed")),
    signupTrialDays: Number(toString(formData.get("signupTrialDays")) || "0"),
    maxRestaurants: toOptionalInt(formData.get("maxRestaurants")),
    maxCategories: toOptionalInt(formData.get("maxCategories")),
    maxMenuItems: toOptionalInt(formData.get("maxMenuItems")),
    maxTables: toOptionalInt(formData.get("maxTables")),
    maxStaffUsers: toOptionalInt(formData.get("maxStaffUsers")),
    maxImages: toOptionalInt(formData.get("maxImages")),
    allowMenuManagement: toBoolean(formData.get("allowMenuManagement")),
    allowQRCode: toBoolean(formData.get("allowQRCode")),
    allowOrdering: toBoolean(formData.get("allowOrdering")),
    allowTableManagement: toBoolean(formData.get("allowTableManagement")),
    allowPayments: toBoolean(formData.get("allowPayments")),
    allowCustomTheme: toBoolean(formData.get("allowCustomTheme")),
    allowMultiLanguage: toBoolean(formData.get("allowMultiLanguage")),
    allowCustomDomain: toBoolean(formData.get("allowCustomDomain")),
    allowAnalytics: toBoolean(formData.get("allowAnalytics")),
    allowStaffAccounts: toBoolean(formData.get("allowStaffAccounts")),
    smsEnabled: toBoolean(formData.get("smsEnabled")),
    smsLimitPerMonth: toOptionalInt(formData.get("smsLimitPerMonth")),
    isActive: toBoolean(formData.get("isActive")),
  };

  const result = adminPlanFormSchema.safeParse(normalized);
  if (!result.success) {
    logActionFailure("saveSubscriptionPlan.validation", result.error.flatten());
    return finish(formData, "error", "فیلدهای پلن اشتراک را بررسی و دوباره تلاش کنید.");
  }

  const data = result.data;
  const payload = {
    name: data.name,
    slug: data.slug,
    description: data.description,
    priceInCents: data.priceInCents,
    currency: data.currency,
    interval: data.interval,
    publiclyListed: data.publiclyListed,
    signupTrialDays: data.signupTrialDays,
    maxRestaurants: data.maxRestaurants ?? null,
    maxCategories: data.maxCategories ?? null,
    maxMenuItems: data.maxMenuItems ?? null,
    maxTables: data.maxTables ?? null,
    maxStaffUsers: data.maxStaffUsers ?? null,
    maxImages: data.maxImages ?? null,
    allowMenuManagement: data.allowMenuManagement,
    allowQRCode: data.allowQRCode,
    allowOrdering: data.allowOrdering,
    allowTableManagement: data.allowTableManagement,
    allowPayments: data.allowPayments,
    allowCustomTheme: data.allowCustomTheme,
    allowMultiLanguage: data.allowMultiLanguage,
    allowCustomDomain: data.allowCustomDomain,
    allowAnalytics: data.allowAnalytics,
    allowStaffAccounts: data.allowStaffAccounts,
    smsEnabled: data.smsEnabled,
    smsLimitPerMonth: data.smsLimitPerMonth ?? null,
    isActive: data.isActive,
  } as const;

  if (data.id) {
    try {
      await assertUniquePlanSlug(data.slug, data.id);
      await prisma.subscriptionPlan.update({
        where: { id: data.id },
        data: payload,
      });
    } catch (error) {
      logActionFailure("saveSubscriptionPlan.update", error);
      return finish(formData, "error", actionErrorMessage(error, "به‌روزرسانی پلن اشتراک انجام نشد."));
    }

    await logAudit({
      actorUserId: actor.id,
      action: "plan.updated",
      entityType: "SubscriptionPlan",
      entityId: data.id,
      metadata: payload,
    });

    revalidateAdmin();
    return finish(formData, "success", "پلن اشتراک ذخیره شد.");
  }

  let plan: { id: string };
  try {
    await assertUniquePlanSlug(data.slug);
    plan = await prisma.subscriptionPlan.create({
      data: payload,
      select: { id: true },
    });
  } catch (error) {
    logActionFailure("saveSubscriptionPlan.create", error);
    return finish(formData, "error", actionErrorMessage(error, "ایجاد پلن اشتراک انجام نشد."));
  }

  await logAudit({
    actorUserId: actor.id,
    action: "plan.created",
    entityType: "SubscriptionPlan",
    entityId: plan.id,
    metadata: payload,
  });

  revalidateAdmin();
  return finish(formData, "success", "پلن اشتراک ایجاد شد.");
}

async function deleteSubscriptionPlanAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const result = adminPlanDeleteFormSchema.safeParse({
    id: toString(formData.get("id")),
  });

  if (!result.success) {
    logActionFailure("deleteSubscriptionPlan.validation", result.error.flatten());
    return finish(formData, "error", "فیلدهای پلن اشتراک را بررسی و دوباره تلاش کنید.");
  }

  const planId = result.data.id;
  const plan = await prisma.subscriptionPlan.findUnique({
    where: { id: planId },
    select: { id: true, name: true, _count: { select: { subscriptions: true } } },
  });

  if (!plan) return finish(formData, "error", "پلن پیدا نشد.");
  if (plan._count.subscriptions > 0) return finish(formData, "error", "فقط پلن‌های بدون استفاده قابل حذف هستند.");

  try {
    await prisma.subscriptionPlan.delete({ where: { id: planId } });
  } catch (error) {
    logActionFailure("deleteSubscriptionPlan.delete", error);
    return finish(formData, "error", "حذف پلن اشتراک انجام نشد.");
  }
  await logAudit({
    actorUserId: actor.id,
    action: "plan.deleted",
    entityType: "SubscriptionPlan",
    entityId: planId,
    metadata: { name: plan.name },
  });
  revalidateAdmin();
  return finish(formData, "success", "پلن اشتراک حذف شد.");
}

async function saveRestaurantSubscriptionAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const result = adminSubscriptionFormSchema.safeParse({
    restaurantId: toString(formData.get("restaurantId")),
    planId: toString(formData.get("planId")),
    status: subscriptionStatusSchema.parse(toString(formData.get("status")) || "ACTIVE"),
    currentPeriodStart: toOptionalDate(formData.get("currentPeriodStart")) ?? new Date(),
    currentPeriodEnd: toOptionalDate(formData.get("currentPeriodEnd")) ?? new Date(),
    trialEndsAt: toOptionalDate(formData.get("trialEndsAt")),
    cancelledAt: toOptionalDate(formData.get("cancelledAt")),
  });

  if (!result.success) {
    return finish(formData, "error", "فیلدهای اشتراک را بررسی و دوباره تلاش کنید.");
  }

  const data = result.data;
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: data.restaurantId },
    select: { id: true, slug: true, name: true },
  });
  const plan = await prisma.subscriptionPlan.findUnique({
    where: { id: data.planId },
    select: { id: true, name: true },
  });

  if (!restaurant || !plan) {
    return finish(formData, "error", "رستوران یا پلن پیدا نشد.");
  }

  if (data.currentPeriodEnd <= data.currentPeriodStart) {
    return finish(formData, "error", "تاریخ پایان اشتراک باید بعد از تاریخ شروع باشد.");
  }

  const subscription = await prisma.$transaction(async (transaction) => {
    await transaction.subscription.updateMany({
      where: {
        restaurantId: data.restaurantId,
        status: { in: ["TRIALING", "ACTIVE", "PAST_DUE"] },
      },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
      },
    });

    return transaction.subscription.create({
      data: {
        restaurantId: data.restaurantId,
        planId: data.planId,
        status: data.status,
        currentPeriodStart: data.currentPeriodStart,
        currentPeriodEnd: data.currentPeriodEnd,
        trialEndsAt: data.trialEndsAt ?? null,
        cancelledAt: data.cancelledAt ?? null,
      },
      include: { plan: true },
    });
  });

  await logAudit({
    actorUserId: actor.id,
    action: "subscription.updated",
    entityType: "Subscription",
    entityId: subscription.id,
    restaurantId: restaurant.id,
    metadata: {
      planId: data.planId,
      status: data.status,
      currentPeriodStart: data.currentPeriodStart,
      currentPeriodEnd: data.currentPeriodEnd,
    },
  });

  const warnings = await checkPlanWarnings(restaurant.id);
  if (warnings.length > 0) {
    await createNotification({
      roleTarget: "SUPER_ADMIN",
      type: "WARNING",
      title: "عبور از محدودیت پلن",
      message: `${restaurant.name} در پلن ${subscription.plan.name} از محدودیت‌های ${warnings.join("، ")} عبور کرده است.`,
    });
  }

  if (
    ["TRIALING", "ACTIVE", "PAST_DUE"].includes(data.status) &&
    data.currentPeriodEnd <= addDays(new Date(), 14)
  ) {
    await createNotification({
      roleTarget: "SUPER_ADMIN",
      type: "WARNING",
      title: "اشتراک به‌زودی منقضی می‌شود",
      message: `اشتراک ${restaurant.name} در تاریخ ${formatLocalizedDate(data.currentPeriodEnd)} پایان می‌یابد.`,
    });
  }
  if (["TRIALING", "ACTIVE"].includes(data.status)) {
    schedulePlatformSmsEvent({
      params: [restaurant.name, subscription.plan.name],
      restaurantId: restaurant.id,
      type: "SUBSCRIPTION_PURCHASED",
    });
  }

  revalidateRestaurant(restaurant.id, restaurant.slug);
  revalidateAdmin();
  return finish(formData, "success", "اشتراک به‌روزرسانی شد.");
}

async function savePaymentAction(formData: FormData) {
  const actor = await requireRecentAdminVerification("/admin/payments");
  const result = adminPaymentFormSchema.safeParse({
    id: toString(formData.get("id")),
    restaurantId: toString(formData.get("restaurantId")),
    subscriptionId: toString(formData.get("subscriptionId")),
    orderId: toString(formData.get("orderId")),
    amountInCents: toOptionalInt(formData.get("amountInCents")) ?? 0,
    currency: toString(formData.get("currency")).toUpperCase() || "USD",
    status: paymentStatusSchema.parse(toString(formData.get("status")) || "PENDING"),
    provider: toString(formData.get("provider")).toUpperCase() || "MANUAL",
    providerPaymentId: toOptionalString(formData.get("providerPaymentId")),
    providerTransactionId: toOptionalString(formData.get("providerTransactionId")),
    paidAt: toOptionalDate(formData.get("paidAt")),
    failureReason: toOptionalString(formData.get("failureReason")),
  });

  if (!result.success) {
    return finish(formData, "error", "فیلدهای پرداخت را بررسی و دوباره تلاش کنید.");
  }

  const data = result.data;
  const payload = {
    restaurantId: data.restaurantId,
    subscriptionId: data.subscriptionId || null,
    orderId: data.orderId || null,
    amountInCents: data.amountInCents,
    currency: data.currency,
    status: data.status,
    provider: data.provider as "CASH" | "CARD" | "MANUAL",
    providerPaymentId: data.providerPaymentId,
    providerTransactionId: data.providerTransactionId,
    paidAt: data.status === "SUCCEEDED" ? data.paidAt ?? new Date() : null,
    failureReason: data.failureReason,
  };

  try {
    await assertPaymentLinksBelongToRestaurant({
      restaurantId: payload.restaurantId,
      subscriptionId: payload.subscriptionId,
      orderId: payload.orderId,
    });
  } catch (error) {
    return finish(
      formData,
      "error",
      actionErrorMessage(error, "لینک‌های پرداخت نامعتبر هستند."),
    );
  }

  const isNew = !data.id;
  if (data.id && !await prisma.payment.findFirst({
    where: { id: data.id, walletPurchaseId: null, reservationId: null, provider: { in: ["CASH", "CARD", "MANUAL"] } }, select: { id: true },
  })) return finish(formData, "error", "این پرداخت فقط از گردش خود به‌روزرسانی می‌شود.");
  const payment = data.id
    ? await prisma.payment.update({
        where: { id: data.id, provider: { in: ["CASH", "CARD", "MANUAL"] }, AND: [{ walletPurchaseId: null, reservationId: null }] },
        data: payload,
        include: { restaurant: { select: { id: true, slug: true, name: true } } },
      })
    : await prisma.payment.create({
        data: payload,
        include: { restaurant: { select: { id: true, slug: true, name: true } } },
      });

  await logAudit({
    actorUserId: actor.id,
    action: isNew ? "payment.created" : "payment.updated",
    entityType: "Payment",
    entityId: payment.id,
    restaurantId: payment.restaurantId,
    metadata: payload,
  });

  if (data.status === "FAILED") {
    await createNotification({
      roleTarget: "SUPER_ADMIN",
      type: "ERROR",
      title: "پرداخت ناموفق",
      message: `${payment.restaurant.name} یک پرداخت ناموفق به مبلغ ${payment.currency} ${(payment.amountInCents / 100).toFixed(2)} دارد.`,
    });
  }

  revalidateAdmin();
  if (data.restaurantId) {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id: data.restaurantId },
      select: { id: true, slug: true },
    });
    if (restaurant) revalidateRestaurant(restaurant.id, restaurant.slug);
  }
  return finish(formData, "success", "پرداخت ذخیره شد.");
}

async function savePlatformSettingsAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const result = adminPlatformSettingsSchema.safeParse({
    platformName: toString(formData.get("platformName")),
    supportEmail: toOptionalString(formData.get("supportEmail")),
    supportPhone: toOptionalString(formData.get("supportPhone")),
    defaultCurrency: toString(formData.get("defaultCurrency")).toUpperCase() || "USD",
    defaultLocale: toString(formData.get("defaultLocale")) || "en-US",
    defaultTimezone: toString(formData.get("defaultTimezone")) || "UTC",
    defaultPlanId: toOptionalString(formData.get("defaultPlanId")),
    enableOrdering: toBoolean(formData.get("enableOrdering")),
    enablePublicMenus: toBoolean(formData.get("enablePublicMenus")),
    enableSubscriptions: toBoolean(formData.get("enableSubscriptions")),
    enablePayments: toBoolean(formData.get("enablePayments")),
    enableCustomerReviews: toBoolean(formData.get("enableCustomerReviews")),
    enableMultiLanguage: toBoolean(formData.get("enableMultiLanguage")),
    maintenanceMode: toBoolean(formData.get("maintenanceMode")),
  });

  if (!result.success) {
    return finish(formData, "error", "فیلدهای تنظیمات را بررسی و دوباره تلاش کنید.");
  }

  const data = result.data;
  const defaultPlan = data.defaultPlanId
    ? await prisma.subscriptionPlan.findFirst({
        where: { id: data.defaultPlanId, isActive: true },
        select: { id: true, slug: true },
      })
    : null;

  if (data.defaultPlanId && !defaultPlan) {
    return finish(formData, "error", "پلن پیش‌فرض انتخاب‌شده معتبر یا فعال نیست.");
  }

  const payload = {
    ...data,
    ...defaultPlanPayload(defaultPlan),
  };

  await prisma.platformSetting.upsert({
    where: { key: "platform" },
    update: payload,
    create: { key: "platform", ...payload },
  });

  await logAudit({
    actorUserId: actor.id,
    action: "settings.updated",
    entityType: "PlatformSetting",
    entityId: "platform",
    metadata: payload,
  });

  revalidateAdmin();
  return finish(formData, "success", "تنظیمات پلتفرم ذخیره شد.");
}

async function markNotificationsReadAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const notificationIds = formData.getAll("notificationIds").map((value) => toString(value)).filter(Boolean);

  await prisma.notification.updateMany({
    where: {
      id: { in: notificationIds.length > 0 ? notificationIds : ["__none__"] },
    },
    data: {
      readAt: new Date(),
    },
  });

  await logAudit({
    actorUserId: actor.id,
    action: "notification.read",
    entityType: "Notification",
    entityId: notificationIds[0] ?? "batch",
    metadata: { notificationIds },
  });

  revalidateAdmin();
  return finish(formData, "success", "اعلان‌ها خوانده شدند.");
}

async function extendSubscriptionAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const subscriptionId = toString(formData.get("id"));
  const currentPeriodEnd = toOptionalDate(formData.get("currentPeriodEnd"));
  if (!currentPeriodEnd) return finish(formData, "error", "تاریخ پایان جدید الزامی است.");

  const subscription = await prisma.subscription.update({
    where: { id: subscriptionId },
    data: {
      currentPeriodEnd,
      status: "ACTIVE",
      cancelledAt: null,
    },
    include: { restaurant: true },
  });

  await logAudit({
    actorUserId: actor.id,
    action: "subscription.extended",
    entityType: "Subscription",
    entityId: subscription.id,
    restaurantId: subscription.restaurantId,
    metadata: { currentPeriodEnd },
  });
  schedulePlatformSmsEvent({
    params: [
      subscription.restaurant.name,
      formatLocalizedDate(currentPeriodEnd),
    ],
    restaurantId: subscription.restaurantId,
    type: "SUBSCRIPTION_RENEWED",
  });

  revalidateAdmin();
  revalidateRestaurant(subscription.restaurantId, subscription.restaurant.slug);
  return finish(formData, "success", "اشتراک تمدید شد.");
}

async function cancelSubscriptionAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const subscriptionId = toString(formData.get("id"));
  const subscription = await prisma.subscription.update({
    where: { id: subscriptionId },
    data: {
      status: "CANCELLED",
      cancelledAt: new Date(),
    },
    include: { restaurant: true },
  });

  await logAudit({
    actorUserId: actor.id,
    action: "subscription.canceled",
    entityType: "Subscription",
    entityId: subscription.id,
    restaurantId: subscription.restaurantId,
  });

  revalidateAdmin();
  revalidateRestaurant(subscription.restaurantId, subscription.restaurant.slug);
  return finish(formData, "success", "اشتراک لغو شد.");
}

async function reactivateSubscriptionAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const subscriptionId = toString(formData.get("id"));
  const subscription = await prisma.subscription.update({
    where: { id: subscriptionId },
    data: {
      status: "ACTIVE",
      cancelledAt: null,
    },
    include: { restaurant: true },
  });

  await logAudit({
    actorUserId: actor.id,
    action: "subscription.reactivated",
    entityType: "Subscription",
    entityId: subscription.id,
    restaurantId: subscription.restaurantId,
  });

  revalidateAdmin();
  revalidateRestaurant(subscription.restaurantId, subscription.restaurant.slug);
  return finish(formData, "success", "اشتراک دوباره فعال شد.");
}

function isNextNavigationError(error: unknown) {
  return Boolean(
    error &&
      typeof error === "object" &&
      "digest" in error &&
      (String(error.digest).startsWith("NEXT_REDIRECT") ||
        String(error.digest).startsWith("NEXT_HTTP_ERROR_FALLBACK")),
  );
}

async function runAdminAction(
  scope: string,
  task: () => Promise<ActionResult>,
): Promise<ActionResult> {
  try {
    await requireAdminCrossTenantAccess(`Admin action: ${scope}`);
    return await task();
  } catch (error) {
    if (isNextNavigationError(error)) throw error;
    if (error instanceof ZodError) {
      return actionError("فیلدهای فرم را بررسی و دوباره تلاش کنید.", "INVALID_INPUT");
    }

    const expectedMessages: Record<string, string> = {
      "User email already exists.": "این ایمیل قبلاً استفاده شده است.",
      "Plan slug already exists.": "شناسه پلن قبلاً استفاده شده است.",
      "A restaurant owner cannot be assigned to another restaurant.":
        "مالک رستوران را نمی‌توان به رستوران دیگری اختصاص داد.",
      "A restaurant owner cannot access another restaurant.":
        "مالک رستوران نمی‌تواند به رستوران دیگری دسترسی داشته باشد.",
      "You cannot remove the last active Super Admin.":
        "آخرین مدیر کل فعال را نمی‌توان غیرفعال کرد.",
      "A restaurant must keep at least one active owner.":
        "هر رستوران باید حداقل یک مالک فعال داشته باشد.",
      "Subscription does not belong to this restaurant.":
        "اشتراک به این رستوران تعلق ندارد.",
      "Order does not belong to this restaurant.":
        "سفارش به این رستوران تعلق ندارد.",
    };

    if (error instanceof Error && expectedMessages[error.message]) {
      return actionError(expectedMessages[error.message]);
    }

    return unexpectedActionError(scope, error);
  }
}

export async function saveRestaurant(formData: FormData) {
  return runAdminAction("save-restaurant", () => saveRestaurantAction(formData));
}

export async function deleteRestaurant(formData: FormData) {
  return runAdminAction("delete-restaurant", () => deleteRestaurantAction(formData));
}

export async function bulkSetRestaurantStatus(formData: FormData) {
  return runAdminAction("bulk-set-restaurant-status", () =>
    bulkSetRestaurantStatusAction(formData),
  );
}

export async function setRestaurantStatus(formData: FormData) {
  return runAdminAction("set-restaurant-status", () => setRestaurantStatusAction(formData));
}

export async function saveUser(formData: FormData) {
  return runAdminAction("save-user", () => saveUserAction(formData));
}

export async function setUserActive(formData: FormData) {
  return runAdminAction("set-user-active", () => setUserActiveAction(formData));
}

export async function saveRestaurantAccess(formData: FormData) {
  return runAdminAction("save-restaurant-access", () => saveRestaurantAccessAction(formData));
}

export async function removeRestaurantAccess(formData: FormData) {
  return runAdminAction("remove-restaurant-access", () =>
    removeRestaurantAccessAction(formData),
  );
}

export async function saveSubscriptionPlan(formData: FormData) {
  return runAdminAction("save-subscription-plan", () => saveSubscriptionPlanAction(formData));
}

export async function deleteSubscriptionPlan(formData: FormData) {
  return runAdminAction("delete-subscription-plan", () =>
    deleteSubscriptionPlanAction(formData),
  );
}

export async function saveRestaurantSubscription(formData: FormData) {
  return runAdminAction("save-restaurant-subscription", () =>
    saveRestaurantSubscriptionAction(formData),
  );
}

export async function savePayment(formData: FormData) {
  return runAdminAction("save-payment", () => savePaymentAction(formData));
}

export async function savePlatformSettings(formData: FormData) {
  return runAdminAction("save-platform-settings", () =>
    savePlatformSettingsAction(formData),
  );
}

export async function markNotificationsRead(formData: FormData) {
  return runAdminAction("mark-notifications-read", () =>
    markNotificationsReadAction(formData),
  );
}

export async function extendSubscription(formData: FormData) {
  return runAdminAction("extend-subscription", () => extendSubscriptionAction(formData));
}

export async function cancelSubscription(formData: FormData) {
  return runAdminAction("cancel-subscription", () => cancelSubscriptionAction(formData));
}

export async function reactivateSubscription(formData: FormData) {
  return runAdminAction("reactivate-subscription", () =>
    reactivateSubscriptionAction(formData),
  );
}
