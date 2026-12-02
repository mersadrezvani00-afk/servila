import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { getDefaultRestaurantAccess } from "@/lib/auth-routing";
import { requireUser } from "@/lib/tenant";

export default async function PaymentsRedirectPage() {
  const user = await requireUser();
  if (user.role === "SUPER_ADMIN") redirect("/admin/payments");

  const cookieStore = await cookies();
  const access = await getDefaultRestaurantAccess(
    user.id,
    cookieStore.get("mizino-active-restaurant-slug")?.value,
  );
  if (!access) redirect("/dashboard");

  redirect(`/dashboard/${access.restaurantSlug}/payments`);
}
