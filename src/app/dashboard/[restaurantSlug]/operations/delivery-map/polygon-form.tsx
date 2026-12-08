"use client";

import { useState } from "react";
import { DeliveryMap } from "@/components/menu/delivery-map";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { GeoPoint } from "@/lib/delivery-geo";
import { saveDeliveryPolygon } from "./actions";

export function PolygonForm({ slug, zoneId, version, initial, priority }: { slug: string; zoneId: string; version: string; initial: GeoPoint[]; priority: number }) {
  const [points, setPoints] = useState(initial);
  const [open, setOpen] = useState(false);
  return <ActionForm action={saveDeliveryPolygon.bind(null, slug, zoneId, version)} className="space-y-3">
    <input type="hidden" name="polygon" value={JSON.stringify(points)} />
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-sm">اولویت در هم‌پوشانی<Input name="priority" type="number" min={0} max={100} required defaultValue={priority} /></label>
      <Button type="button" variant="outline" className="min-h-10" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "بستن نقشه" : "ویرایش مرز روی نقشه"}</Button>
    </div>
    <p className="text-sm text-muted-foreground">{points.length ? `${points.length.toLocaleString("fa-IR")} نقطهٔ مرزی` : "مرزی روی نقشه تعریف نشده است."}</p>
    {open ? <>
      <p className="text-sm">گوشه‌ها را به‌ترتیب دور محدوده انتخاب کنید. پیوند آخر به اول هنگام رسم نمایش داده می‌شود.</p>
      <DeliveryMap polygons={[points]} label="افزودن گوشهٔ محدوده" onChoose={point => setPoints(current => current.length >= 50 ? current : [...current, point])} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={!points.length} onClick={() => setPoints(points.slice(0, -1))}>حذف آخرین نقطه</Button>
        <Button type="button" variant="outline" disabled={!points.length} onClick={() => setPoints([])}>پاک‌کردن مرز</Button>
      </div>
    </> : null}
    <Button type="submit" disabled={points.length === 1 || points.length === 2}>ذخیرهٔ محدوده</Button>
  </ActionForm>;
}
