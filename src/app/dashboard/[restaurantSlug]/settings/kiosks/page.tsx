import type { RestaurantKiosk } from "@prisma/client";
import Link from "next/link";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { prisma } from "@/lib/prisma";
import { kioskPath } from "@/lib/restaurant-kiosk";
import { requireRestaurantOwner } from "@/lib/tenant";
import { saveKiosk } from "./actions";

export default async function KioskSettingsPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurant } = await requireRestaurantOwner((await params).restaurantSlug);
  const devices = await prisma.restaurantKiosk.findMany({ where: { restaurantId: restaurant.id }, orderBy: { name: "asc" } });
  return <div className="max-w-3xl space-y-5">
    <h1 className="text-2xl font-bold">کیوسک‌های سفارش</h1>
    <p className="text-sm text-muted-foreground">پیوند هر دستگاه را روی مرورگر کیوسک باز کنید. پرداخت آنلاین به درگاه فعال مجموعه نیاز دارد.</p>
    {devices.map(device => <section key={device.id} className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">{device.name}</h2>
      {device.enabled ? <Link className="inline-flex min-h-11 items-center text-primary underline" href={kioskPath(restaurant.slug, device.id)} target="_blank" rel="noreferrer">باز کردن دستگاه</Link> : null}
      <DeviceForm slug={restaurant.slug} device={device} />
    </section>)}
    {devices.length < 30 ? <section key={devices.length} className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="text-lg font-semibold">دستگاه تازه</h2>
      <DeviceForm slug={restaurant.slug} />
    </section> : null}
  </div>;
}

function DeviceForm({ slug, device }: { slug: string; device?: RestaurantKiosk }) {
  return <ActionForm action={saveKiosk.bind(null, slug, device?.id ?? null)} className="space-y-3">
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">نام دستگاه<Input name="name" required maxLength={60} defaultValue={device?.name} /></label>
      <label className="grid gap-1 text-sm">انقضای بی‌استفادگی به ثانیه<Input type="number" name="idleSeconds" required min={45} max={600} defaultValue={device?.idleSeconds ?? 120} /></label>
    </div>
    <fieldset className="flex flex-wrap gap-4 text-sm">
      <legend className="mb-2">روش‌های پرداخت</legend>
      <label className="flex items-center gap-2"><input type="checkbox" name="allowCash" defaultChecked={device?.allowCash ?? true} />در صندوق</label>
      <label className="flex items-center gap-2"><input type="checkbox" name="allowOnline" defaultChecked={device?.allowOnline} />آنلاین</label>
    </fieldset>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={device?.enabled ?? true} />دستگاه فعال</label>
    <Button type="submit">{device ? "ذخیرهٔ دستگاه" : "افزودن دستگاه"}</Button>
  </ActionForm>;
}
