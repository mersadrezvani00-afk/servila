import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getDefaultRestaurantAccess } from "@/lib/auth-routing";
import { requireUser } from "@/lib/tenant";

export default async function DashboardPage() {
  const user = await requireUser();

  if (user.role === "SUPER_ADMIN") redirect("/admin");

  const cookieStore = await cookies();
  const access = await getDefaultRestaurantAccess(
    user.id,
    cookieStore.get("mizino-active-restaurant-slug")?.value,
  );

  if (access) {
    if (access.restaurantRole === "KITCHEN_STAFF") redirect("/kitchen");
    redirect(`/dashboard/${access.restaurantSlug}`);
  }

  return (
    <Card className="mx-auto max-w-xl">
      <CardHeader>
        <CardTitle>دسترسی رستوران یافت نشد</CardTitle>
        <CardDescription>
          هیچ رستوران فعالی به حساب شما اختصاص داده نشده است.
        </CardDescription>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        برای فعال‌سازی دسترسی با مدیر سیستم تماس بگیرید.
      </CardContent>
    </Card>
  );
}
