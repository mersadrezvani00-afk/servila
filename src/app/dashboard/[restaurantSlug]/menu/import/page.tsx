import Link from "next/link";

import { FeatureGate } from "@/components/dashboard/feature-gate";
import { Button } from "@/components/ui/button";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { SectionHeading } from "../../_components/restaurant-ui";
import { MenuImportForm } from "./menu-import-form";

export default async function RestaurantMenuImportPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const access = await requireStaffFeatureAccess(restaurantSlug, "menu");
  return (
    <FeatureGate feature="menuSettings" restaurantId={access.restaurant.id} restaurantSlug={restaurantSlug}>
      <div className="space-y-6" dir="rtl">
        <SectionHeading title="ورود گروهی منو" description="ردیف‌های ایجاد و تغییر قیمت را پیش از ثبت بررسی کنید."
          action={<Button asChild variant="outline"><Link href={`/dashboard/${restaurantSlug}/menu`}>بازگشت به مدیریت منو</Link></Button>} />
        <MenuImportForm restaurantSlug={restaurantSlug} />
      </div>
    </FeatureGate>
  );
}
