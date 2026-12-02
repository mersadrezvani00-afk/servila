"use server";

import { compare, hash } from "bcryptjs";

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
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash },
      select: { id: true },
    });

    return {
      success: true,
      message: "رمز عبور با موفقیت تغییر کرد.",
    };
  } catch (error) {
    console.error("[change-current-user-password]", error);
    return {
      success: false,
      message: "خطایی غیرمنتظره رخ داد. دوباره تلاش کنید.",
    };
  }
}
