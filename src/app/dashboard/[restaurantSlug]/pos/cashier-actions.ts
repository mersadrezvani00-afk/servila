"use server";
import { z } from "zod";
import { signIn } from "@/auth";
import { prisma } from "@/lib/prisma";
import { requireKitchenAccess } from "@/lib/tenant";
import { claimSecurityAttempt } from "@/lib/auth/security-throttle";
import type { ActionResult } from "@/lib/action-result";
export async function switchCashier(form: FormData): Promise<ActionResult> {
  const data = z.object({ slug: z.string().min(1).max(80), email: z.string().trim().email().max(200), password: z.string().min(8).max(128) }).safeParse({ slug: form.get("restaurantSlug"), email: form.get("email"), password: form.get("password") });
  if (!data.success) return { success: false, message: "ایمیل و رمز همکار را کامل وارد کنید." };
  const access = await requireKitchenAccess(data.data.slug);
  try {
    const allowed = await claimSecurityAttempt({ scope: "pos-cashier-switch", identifier: access.user.id, limit: 12, windowMs: 15 * 60_000 });
    if (!allowed) return { success: false, message: "تعداد تلاش زیاد است؛ بعداً دوباره تلاش کنید." };
    const member = await prisma.restaurantUser.findFirst({ where: { restaurantId: access.restaurant.id, isActive: true, role: { in: ["STAFF", "RESTAURANT_OWNER"] }, user: { email: data.data.email.toLowerCase(), isActive: true, role: "USER" } }, select: { userId: true } });
    if (!member) return { success: false, message: "ورود همکار به این رستوران تأیید نشد." };
    await prisma.auditLog.create({ data: { restaurantId: access.restaurant.id, actorUserId: access.user.id, action: "pos.cashier_switch_requested", entityType: "User", entityId: member.userId } });
    await signIn("credentials", { email: data.data.email, password: data.data.password, preferredRestaurantSlug: access.restaurant.slug, redirect: false });
    try { await prisma.auditLog.create({ data: { restaurantId: access.restaurant.id, actorUserId: member.userId, action: "pos.cashier_switched", entityType: "User", entityId: member.userId, metadata: { previousUserId: access.user.id } } }); } catch { /* Do not misreport an already-issued authentication cookie as a failed login. */ }
    return { success: true, message: "صندوق‌دار تغییر کرد." };
  } catch { return { success: false, message: "ورود همکار انجام نشد؛ اطلاعات را بررسی و دوباره تلاش کنید." }; }
}
