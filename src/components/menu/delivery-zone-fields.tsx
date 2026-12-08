"use client";
import { useState, type CSSProperties } from "react";
import type { RestaurantOperations } from "@/lib/restaurant-operation-options";
import { deliveryZoneAt, type GeoPoint } from "@/lib/delivery-geo";
import { menuCopy, menuMoney } from "@/lib/guest-menu-copy";
import { menuLanguages, type MenuLanguage } from "@/lib/menu-translations";
import { Button } from "@/components/ui/button";
import { DeliveryMap } from "./delivery-map";
export function DeliveryZoneFields({ zones, zoneId, postalCode, point, onZoneChange, onPostalChange, onPointChange, currency, fieldStyle, language = "fa" }: {
  zones: RestaurantOperations["deliveryZones"]; zoneId: string; postalCode: string; point?: GeoPoint;
  onZoneChange: (value: string) => void; onPostalChange: (value: string) => void; onPointChange?: (point: GeoPoint) => void;
  currency: string; fieldStyle?: CSSProperties; language?: MenuLanguage;
}) {
  const [mapOpen, setMapOpen] = useState(false);
  const polygons = zones.flatMap(zone => zone.enabled && zone.polygon ? [zone.polygon] : []);
  const geo = polygons.length > 0;
  const zone = !geo ? zones.find(zone => zone.id === zoneId && zone.enabled) : point ? deliveryZoneAt(zones, point, zoneId) : undefined;
  const copy = (text: string) => menuCopy(language, text);
  const money = (amount: number) => menuMoney(amount, currency, language, "fa-IR");
  if (!zones.length) return <p className="text-xs leading-6 opacity-75">{copy("رستوران هنوز هزینهٔ محدوده‌ای تعریف نکرده؛ هزینهٔ ارسال جداگانه باید با رستوران هماهنگ شود.")}</p>;
  return <div className="my-3 space-y-3">
    {geo ? <>
      <input type="hidden" name="deliveryZoneId" value={zone?.id ?? ""} />
      <input type="hidden" name="deliveryPoint" value={point ? JSON.stringify(point) : ""} />
      <Button type="button" variant="outline" className="min-h-11" aria-expanded={mapOpen} onClick={() => setMapOpen(!mapOpen)}>{copy(mapOpen ? "بستن نقشهٔ ارسال" : "انتخاب نقطهٔ تحویل روی نقشه")}</Button>
      {mapOpen ? <DeliveryMap label={copy("انتخاب نقطهٔ تحویل روی نقشه")} point={point} polygons={polygons} onChoose={onPointChange ?? (() => {})} /> : null}
      {zone ? <p className="text-sm">{zone.name}</p> : null}
    </> : <label className="block space-y-2 text-sm"><span>{copy("محدودهٔ ارسال")} *</span><select aria-label={copy("محدودهٔ ارسال")} className="min-h-11 w-full rounded-lg border bg-background px-3 text-sm" style={fieldStyle} name="deliveryZoneId" required value={zoneId} onChange={event => onZoneChange(event.target.value)}><option value="">{copy("انتخاب محدوده")}</option>{zones.filter(zone => zone.enabled).map(zone => <option key={zone.id} value={zone.id}>{zone.name} — {money(zone.feeInCents)}</option>)}</select></label>}
    {zone?.postalPrefixes.length ? <label className="block space-y-2 text-sm"><span>{copy("کد پستی ۱۰ رقمی")} *</span><input aria-label={language === "fa" ? "کد پستی تحویل" : copy("کد پستی ۱۰ رقمی")} className="min-h-11 w-full rounded-lg border bg-background px-3 text-sm" style={fieldStyle} name="deliveryPostalCode" dir="ltr" inputMode="numeric" pattern="[0-9]{10}" autoComplete="postal-code" required maxLength={10} value={postalCode} onChange={event => onPostalChange(event.target.value.replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[^0-9]/g, ""))} /></label> : null}
    {zone ? <p className="text-xs leading-6 opacity-75">{copy("هزینهٔ ارسال")} {money(zone.feeInCents)} · {copy("حداقل خرید پس از تخفیف")} {money(zone.minOrderInCents)} · {copy("زمان تقریبی دریافت")} {zone.etaMinutes.toLocaleString(menuLanguages[language].locale)} {copy("دقیقه (زمان قطعی نیست)")}</p> : <p className="text-xs leading-6 opacity-75">{copy("فقط محدوده‌های فعال قابل ارسال‌اند.")}</p>}
  </div>;
}
