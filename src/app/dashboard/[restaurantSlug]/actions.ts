"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  actionError,
  actionSuccess,
  type ActionResult,
  unexpectedActionError,
} from "@/lib/action-result";
import { AppError } from "@/lib/errors";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { modifierGroupsSchema, validateModifierPrices } from "@/lib/menu-modifiers";
import { foodInfoSchema } from "@/lib/menu-food-info";
import { prisma } from "@/lib/prisma";
import { assertRestaurantPlanLimit } from "@/lib/plan-limits";
import { assertRestaurantPlanFeature } from "@/lib/plan-features";
import { createUniqueRestaurantSlug } from "@/lib/restaurant-public-slugs";
import { toSafeSlug } from "@/lib/slug";
import { getSMSGlobalState } from "@/lib/sms/global-state";
import { encryptSmsSetting } from "@/lib/sms/settings-crypto";
import {
  publicMenuCardStyleOptions,
  publicMenuBackgroundPatternOptions,
  publicMenuColorModeOptions,
  publicMenuLayoutDensityOptions,
  publicMenuRadiusStyleOptions,
  radiusStyleToValue,
  serializeThemeCustomCss,
  servilaMenuColors,
} from "@/lib/theme-options";
import {
  requireRestaurantAccess,
  RESTAURANT_OWNER_ROLES,
  validateRestaurantAccess,
} from "@/lib/tenant";

const slugSchema = z.string().trim().min(2).max(120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const optionalSlugSchema = z.string().trim().max(120).optional().default("");
const cuidSchema = z.string().trim().cuid();
const optionalCuidSchema = cuidSchema.optional().nullable();
const imageUrlSchema = z
  .string()
  .trim()
  .refine((value) => value === "" || value.startsWith("/uploads/images/") || /^https?:\/\//.test(value), {
    message: "Invalid image URL.",
  })
  .transform((value) => (value.length > 0 ? value : null))
  .optional()
  .nullable();
const currencySchema = z.enum(["IRR", "TOMAN", "USD"]);
const restaurantProfileSchema = z.object({
  restaurantSlug: slugSchema,
  name: z.string().trim().min(2).max(120),
  slug: optionalSlugSchema,
  description: z.string().trim().max(500).optional().nullable(),
  phone: z.string().trim().max(50).optional().nullable(),
  address: z.string().trim().max(250).optional().nullable(),
  currency: currencySchema,
  locale: z.string().trim().min(2).max(20),
  timezone: z.string().trim().min(2).max(60),
  logoUrl: imageUrlSchema,
  coverUrl: imageUrlSchema,
});
const archiveRestaurantSchema = z.object({
  restaurantSlug: slugSchema,
});
const orderModeSchema = z.object({
  restaurantSlug: slugSchema,
  orderMode: z.enum(["TABLE", "OPEN", "HYBRID"]),
});
const orderingConfigurationSchema = z.object({
  restaurantSlug: slugSchema,
  orderingMode: z.enum(["VIEW_ONLY", "ORDER_ACTIVE"]),
  paymentMode: z.enum(["ONLINE_ONLY", "CASH_ONLY", "BOTH"]),
});
const smsTemplateIdSchema = z
  .string()
  .trim()
  .max(30)
  .regex(/^\d*$/)
  .transform((value) => value || null);
const smsSettingsSchema = z
  .object({
    restaurantSlug: slugSchema,
    enabled: z.boolean(),
    username: z.string().trim().max(250).optional(),
    password: z.string().trim().max(250).optional(),
    baseNumber: z.string().trim().max(50).optional(),
    orderCreatedEnabled: z.boolean(),
    orderCreatedTemplateId: smsTemplateIdSchema,
    paymentSuccessEnabled: z.boolean(),
    paymentSuccessTemplateId: smsTemplateIdSchema,
    orderReadyEnabled: z.boolean(),
    orderReadyTemplateId: smsTemplateIdSchema,
    waiterCallEnabled: z.boolean(),
    waiterCallTemplateId: smsTemplateIdSchema,
  })
  .superRefine((value, context) => {
    const events = [
      ["orderCreatedEnabled", "orderCreatedTemplateId"],
      ["paymentSuccessEnabled", "paymentSuccessTemplateId"],
      ["orderReadyEnabled", "orderReadyTemplateId"],
      ["waiterCallEnabled", "waiterCallTemplateId"],
    ] as const;
    for (const [enabled, templateId] of events) {
      if (value.enabled && value[enabled] && !value[templateId]) {
        context.addIssue({
          code: "custom",
          message: "Template ID is required for enabled SMS events.",
          path: [templateId],
        });
      }
    }
  });
const categorySchema = z.object({
  restaurantSlug: slugSchema,
  categoryId: optionalCuidSchema,
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  description: z.string().trim().max(500).optional().nullable(),
  sortOrder: z.number().int().min(0).max(1_000_000),
  isActive: z.boolean(),
});
const deleteCategorySchema = z.object({
  restaurantSlug: slugSchema,
  categoryId: cuidSchema,
});
const menuItemSchema = z.object({
  restaurantSlug: slugSchema,
  menuItemId: optionalCuidSchema,
  categoryId: cuidSchema,
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  description: z.string().trim().max(1000).optional().nullable(),
  imageUrl: imageUrlSchema,
  priceInCents: z.number().int().min(0).max(100_000_000),
  preparationMinutes: z.number().int().min(1).max(180).nullable().optional(),
  sortOrder: z.number().int().min(0).max(1_000_000),
  isAvailable: z.boolean(),
  isFeatured: z.boolean(),
});
const deleteMenuItemSchema = z.object({
  restaurantSlug: slugSchema,
  menuItemId: cuidSchema,
});
const themeSchema = z.object({
  restaurantSlug: slugSchema,
  primaryColor: z.string().trim().min(4).max(20),
  secondaryColor: z.string().trim().min(4).max(20),
  accentColor: z.string().trim().min(4).max(20),
  backgroundColor: z.string().trim().min(4).max(20),
  textColor: z.string().trim().min(4).max(20),
  fontFamily: z.string().trim().min(1).max(80),
  borderRadius: z.string().trim().min(1).max(40),
  layoutDensity: z.enum(publicMenuLayoutDensityOptions).default("default"),
  cardStyle: z.enum(publicMenuCardStyleOptions).default("carded"),
  backgroundPattern: z.enum(publicMenuBackgroundPatternOptions).default("none"),
  radiusStyle: z.enum(publicMenuRadiusStyleOptions).default("soft"),
  colorMode: z.enum(publicMenuColorModeOptions).default("light"),
  customCss: z.string().trim().max(5000).optional().nullable(),
});

function toString(value: FormDataEntryValue | null) {
  return typeof value === "string" ? value.trim() : "";
}

function toOptionalString(value: FormDataEntryValue | null) {
  const text = toString(value);
  return text.length > 0 ? text : null;
}

function toOptionalInt(value: FormDataEntryValue | null) {
  const text = toString(value);
  if (!text) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function toBoolean(value: FormDataEntryValue | null) {
  return value === "on";
}

function safeReturnTo(formData: FormData, fallback: string) {
  const returnTo = toString(formData.get("returnTo"));
  return returnTo.startsWith("/") ? returnTo : fallback;
}

class ActionFeedbackSignal extends Error {
  constructor(
    readonly success: boolean,
    message: string,
    readonly redirectTo?: string,
  ) {
    super(message);
  }
}

function flashRedirect(path: string, type: "success" | "error", message: string): never {
  throw new ActionFeedbackSignal(type === "success", message, path);
}

function refreshRestaurantScopes(slug: string) {
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/admin");
  revalidatePath(`/dashboard/${slug}`);
  revalidatePath(`/dashboard/${slug}/overview`);
  revalidatePath(`/dashboard/${slug}/menu`);
  revalidatePath(`/dashboard/${slug}/categories`);
  revalidatePath(`/dashboard/${slug}/tables`);
  revalidatePath(`/dashboard/${slug}/orders`);
  revalidatePath(`/dashboard/${slug}/settings`);
  revalidatePath(`/m/${slug}/main`);
  revalidatePath("/admin/sms");
}

async function requireOwnerContext(slug: string) {
  const access = await requireRestaurantAccess(slug, RESTAURANT_OWNER_ROLES);
  return validateRestaurantAccess(access.restaurant.id, RESTAURANT_OWNER_ROLES);
}

async function saveRestaurantProfileAction(formData: FormData) {
  const fallbackPath = safeReturnTo(formData, "/dashboard");
  const result = restaurantProfileSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    name: toString(formData.get("name")),
    slug: toSafeSlug(toString(formData.get("slug")), ""),
    description: toOptionalString(formData.get("description")),
    phone: toOptionalString(formData.get("phone")),
    address: toOptionalString(formData.get("address")),
    currency: toString(formData.get("currency")).toUpperCase() || "USD",
    locale: toString(formData.get("locale")) || "en-US",
    timezone: toString(formData.get("timezone")) || "UTC",
    logoUrl: toOptionalString(formData.get("logoUrl")),
    coverUrl: toOptionalString(formData.get("coverUrl")),
  });
  if (!result.success) {
    console.error("[restaurant-profile-save:validation]", result.error.flatten());
    flashRedirect(fallbackPath, "error", "اطلاعات پروفایل معتبر نیست. فیلدها را بررسی کنید.");
  }

  const data = result.data;
  const access = await requireOwnerContext(data.restaurantSlug);
  const nextSlug = await createUniqueRestaurantSlug(data.slug || data.name, access.restaurant.id);

  let restaurant: { slug: string };
  try {
    restaurant = await prisma.restaurant.update({
      where: { id: access.restaurant.id },
      data: {
        name: data.name,
        slug: nextSlug,
        description: data.description,
        phone: data.phone,
        address: data.address,
        currency: data.currency,
        locale: data.locale,
        timezone: data.timezone,
        logoUrl: data.logoUrl,
        coverUrl: data.coverUrl,
      },
      select: { slug: true },
    });
  } catch (error) {
    console.error("[restaurant-profile-save:db]", error);
    flashRedirect(fallbackPath, "error", "ذخیره پروفایل انجام نشد. دوباره تلاش کنید.");
  }

  refreshRestaurantScopes(restaurant.slug);
  if (data.restaurantSlug !== restaurant.slug) refreshRestaurantScopes(data.restaurantSlug);
  flashRedirect(`/dashboard/${restaurant.slug}/settings`, "success", "پروفایل رستوران ذخیره شد.");
}

async function archiveRestaurantAction(formData: FormData) {
  const result = archiveRestaurantSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
  });
  if (!result.success) throw new Error("Invalid restaurant input.");

  const access = await requireOwnerContext(result.data.restaurantSlug);

  await prisma.restaurant.update({
    where: { id: access.restaurant.id },
    data: { status: "ARCHIVED" },
  });

  refreshRestaurantScopes(access.restaurant.slug);
}

async function saveOrderModeAction(formData: FormData) {
  const result = orderModeSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    orderMode: toString(formData.get("orderMode")),
  });
  if (!result.success) throw new Error("Invalid order mode.");

  const access = await requireOwnerContext(result.data.restaurantSlug);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "ordering");
  const updated = await prisma.restaurant.updateMany({
    where: { id: access.restaurant.id },
    data: { orderMode: result.data.orderMode },
  });
  if (updated.count !== 1) throw new Error("Restaurant not found.");

  refreshRestaurantScopes(access.restaurant.slug);
}

async function saveOrderingConfigurationAction(formData: FormData) {
  const result = orderingConfigurationSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    orderingMode: toString(formData.get("orderingMode")),
    paymentMode: toString(formData.get("paymentMode")) || "BOTH",
  });
  if (!result.success) throw new Error("Invalid ordering configuration.");

  const access = await requireOwnerContext(result.data.restaurantSlug);
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "ordering");
  if (result.data.paymentMode !== "CASH_ONLY") {
    await assertRestaurantPlanFeature(prisma, access.restaurant.id, "payments");
  }
  const updated = await prisma.restaurant.updateMany({
    where: { id: access.restaurant.id },
    data: {
      orderingMode: result.data.orderingMode,
      paymentMode: result.data.paymentMode,
    },
  });
  if (updated.count !== 1) throw new Error("Restaurant not found.");

  refreshRestaurantScopes(access.restaurant.slug);
}

async function saveSmsSettingsAction(formData: FormData) {
  const result = smsSettingsSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    enabled: toBoolean(formData.get("enabled")),
    username: toString(formData.get("username")),
    password: toString(formData.get("password")),
    baseNumber: toString(formData.get("baseNumber")),
    orderCreatedEnabled: toBoolean(formData.get("orderCreatedEnabled")),
    orderCreatedTemplateId: toString(
      formData.get("orderCreatedTemplateId"),
    ),
    paymentSuccessEnabled: toBoolean(
      formData.get("paymentSuccessEnabled"),
    ),
    paymentSuccessTemplateId: toString(
      formData.get("paymentSuccessTemplateId"),
    ),
    orderReadyEnabled: toBoolean(formData.get("orderReadyEnabled")),
    orderReadyTemplateId: toString(formData.get("orderReadyTemplateId")),
    waiterCallEnabled: toBoolean(formData.get("waiterCallEnabled")),
    waiterCallTemplateId: toString(formData.get("waiterCallTemplateId")),
  });
  if (!result.success) throw new Error("Invalid SMS settings.");

  const {
    restaurantSlug,
    username: usernameInput,
    password: passwordInput,
    baseNumber,
    ...data
  } = result.data;
  const access = await requireOwnerContext(restaurantSlug);
  const smsState = await getSMSGlobalState(access.restaurant.id);
  if (!smsState.planEnabled) {
    throw new Error(smsState.reason);
  }
  const current = await prisma.restaurantSmsSetting.findUnique({
    where: { restaurantId: access.restaurant.id },
    select: { password: true, username: true },
  });
  const username = usernameInput
    ? encryptSmsSetting(usernameInput)
    : current?.username ?? null;
  const password = passwordInput
    ? encryptSmsSetting(passwordInput)
    : current?.password ?? null;
  if (data.enabled && (!username || !password || !baseNumber)) {
    throw new Error("Restaurant SMS credentials are required.");
  }
  await prisma.restaurantSmsSetting.upsert({
    where: { restaurantId: access.restaurant.id },
    create: {
      ...data,
      baseNumber: baseNumber || null,
      password,
      restaurantId: access.restaurant.id,
      username,
    },
    update: {
      ...data,
      baseNumber: baseNumber || null,
      password,
      username,
    },
  });
  refreshRestaurantScopes(access.restaurant.slug);
}

async function assertUniqueCategorySlug(restaurantId: string, slug: string, currentId?: string | null) {
  const existing = await prisma.category.findFirst({
    where: {
      restaurantId,
      slug,
      ...(currentId ? { id: { not: currentId } } : {}),
    },
    select: { id: true },
  });

  if (existing) throw new Error("Category slug already exists.");
}

async function assertUniqueMenuItemSlug(restaurantId: string, slug: string, currentId?: string | null) {
  const existing = await prisma.menuItem.findFirst({
    where: {
      restaurantId,
      slug,
      ...(currentId ? { id: { not: currentId } } : {}),
    },
    select: { id: true },
  });

  if (existing) throw new Error("Menu item slug already exists.");
}

async function saveCategoryAction(formData: FormData) {
  const result = categorySchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    categoryId: toOptionalString(formData.get("categoryId")),
    name: toString(formData.get("name")),
    slug: toString(formData.get("slug")),
    description: toOptionalString(formData.get("description")),
    sortOrder: toOptionalInt(formData.get("sortOrder")) ?? 0,
    isActive: toBoolean(formData.get("isActive")),
  });
  if (!result.success) throw new Error("Invalid category input.");

  const parsed = result.data;
  const categoryId = parsed.categoryId;
  const access = await requireStaffFeatureAccess(parsed.restaurantSlug, "menu");
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "menuSettings");
  const data = {
    restaurantId: access.restaurant.id,
    name: parsed.name,
    slug: parsed.slug,
    description: parsed.description,
    sortOrder: parsed.sortOrder,
    isActive: parsed.isActive,
  };

  if (categoryId) {
    await assertUniqueCategorySlug(access.restaurant.id, parsed.slug, categoryId);
    const existing = await prisma.category.findFirst({
      where: { id: categoryId, restaurantId: access.restaurant.id },
      select: { id: true },
    });

    if (!existing) {
      throw new Error("Category not found.");
    }

    const updated = await prisma.category.updateMany({
      where: { id: categoryId, restaurantId: access.restaurant.id },
      data,
    });

    if (updated.count !== 1) throw new Error("Category not found.");
  } else {
    await assertUniqueCategorySlug(access.restaurant.id, parsed.slug);
    await prisma.$transaction(
      async (transaction) => {
        await assertRestaurantPlanLimit(transaction, access.restaurant.id, "categories");
        await transaction.category.create({ data });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  refreshRestaurantScopes(access.restaurant.slug);
}

async function deleteCategoryAction(formData: FormData) {
  const result = deleteCategorySchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    categoryId: toString(formData.get("categoryId")),
  });
  if (!result.success) throw new Error("Invalid category input.");

  const { restaurantSlug, categoryId } = result.data;
  const access = await requireStaffFeatureAccess(restaurantSlug, "menu");
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "menuSettings");

  await prisma.category.deleteMany({
    where: {
      id: categoryId,
      restaurantId: access.restaurant.id,
    },
  });

  refreshRestaurantScopes(access.restaurant.slug);
}

async function saveMenuItemAction(formData: FormData) {
  const result = menuItemSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    menuItemId: toOptionalString(formData.get("menuItemId")),
    categoryId: toString(formData.get("categoryId")),
    name: toString(formData.get("name")),
    slug: toString(formData.get("slug")),
    description: toOptionalString(formData.get("description")),
    imageUrl: toOptionalString(formData.get("imageUrl")),
    priceInCents: toOptionalInt(formData.get("priceInCents")) ?? 0,
    preparationMinutes: formData.has("preparationMinutes") ? (toString(formData.get("preparationMinutes")) ? Number(formData.get("preparationMinutes")) : null) : undefined,
    sortOrder: toOptionalInt(formData.get("sortOrder")) ?? 0,
    isAvailable: toBoolean(formData.get("isAvailable")),
    isFeatured: toBoolean(formData.get("isFeatured")),
  });
  if (!result.success) throw new Error("Invalid menu item input.");

  const parsed = result.data;
  const menuItemId = parsed.menuItemId;
  const access = await requireStaffFeatureAccess(parsed.restaurantSlug, "menu");
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "menuSettings");
  let foodInfo: Prisma.InputJsonValue | typeof Prisma.DbNull | undefined;
  if (formData.has("foodInfo")) {
    try {
      const raw = toString(formData.get("foodInfo"));
      if (raw.length > 7000) throw new Error("too long");
      const parsedFoodInfo = foodInfoSchema.nullable().parse(JSON.parse(raw));
      foodInfo = parsedFoodInfo && Object.values(parsedFoodInfo).some(values => values.length) ? parsedFoodInfo : Prisma.DbNull;
    } catch { throw new ActionFeedbackSignal(false, "اطلاعات غذایی و اعلام وجود یا نبود مواد را بررسی کنید."); }
  }
  // A legacy form without the new field must not erase existing option groups.
  let modifierGroups: Prisma.InputJsonValue | undefined;
  if (formData.has("modifierGroups")) {
    try {
      const raw = toString(formData.get("modifierGroups"));
      if (raw.length > 100_000) throw new Error("Too large");
      const groups = modifierGroupsSchema.parse(JSON.parse(raw));
      validateModifierPrices(parsed.priceInCents, groups);
      modifierGroups = groups;
    } catch { throw new Error("Invalid modifier configuration."); }
  } else if (menuItemId) {
    const current = await prisma.menuItem.findFirst({ where: { id: menuItemId, restaurantId: access.restaurant.id }, select: { modifierGroups: true } });
    if (current?.modifierGroups) {
      try { validateModifierPrices(parsed.priceInCents, modifierGroupsSchema.parse(current.modifierGroups)); }
      catch { throw new Error("Invalid modifier configuration."); }
    }
  }
  const categoryId = parsed.categoryId;
  const category = await prisma.category.findFirst({
    where: { id: categoryId, restaurantId: access.restaurant.id },
    select: { id: true },
  });

  if (!category) {
    throw new Error("Category not found.");
  }

  const data = {
    restaurantId: access.restaurant.id,
    categoryId,
    name: parsed.name,
    slug: parsed.slug,
    description: parsed.description,
    imageUrl: parsed.imageUrl,
    priceInCents: parsed.priceInCents,
    preparationMinutes: parsed.preparationMinutes,
    modifierGroups,
    foodInfo,
    sortOrder: parsed.sortOrder,
    isAvailable: parsed.isAvailable,
    isFeatured: parsed.isFeatured,
  };

  if (menuItemId) {
    await assertUniqueMenuItemSlug(access.restaurant.id, parsed.slug, menuItemId);
    const existing = await prisma.menuItem.findFirst({
      where: { id: menuItemId, restaurantId: access.restaurant.id },
      select: { id: true },
    });

    if (!existing) {
      throw new Error("Menu item not found.");
    }

    const updated = await prisma.menuItem.updateMany({
      where: { id: menuItemId, restaurantId: access.restaurant.id },
      data,
    });

    if (updated.count !== 1) throw new Error("Menu item not found.");
  } else {
    await assertUniqueMenuItemSlug(access.restaurant.id, parsed.slug);
    await prisma.$transaction(
      async (transaction) => {
        await assertRestaurantPlanLimit(transaction, access.restaurant.id, "menuItems");
        await transaction.menuItem.create({ data });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  refreshRestaurantScopes(access.restaurant.slug);
  revalidatePath(`/dashboard/${access.restaurant.slug}/pos`);
}

async function deleteMenuItemAction(formData: FormData) {
  const result = deleteMenuItemSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    menuItemId: toString(formData.get("menuItemId")),
  });
  if (!result.success) throw new Error("Invalid menu item input.");

  const { restaurantSlug, menuItemId } = result.data;
  const access = await requireStaffFeatureAccess(restaurantSlug, "menu");
  await assertRestaurantPlanFeature(prisma, access.restaurant.id, "menuSettings");

  await prisma.menuItem.deleteMany({
    where: {
      id: menuItemId,
      restaurantId: access.restaurant.id,
    },
  });

  refreshRestaurantScopes(access.restaurant.slug);
}

async function saveThemeSettingsAction(formData: FormData) {
  const fallbackPath = safeReturnTo(formData, "/dashboard");
  const result = themeSchema.safeParse({
    restaurantSlug: toString(formData.get("restaurantSlug")),
    primaryColor: toString(formData.get("primaryColor")) || servilaMenuColors.primaryColor,
    secondaryColor: toString(formData.get("secondaryColor")) || servilaMenuColors.secondaryColor,
    accentColor: toString(formData.get("accentColor")) || servilaMenuColors.accentColor,
    backgroundColor: toString(formData.get("backgroundColor")) || servilaMenuColors.backgroundColor,
    textColor: toString(formData.get("textColor")) || servilaMenuColors.textColor,
    fontFamily: toString(formData.get("fontFamily")) || "Inter",
    layoutDensity: toString(formData.get("layoutDensity")) || "default",
    cardStyle: toString(formData.get("cardStyle")) || "carded",
    backgroundPattern: toString(formData.get("backgroundPattern")) || "none",
    radiusStyle: toString(formData.get("radiusStyle")) || "soft",
    colorMode: toString(formData.get("colorMode")) || "light",
    borderRadius: toString(formData.get("borderRadius")) || radiusStyleToValue("soft"),
    customCss: toOptionalString(formData.get("customCss")),
  });
  if (!result.success) {
    console.error("[theme-settings-save:validation]", result.error.flatten());
    flashRedirect(fallbackPath, "error", "تنظیمات قالب معتبر نیست. فیلدها را بررسی کنید.");
  }

  const data = result.data;
  const access = await requireOwnerContext(data.restaurantSlug);
  const customCss = serializeThemeCustomCss(
    {
      layoutDensity: data.layoutDensity,
      cardStyle: data.cardStyle,
      backgroundPattern: data.backgroundPattern,
      radiusStyle: data.radiusStyle,
      colorMode: data.colorMode,
    },
    data.customCss,
  );

  try {
    await prisma.themeSetting.upsert({
      where: { restaurantId: access.restaurant.id },
      update: {
        primaryColor: data.primaryColor,
        secondaryColor: data.secondaryColor,
        accentColor: data.accentColor,
        backgroundColor: data.backgroundColor,
        textColor: data.textColor,
        fontFamily: data.fontFamily,
        borderRadius: data.borderRadius,
        customCss,
      },
      create: {
        restaurantId: access.restaurant.id,
        primaryColor: data.primaryColor,
        secondaryColor: data.secondaryColor,
        accentColor: data.accentColor,
        backgroundColor: data.backgroundColor,
        textColor: data.textColor,
        fontFamily: data.fontFamily,
        borderRadius: data.borderRadius,
        customCss,
      },
    });
  } catch (error) {
    console.error("[theme-settings-save:db]", error);
    flashRedirect(fallbackPath, "error", "ذخیره تنظیمات قالب انجام نشد. دوباره تلاش کنید.");
  }

  refreshRestaurantScopes(access.restaurant.slug);
  flashRedirect(`/dashboard/${access.restaurant.slug}/settings`, "success", "تنظیمات قالب ذخیره شد.");
}

const expectedMessages: Record<string, string> = {
  "Invalid order mode.": "حالت سفارش‌گیری معتبر نیست.",
  "Invalid ordering configuration.": "تنظیمات سفارش و پرداخت معتبر نیست.",
  "Invalid SMS settings.": "تنظیمات پیامک معتبر نیست. شناسه الگوی رویدادهای فعال را بررسی کنید.",
  "سرویس پیامک پلتفرم فعال نیست": "سرویس پیامک پلتفرم فعال نیست.",
  "این قابلیت در پلن شما فعال نیست": "این قابلیت در پلن شما فعال نیست.",
  "Restaurant SMS credentials are required.": "برای فعال‌سازی پیامک، نام کاربری، رمز عبور و شماره ارسال‌کننده حساب ملی‌پیامک رستوران الزامی است.",
  "Restaurant not found.": "رستوران پیدا نشد.",
  "Invalid restaurant input.": "اطلاعات رستوران معتبر نیست.",
  "Invalid category input.": "اطلاعات دسته معتبر نیست.",
  "Category slug already exists.": "این شناسه دسته قبلاً استفاده شده است.",
  "Category not found.": "دسته پیدا نشد.",
  "Invalid menu item input.": "اطلاعات آیتم منو معتبر نیست.",
  "Invalid modifier configuration.": "تنظیمات سایز و افزودنی معتبر نیست؛ نام‌ها، قیمت‌ها، حداقل/حداکثر و گزینه‌های موجود را بررسی کنید.",
  "Menu item slug already exists.": "این شناسه آیتم قبلاً استفاده شده است.",
  "Menu item not found.": "آیتم منو پیدا نشد.",
  "Plan limit reached: maximum categories is": "سقف تعداد دسته‌های پلن فعلی تکمیل شده است.",
  "Plan limit reached: maximum menu items is": "سقف تعداد آیتم‌های پلن فعلی تکمیل شده است.",
};

async function runRestaurantAction(
  scope: string,
  successMessage: string,
  task: () => Promise<void>,
): Promise<ActionResult> {
  try {
    await task();
    return actionSuccess(successMessage);
  } catch (error) {
    if (error instanceof ActionFeedbackSignal) {
      return error.success
        ? actionSuccess(error.message, { redirectTo: error.redirectTo })
        : actionError(error.message);
    }

    if (error instanceof Error) {
      const exactMessage = expectedMessages[error.message];
      if (exactMessage) return actionError(exactMessage);

      const prefixMessage = Object.entries(expectedMessages).find(([prefix]) =>
        error.message.startsWith(prefix),
      )?.[1];
      if (prefixMessage) return actionError(prefixMessage);
    }
    if (error instanceof AppError && error.code === "SUB_403") {
      return actionError(
        "این قابلیت در پلن فعلی شما فعال نیست. برای استفاده، پلن را ارتقا دهید.",
        "PLAN_FEATURE_DISABLED",
      );
    }

    return unexpectedActionError(scope, error);
  }
}

export async function saveRestaurantProfile(formData: FormData) {
  return runRestaurantAction("save-restaurant-profile", "پروفایل رستوران ذخیره شد.", () =>
    saveRestaurantProfileAction(formData),
  );
}

export async function archiveRestaurant(formData: FormData) {
  const result = await runRestaurantAction("archive-restaurant", "رستوران آرشیو شد.", () =>
    archiveRestaurantAction(formData),
  );
  return result.success
    ? actionSuccess(result.message, { redirectTo: "/dashboard" })
    : result;
}

export async function saveOrderMode(formData: FormData) {
  return runRestaurantAction("save-order-mode", "حالت سفارش‌گیری ذخیره شد.", () =>
    saveOrderModeAction(formData),
  );
}

export async function saveOrderingConfiguration(formData: FormData) {
  return runRestaurantAction(
    "save-ordering-configuration",
    "تنظیمات سفارش و پرداخت ذخیره شد.",
    () => saveOrderingConfigurationAction(formData),
  );
}

export async function saveSmsSettings(formData: FormData) {
  return runRestaurantAction(
    "save-sms-settings",
    "تنظیمات پیامک ذخیره شد.",
    () => saveSmsSettingsAction(formData),
  );
}

export async function saveCategory(formData: FormData) {
  return runRestaurantAction("save-category", "دسته ذخیره شد.", () =>
    saveCategoryAction(formData),
  );
}

export async function deleteCategory(formData: FormData) {
  return runRestaurantAction("delete-category", "دسته حذف شد.", () =>
    deleteCategoryAction(formData),
  );
}

export async function saveMenuItem(formData: FormData) {
  return runRestaurantAction("save-menu-item", "آیتم منو ذخیره شد.", () =>
    saveMenuItemAction(formData),
  );
}

export async function deleteMenuItem(formData: FormData) {
  return runRestaurantAction("delete-menu-item", "آیتم منو حذف شد.", () =>
    deleteMenuItemAction(formData),
  );
}

export async function saveThemeSettings(formData: FormData) {
  return runRestaurantAction("save-theme-settings", "تنظیمات قالب ذخیره شد.", () =>
    saveThemeSettingsAction(formData),
  );
}
