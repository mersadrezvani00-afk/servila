"use server";

import {registrationChannel} from "@/lib/settled-sales";
import { createHmac, randomInt } from "node:crypto";
import { compare, hash } from "bcryptjs";
import { AuthError } from "next-auth";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "servila-webauthn-server";

import { signIn } from "@/auth";
import { getUserLandingPath } from "@/lib/auth-routing";
import { finishAdminPasskey, prepareAdminPasskey, type PasskeyOptions } from "@/lib/auth/admin-passkeys";
import { registrationMailer } from "@/lib/auth/registration-email";
import { allowPasswordAttempt, claimSecurityAttempt } from "@/lib/auth/security-throttle";
import { hashOpaqueToken, matchingDigests, newOpaqueToken, opaqueTokenPattern } from "@/lib/auth/security-token";
import { registerSchema, signInSchema } from "@/lib/auth/validators";
import { createDefaultRestaurantSubscription } from "@/lib/default-plan";
import { toLatinDigits } from "@/lib/mobile-phone";
import { prisma } from "@/lib/prisma";
import { clientIpFromHeaders } from "@/lib/rate-limit";
import { createUniqueSlug } from "@/lib/slug";

export type AuthActionState = {
  success: boolean;
  message: string;
  error?: string;
  errorCode?: string;
  passkey?: PasskeyOptions;
  showEnrollment?: boolean;
  pendingRegistration?: boolean;
};

const registrationCookie = "mizino-registration";
const registrationLifetimeMs = 10 * 60_000;

function failed(message: string, errorCode: string): AuthActionState {
  return { success: false, message, error: message, errorCode };
}

function invalidCredentials() {
  return failed("ایمیل یا رمز عبور اشتباه است، یا به‌تازگی چند تلاش انجام شده است. کمی بعد دوباره امتحان کنید.", "INVALID_CREDENTIALS");
}

async function uniqueRestaurantSlug(tx: Prisma.TransactionClient, name: string) {
  return createUniqueSlug(name, async (slug) => Boolean(await tx.restaurantPublicSlug.findUnique({ where: { slug }, select: { slug: true } })), "restaurant");
}

export async function authenticate(_previousState: AuthActionState, formData: FormData): Promise<AuthActionState> {
  const result = signInSchema.safeParse(Object.fromEntries(formData));
  if (!result.success) return failed("ایمیل و رمز عبور معتبر وارد کنید.", "INVALID_INPUT");

  try {
    const email = result.data.email.toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, role: true, isActive: true, passwordHash: true, sessionVersion: true },
    });
    if (user?.role === "SUPER_ADMIN") {
      if (!await allowPasswordAttempt(email, await headers()) || !user.isActive || !user.passwordHash ||
          !await compare(result.data.password, user.passwordHash)) return invalidCredentials();
      const submittedCode = formData.get("enrollmentCode");
      const enrollmentCode = typeof submittedCode === "string" ? submittedCode.trim() : undefined;
      const passkey = await prepareAdminPasskey(user, { enrollmentCode });
      if (!passkey) return {
        ...failed("کد یک‌بارمصرف راه‌اندازی Passkey را وارد کنید.", "ADMIN_ENROLLMENT_REQUIRED"),
        showEnrollment: true,
      };
      return { success: true, message: "", passkey };
    }

    const preferredRestaurantSlug = (await cookies()).get("mizino-active-restaurant-slug")?.value;
    const redirectTo = user ? await getUserLandingPath(user.id, user.role, preferredRestaurantSlug) : "/dashboard";
    await signIn("credentials", { ...result.data, preferredRestaurantSlug, redirectTo });
  } catch (error) {
    if (error instanceof AuthError) return invalidCredentials();
    if (error && typeof error === "object" && "digest" in error && String(error.digest).startsWith("NEXT_REDIRECT")) throw error;
    console.error("[authenticate] Sign-in service failed.");
    return failed("ورود در حال حاضر انجام نشد. کمی بعد دوباره امتحان کنید.", "UNEXPECTED_ERROR");
  }
  return { success: true, message: "ورود با موفقیت انجام شد." };
}

export async function completeAdminSignIn(response: RegistrationResponseJSON | AuthenticationResponseJSON) {
  try {
    const completed = await finishAdminPasskey(response);
    if (!completed?.ticket) return false;
    await signIn("admin-passkey", { ticket: completed.ticket, redirect: false, redirectTo: "/admin" });
    return true;
  } catch {
    return false;
  }
}

const pendingRegistration: AuthActionState = {
  success: true,
  pendingRegistration: true,
  message: "اگر این ایمیل برای ثبت‌نام قابل استفاده باشد، کد تأیید به آن ارسال می‌شود.",
};

function emailCodeDigest(token: string, code: string) {
  return createHmac("sha256", token).update("servila:registration:" + code).digest("hex");
}

export async function hasPendingRegistration() {
  return opaqueTokenPattern.test((await cookies()).get(registrationCookie)?.value ?? "");
}

export async function cancelPendingRegistration() {
  const jar = await cookies();
  const token = jar.get(registrationCookie)?.value;
  jar.delete(registrationCookie); jar.delete("servila-entry");
  if (token && opaqueTokenPattern.test(token)) {
    await prisma.registrationChallenge.deleteMany({ where: { tokenHash: hashOpaqueToken(token) } });
  }
}

export async function register(_previousState: AuthActionState, formData: FormData): Promise<AuthActionState> {
  const result = registerSchema.safeParse(Object.fromEntries(formData));
  if (!result.success) return failed("فیلدهای فرم را بررسی کنید. برای رمزهای طولانی، تعداد بایت‌ها محدود است.", "INVALID_INPUT");

  const sendMail = registrationMailer();
  if (!sendMail) return failed("ارسال ایمیل ثبت‌نام موقتاً در دسترس نیست.", "REGISTRATION_UNAVAILABLE");

  const email = result.data.email.toLowerCase();
  const ip = clientIpFromHeaders(await headers());
  try {
    const allowed = ip === "unknown" || await claimSecurityAttempt({ scope: "registration-network", identifier: ip, limit: 15, windowMs: 3_600_000 });
    if (!allowed || !await claimSecurityAttempt({ scope: "registration-email", identifier: email, limit: 3, windowMs: 3_600_000 })) {
      return failed("تعداد تلاش‌های ثبت‌نام زیاد است. کمی بعد دوباره امتحان کنید.", "RATE_LIMITED");
    }
    const jar = await cookies();
    const previous = jar.get(registrationCookie)?.value;
    if (previous && opaqueTokenPattern.test(previous)) {
      await prisma.registrationChallenge.deleteMany({ where: { tokenHash: hashOpaqueToken(previous) } });
      jar.delete(registrationCookie); jar.delete("servila-entry");
    }
    const token = newOpaqueToken();
    const expiresAt = new Date(Date.now() + registrationLifetimeMs);
    jar.set("servila-entry",registrationChannel(formData.get("source")),{httpOnly:true,sameSite:"strict",secure:process.env.NODE_ENV==="production",expires:expiresAt,path:"/"});
    jar.set(registrationCookie, token, {
      expires: expiresAt, httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/",
    });
    if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) return pendingRegistration;

    const code = randomInt(0, 100_000_000).toString().padStart(8, "0");
    const tokenHash = hashOpaqueToken(token);
    await prisma.registrationChallenge.create({ data: {
      tokenHash, expiresAt, email, name: result.data.name, restaurantName: result.data.restaurantName,
      passwordHash: await hash(result.data.password, 12), codeHash: emailCodeDigest(token, code),
    } });
    try {
      await sendMail(email, code);
    } catch {
      await prisma.registrationChallenge.deleteMany({ where: { tokenHash } });
      console.error("[registration-email] Could not deliver verification code.");
      return pendingRegistration;
    }
    return pendingRegistration;
  } catch {
    console.error("[register] Registration service failed.");
    return failed("ثبت‌نام موقتاً در دسترس نیست.", "REGISTRATION_UNAVAILABLE");
  }
}

export async function verifyRegistration(_previousState: AuthActionState, formData: FormData): Promise<AuthActionState> {
  const input = formData.get("code");
  const code = typeof input === "string" ? toLatinDigits(input.trim()) : "";
  const invalidCode = failed("کد معتبر نیست یا اعتبار آن تمام شده است. کد را بررسی کنید یا دوباره ثبت‌نام را شروع کنید.", "INVALID_CODE");
  if (!/^\d{8}$/.test(code)) return invalidCode;

  const jar = await cookies();
  const token = jar.get(registrationCookie)?.value;
  if (!token || !opaqueTokenPattern.test(token)) return invalidCode;
  const tokenHash = hashOpaqueToken(token);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const reserved = await tx.registrationChallenge.updateMany({
        where: { tokenHash, attempts: { lt: 5 }, expiresAt: { gt: new Date() } },
        data: { attempts: { increment: 1 } },
      });
      if (!reserved.count) return false;
      const pending = await tx.registrationChallenge.findUniqueOrThrow({ where: { tokenHash } });
      if (!matchingDigests(pending.codeHash, emailCodeDigest(token, code))) return false;
      if (await tx.user.findUnique({ where: { email: pending.email }, select: { id: true } })) {
        await tx.registrationChallenge.delete({ where: { tokenHash } });
        return true;
      }

      const restaurant = await tx.restaurant.create({ data: {
        name: pending.restaurantName, slug: await uniqueRestaurantSlug(tx, pending.restaurantName),
        themeSetting: { create: {} }, categories: { create: { name: "Featured", slug: "featured", sortOrder: 1 } },
      } });
      const user = await tx.user.create({ data: {
        email: pending.email, emailVerified: new Date(), name: pending.name, passwordHash: pending.passwordHash,
        restaurantUsers: { create: { role: "RESTAURANT_OWNER", restaurantId: restaurant.id } },
      } });
      await createDefaultRestaurantSubscription(tx, restaurant.id, "signup");
      await tx.auditLog.create({ data: {
        actorUserId: user.id, action: "restaurant.created", entityType: "Restaurant", entityId: restaurant.id,
        restaurantId: restaurant.id, metadata: { source: "registration", channel:registrationChannel(jar.get("servila-entry")?.value), slug: restaurant.slug },
      } });
      await tx.notification.create({ data: {
        roleTarget: "SUPER_ADMIN", title: "New restaurant created",
        message: restaurant.name + " was created from registration.", type: "SUCCESS",
      } });
      await tx.registrationChallenge.delete({ where: { tokenHash } });
      return true;
    });

    if (!created) return invalidCode;
    jar.delete(registrationCookie); jar.delete("servila-entry");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return failed("ثبت‌نام هم‌زمان دیگری انجام شد. دوباره کد را وارد کنید.", "REGISTRATION_RETRY");
    }
    console.error("[verify-registration] Verification service failed.");
    return failed("تأیید ایمیل در حال حاضر ممکن نیست. دوباره تلاش کنید.", "REGISTRATION_UNAVAILABLE");
  }
  redirect("/sign-in?signup=verified");
}
