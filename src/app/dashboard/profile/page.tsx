import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { verifyProfile } from "./email-actions";
import { ProfileContent } from "@/components/profile/profile-content";
import { formatDisplayLabel } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/tenant";

export default async function DashboardProfilePage() {
  const sessionUser = await requireUser();
  const user = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: {
      email: true,
      emailVerified: true,
      name: true,
      role: true,
      restaurantUsers: {
        where: { isActive: true, restaurant: { status: "ACTIVE" } },
        orderBy: { createdAt: "asc" },
        select: {
          role: true,
          restaurant: { select: { name: true } },
        },
      },
    },
  });

  if (!user) return null;

  return (
    <>
      <ProfileContent
        access={user.restaurantUsers.map((membership) => ({
          restaurantName: membership.restaurant.name,
          roleLabel: formatDisplayLabel(membership.role),
        }))}
        email={user.email}
        name={user.name ?? "کاربر سرویلا"}
        roleLabel={formatDisplayLabel(user.role)}
      />
      {user.role === "USER" && !user.emailVerified && (
        <section className="mx-auto mt-6 grid max-w-3xl gap-4 rounded-xl border bg-card p-5">
          <h2 className="font-semibold">فعال‌سازی بازیابی رمز با ایمیل</h2>
          <p className="text-sm">
            اگر به <bdi>{user.email}</bdi> دسترسی دارید، کد تأیید را بگیرید و تا ۱۰ دقیقه در همین صفحه ثبت کنید.
          </p>
          <ActionForm action={verifyProfile}>
            <Button type="submit" variant="outline">
              ارسال کد تأیید
            </Button>
          </ActionForm>
          <ActionForm action={verifyProfile} className="flex flex-wrap gap-3">
            <Input
              aria-label="کد هشت‌رقمی تأیید"
              name="code"
              className="max-w-56"
              dir="ltr"
              autoComplete="one-time-code"
              required
              minLength={8}
              maxLength={8}
              inputMode="numeric"
            />
            <Button type="submit">تأیید ایمیل</Button>
          </ActionForm>
        </section>
      )}
    </>
  );
}
