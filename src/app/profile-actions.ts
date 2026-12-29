"use server";

import { compare, hash } from "bcryptjs";

import { signOut } from "@/auth";
import { changePasswordSchema, type ProfileActionState } from "@/lib/profile";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/tenant";

export async function changeCurrentUserPassword(
  _previousState: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  try {
    const sessionUser = await requireUser();
    const parsed = changePasswordSchema.safeParse({
      currentPassword: formData.get("currentPassword"),
      newPassword: formData.get("newPassword"),
      confirmPassword: formData.get("confirmPassword"),
    });

    if (!parsed.success) {
      return {
        success: false,
        message: "فیلدهای رمز عبور را بررسی کنید.",
      };
    }

    const user = await prisma.user.findUnique({
      where: { id: sessionUser.id },
      select: { id: true, passwordHash: true },
    });

    if (!user?.passwordHash) {
      return {
        success: false,
        message: "امکان تغییر رمز عبور برای این حساب وجود ندارد.",
      };
    }

    const currentPasswordMatches = await compare(
      parsed.data.currentPassword,
      user.passwordHash,
    );
    if (!currentPasswordMatches) {
      return {
        success: false,
        message: "رمز عبور فعلی صحیح نیست.",
      };
    }

    const passwordHash = await hash(parsed.data.newPassword, 12);
    const updated = await prisma.user.updateMany({
      where: { id: user.id, passwordHash: user.passwordHash, sessionVersion: sessionUser.sessionVersion, isActive: true },
      data: { passwordHash, resetTokenHash: null, resetExpiresAt: null, resetRequestedAt: null, sessionVersion: { increment: 1 } },
    });
    if (!updated.count) return { success: false, message: "نشست یا رمز عبور تغییر کرده است. دوباره وارد شوید." };
  } catch (error) {
    console.error("[change-current-user-password]", error);
    return {
      success: false,
      message: "خطایی غیرمنتظره رخ داد. دوباره تلاش کنید.",
    };
  }
  await signOut({ redirectTo: "/sign-in" });
  return { success: true, message: "رمز عبور با موفقیت تغییر کرد." };
}

export async function signOutEverywhere() {
  const user = await requireUser();
  await prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: { id: user.id, isActive: true, sessionVersion: user.sessionVersion },
      data: { sessionVersion: { increment: 1 } },
    });
    if (!updated.count) return;
    await tx.adminLoginSession.deleteMany({ where: { userId: user.id } });
    await tx.auditLog.create({ data: { actorUserId: user.id, action: "auth.signed_out_everywhere", entityType: "User", entityId: user.id } });
  });
  await signOut({ redirectTo: "/sign-in" });
}
