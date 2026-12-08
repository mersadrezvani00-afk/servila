import { z } from "zod";

export const restaurantStatusSchema = z.enum(["ACTIVE", "SUSPENDED", "ARCHIVED"]);
export const userGlobalRoleSchema = z.enum(["USER", "SUPER_ADMIN"]);
export const restaurantUserRoleSchema = z.enum([
  "RESTAURANT_OWNER",
  "STAFF",
  "KITCHEN_STAFF",
]);
export const billingIntervalSchema = z.enum(["MONTHLY", "YEARLY"]);
export const subscriptionStatusSchema = z.enum([
  "TRIALING",
  "ACTIVE",
  "PAST_DUE",
  "CANCELLED",
  "EXPIRED",
]);
export const paymentStatusSchema = z.enum([
  "PENDING",
  "SUCCEEDED",
  "FAILED",
  "CANCELED",
  "EXPIRED",
  "REFUNDED",
]);

const optionalInt = z.number().int().nullable().optional();
const supportedCurrencySchema = z.enum(["IRR", "TOMAN", "USD"]);
const optionalImageUrl = z
  .string()
  .trim()
  .refine((value) => value === "" || value.startsWith("/uploads/images/") || /^https?:\/\//.test(value), {
    message: "Invalid image URL.",
  })
  .transform((value) => (value.length > 0 ? value : null))
  .nullable()
  .optional();

export const adminRestaurantFormSchema = z.object({
  id: z.string().trim().optional().default(""),
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().max(120).optional().default(""),
  description: z.string().trim().max(500).nullable().optional(),
  logoUrl: optionalImageUrl,
  coverUrl: optionalImageUrl,
  phone: z.string().trim().max(50).nullable().optional(),
  address: z.string().trim().max(250).nullable().optional(),
  currency: supportedCurrencySchema,
  locale: z.string().trim().min(2).max(20),
  timezone: z.string().trim().min(2).max(60),
  status: restaurantStatusSchema,
});

export const adminUserFormSchema = z.object({
  id: z.string().trim().optional().default(""),
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email(),
  password: z.string().trim().min(8).optional().or(z.literal("")),
  role: userGlobalRoleSchema,
});

export const adminUserActiveFormSchema = z.object({
  id: z.string().trim().min(1),
  isActive: z.boolean(),
});

export const adminRestaurantAccessFormSchema = z.object({
  id: z.string().trim().optional().default(""),
  userId: z.string().trim().min(1),
  restaurantId: z.string().trim().min(1),
  role: restaurantUserRoleSchema,
  isActive: z.boolean().default(true),
});

export const adminRestaurantAccessRemoveFormSchema = z.object({
  id: z.string().trim().min(1),
});

export const adminPlanFormSchema = z.object({
  id: z.string().trim().optional().default(""),
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  priceInCents: z.number().int().nonnegative(),
  currency: supportedCurrencySchema,
  interval: billingIntervalSchema,
  publiclyListed: z.boolean().default(false),
  signupTrialDays: z.number().int().min(0).max(90).default(0),
  maxRestaurants: optionalInt,
  maxCategories: optionalInt,
  maxMenuItems: optionalInt,
  maxTables: optionalInt,
  maxStaffUsers: optionalInt,
  maxImages: optionalInt,
  allowMenuManagement: z.boolean().default(true),
  allowQRCode: z.boolean().default(true),
  allowOrdering: z.boolean().default(true),
  allowTableManagement: z.boolean().default(true),
  allowPayments: z.boolean().default(true),
  allowCustomTheme: z.boolean().default(true),
  allowMultiLanguage: z.boolean().default(false),
  allowCustomDomain: z.boolean().default(false),
  allowAnalytics: z.boolean().default(false),
  allowStaffAccounts: z.boolean().default(true),
  smsEnabled: z.boolean().default(false),
  smsLimitPerMonth: z.number().int().positive().nullable().optional(),
  isActive: z.boolean().default(true),
});

export const adminPlanDeleteFormSchema = z.object({
  id: z.string().trim().min(1),
});

export const adminSubscriptionFormSchema = z.object({
  restaurantId: z.string().trim().min(1),
  planId: z.string().trim().min(1),
  status: subscriptionStatusSchema,
  currentPeriodStart: z.coerce.date(),
  currentPeriodEnd: z.coerce.date(),
  trialEndsAt: z.coerce.date().nullable().optional(),
  cancelledAt: z.coerce.date().nullable().optional(),
});

export const adminPaymentFormSchema = z.object({
  id: z.string().trim().optional().default(""),
  restaurantId: z.string().trim().min(1),
  subscriptionId: z.string().trim().optional().default(""),
  orderId: z.string().trim().optional().default(""),
  amountInCents: z.number().int().nonnegative().optional().default(0),
  currency: supportedCurrencySchema,
  status: paymentStatusSchema,
  provider: z.enum(["CASH", "CARD", "MANUAL"]),
  providerPaymentId: z.string().trim().nullable().optional(),
  providerTransactionId: z.string().trim().nullable().optional(),
  paidAt: z.coerce.date().nullable().optional(),
  failureReason: z.string().trim().nullable().optional(),
});

export const adminPlatformSettingsSchema = z.object({
  platformName: z.string().trim().min(2).max(120),
  supportEmail: z.string().trim().email().nullable().optional(),
  supportPhone: z.string().trim().max(50).nullable().optional(),
  defaultCurrency: supportedCurrencySchema,
  defaultLocale: z.string().trim().min(2).max(20),
  defaultTimezone: z.string().trim().min(2).max(60),
  defaultPlanId: z.string().trim().cuid().nullable().optional(),
  enableOrdering: z.boolean().default(true),
  enablePublicMenus: z.boolean().default(true),
  enableSubscriptions: z.boolean().default(true),
  enablePayments: z.boolean().default(true),
  enableCustomerReviews: z.boolean().default(false),
  enableMultiLanguage: z.boolean().default(false),
  maintenanceMode: z.boolean().default(false),
});
