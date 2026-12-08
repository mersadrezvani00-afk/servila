import Link from "next/link";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { requireStaffFeatureAccess } from "@/lib/staff-permissions";
import { PriceCommandEditor } from "./price-command-editor";

export default async function PriceCommandPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurant } = await requireStaffFeatureAccess((await params).restaurantSlug, "menu");
  return <FeatureGate feature="menuSettings" restaurantId={restaurant.id} restaurantSlug={restaurant.slug}>
    <div className="max-w-3xl space-y-5">
      <Link className="text-sm text-primary underline" href={`/dashboard/${restaurant.slug}/menu`}>بازگشت به منو</Link>
      <h1 className="text-2xl font-bold">تغییر قیمت با فرمان صوتی یا متنی</h1>
      <PriceCommandEditor slug={restaurant.slug} />
    </div>
  </FeatureGate>;
}
