"use server";

import { hash } from "bcryptjs";
import { AuthError } from "next-auth";
import { cookies, headers } from "next/headers";

import { signIn } from "@/auth";
import { getUserLandingPath } from "@/lib/auth-routing";
import { createDefaultRestaurantSubscription } from "@/lib/default-plan";
import { prisma } from "@/lib/prisma";
import { registerSchema, signInSchema } from "@/lib/auth/validators";
import {
  checkRateLimit,
  clientIpFromHeaders,
  opaqueRateLimitIdentifier,
} from "@/lib/rate-limit";

export type AuthActionState = {
  success: boolean;
  message: string;
  error?: string;
  errorCode?: string;
};

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

async function uniqueRestaurantSlug(name: string) {
  const base = slugify(name) || "restaurant";
  let slug = base;
  let suffix = 1;

  while (await prisma.restaurant.findUnique({ where: { slug }, select: { id: true } })) {
    suffix += 1;
    slug = `${base}-${suffix}`;
  }

  return slug;
}

export async function authenticate(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const result = signInSchema.safeParse(Object.fromEntries(formData));
  if (!result.success) {
    return {
      success: false,
      message: "ایمیل و رمز عبور معتبر وارد کنید.",
      error: "ایمیل و رمز عبور معتبر وارد کنید.",
      errorCode: "INVALID_INPUT",
    };
  }

  try {
    const cookieStore = await cookies();
    const preferredRestaurantSlug = cookieStore.get("mizino-active-restaurant-slug")?.value;
    const user = await prisma.user.findUnique({
      where: { email: result.data.email.toLowerCase() },
      select: { id: true, role: true },
    });
    const redirectTo = user
      ? await getUserLandingPath(user.id, user.role, preferredRestaurantSlug)
      : "/dashboard";

    await signIn("credentials", {
      ...result.data,
      preferredRestaurantSlug,
      redirectTo,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return {
        success: false,
        message: "ایمیل یا رمز عبور اشتباه است.",
        error: "ایمیل یا رمز عبور اشتباه است.",
        errorCode: "INVALID_CREDENTIALS",
      };
    }
    if (
      error &&
      typeof error === "object" &&
      "digest" in error &&
      String(error.digest).startsWith("NEXT_REDIRECT")
    ) {
      throw error;
    }
    console.error("[authenticate]", error);
    return {
      success: false,
      message: "Unexpected error occurred",
      error: "Unexpected error occurred",
      errorCode: "UNEXPECTED_ERROR",
    };
  }

  return { success: true, message: "ورود با موفقیت انجام شد." };
}

const registrationSubmittedState: AuthActionState = {
  success: true,
  message: "\u0627\u06af\u0631 \u0627\u06cc\u0646 \u0627\u06cc\u0645\u06cc\u0644 \u0642\u0627\u0628\u0644 \u062b\u0628\u062a \u0628\u0627\u0634\u062f\u060c \u062d\u0633\u0627\u0628 \u0633\u0627\u062e\u062a\u0647 \u0634\u062f\u0647 \u0627\u0633\u062a. \u0627\u06a9\u0646\u0648\u0646 \u0627\u0632 \u0635\u0641\u062d\u0647 \u0648\u0631\u0648\u062f \u0627\u0633\u062a\u0641\u0627\u062f\u0647 \u06a9\u0646\u06cc\u062f.",
  errorCode: "REGISTRATION_SUBMITTED",
};

export async function register(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const result = registerSchema.safeParse(Object.fromEntries(formData));
  if (!result.success) {
    return {
      success: false,
      message: "فیلدهای فرم را بررسی کنید.",
      error: "فیلدهای فرم را بررسی کنید.",
      errorCode: "INVALID_INPUT",
    };
  }

  const email = result.data.email.toLowerCase();
  const requestHeaders = await headers();
  const registrationLimit = await checkRateLimit({
    identifier: `${clientIpFromHeaders(requestHeaders)}:${opaqueRateLimitIdentifier(email)}`,
    limit: 5,
    scope: "registration",
    windowMs: 60 * 60 * 1_000,
  });
  if (!registrationLimit.allowed) {
    return {
      success: false,
      message: "Too many requests. Try again later.",
      error: "Too many requests. Try again later.",
      errorCode: "RATE_LIMITED",
    };
  }

  const existingUser = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existingUser) {
  if (existingUser) return registrationSubmittedState;
    return {
      success: false,
      message: "حسابی با این ایمیل وجود دارد.",
      error: "حسابی با این ایمیل وجود دارد.",
      errorCode: "EMAIL_EXISTS",
    };
  }

  const slug = await uniqueRestaurantSlug(result.data.restaurantName);
  const passwordHash = await hash(result.data.password, 12);

  try {
    await prisma.$transaction(async (transaction) => {
    const createdUser = await transaction.user.create({
      data: {
        email,
        name: result.data.name,
        passwordHash,
        restaurantUsers: {
          create: {
            role: "RESTAURANT_OWNER",
            restaurant: {
              create: {
                name: result.data.restaurantName,
                slug,
                themeSetting: {
                  create: {},
                },
                categories: {
                  create: {
                    name: "Featured",
                    slug: "featured",
                    sortOrder: 1,
                  },
                },
              },
            },
          },
        },
      },
      select: {
        id: true,
        restaurantUsers: {
          take: 1,
          select: {
            restaurant: {
              select: {
                id: true,
                name: true,
                slug: true,
              },
            },
          },
        },
      },
    });

    const restaurant = createdUser.restaurantUsers[0]?.restaurant;
    if (restaurant) {
      await createDefaultRestaurantSubscription(transaction, restaurant.id);

      await transaction.auditLog.create({
        data: {
          actorUserId: createdUser.id,
          action: "restaurant.created",
          entityType: "Restaurant",
          entityId: restaurant.id,
          restaurantId: restaurant.id,
          metadata: {
            source: "registration",
            slug: restaurant.slug,
          },
        },
      });

      await transaction.notification.create({
        data: {
          roleTarget: "SUPER_ADMIN",
          title: "New restaurant created",
          message: `${restaurant.name} was created from registration.`,
          type: "SUCCESS",
        },
      });
    }

    return createdUser;
    });

  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "digest" in error &&
      String(error.digest).startsWith("NEXT_REDIRECT")
    ) {
      throw error;
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return registrationSubmittedState;
    }
    console.error("[register]", error);
    return {
      success: false,
      message: "Unexpected error occurred",
      error: "Unexpected error occurred",
      errorCode: "UNEXPECTED_ERROR",
    };
  }

  return registrationSubmittedState;
}
