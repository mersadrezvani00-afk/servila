import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner } from "@/lib/tenant";
import { saveWalletPurchases } from "./actions";

export default async function WalletSettingsPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurant } = await requireRestaurantOwner((await params).restaurantSlug);
  const settings = await prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { walletPurchasesEnabled: true, customerAccountEnabled: true } });
  return <div className="max-w-xl space-y-5">
    <h1 className="text-2xl font-bold">کیف پول و کارت هدیه</h1>
    <ActionForm action={saveWalletPurchases.bind(null, restaurant.slug)} className="space-y-4 rounded-xl border bg-card p-5">
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={settings.walletPurchasesEnabled} />فعال‌کردن شارژ و فروش کارت هدیه</label>
      <p className="text-sm leading-6 text-muted-foreground">خرید اعتبار به حساب مشتری و درگاه فعال نیاز دارد. در زمان توقف فروش، مشتری همچنان می‌تواند اعتبار قبلی را مصرف کند.</p>
      <Button type="submit">ذخیرهٔ تنظیمات</Button>
    </ActionForm>
  </div>;
}
