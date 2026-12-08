import { z } from "zod";

export const geoPointSchema = z.object({ lat: z.number().finite().min(-85).max(85), lng: z.number().finite().min(-180).max(180) }).strict();
export type GeoPoint = z.infer<typeof geoPointSchema>;

export function parseDeliveryPoint(value: string | undefined) {
  if (!value || value.length > 150) return undefined;
  try { return geoPointSchema.safeParse(JSON.parse(value)).data; } catch { return undefined; }
}

function cross(a: GeoPoint, b: GeoPoint, p: GeoPoint) {
  return (b.lng - a.lng) * (p.lat - a.lat) - (b.lat - a.lat) * (p.lng - a.lng);
}

function onEdge(a: GeoPoint, b: GeoPoint, p: GeoPoint) {
  const epsilon = 1e-10;
  return Math.abs(cross(a, b, p)) < epsilon &&
    p.lng >= Math.min(a.lng, b.lng) - epsilon && p.lng <= Math.max(a.lng, b.lng) + epsilon &&
    p.lat >= Math.min(a.lat, b.lat) - epsilon && p.lat <= Math.max(a.lat, b.lat) + epsilon;
}

export function insideDeliveryPolygon(point: GeoPoint, polygon: readonly GeoPoint[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if (onEdge(a, b, point)) return true;
    if ((a.lat > point.lat) !== (b.lat > point.lat) && point.lng < (b.lng - a.lng) * (point.lat - a.lat) / (b.lat - a.lat) + a.lng) inside = !inside;
  }
  return inside;
}

export const deliveryPolygonSchema = z.array(geoPointSchema).min(3).max(50).refine(points => {
  const latitudes = points.map(point => point.lat), longitudes = points.map(point => point.lng);
  if (new Set(points.map(point => `${point.lat}:${point.lng}`)).size !== points.length ||
      Math.max(...latitudes) - Math.min(...latitudes) > 5 || Math.max(...longitudes) - Math.min(...longitudes) > 5) return false;
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    area += cross(points[0], a, b);
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue;
      const c = points[j], d = points[(j + 1) % points.length];
      if (onEdge(a, b, c) || onEdge(a, b, d) || onEdge(c, d, a) || onEdge(c, d, b) ||
          (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0)) return false;
    }
  }
  return Math.abs(area) > 1e-10;
}, "ناحیه باید دست‌کم سه نقطهٔ مجزا و یک مرز بدون تقاطع داشته باشد.");

export function deliveryZoneAt<T extends { polygon?: GeoPoint[]; priority?: number; id: string; enabled: boolean; postalPrefixes: string[] }>(
  zones: readonly T[], point: GeoPoint | undefined, zoneId: string | undefined,
) {
  const available = zones.filter(zone => zone.enabled);
  const mapped = available.filter(zone => zone.polygon?.length);
  if (!mapped.length) return available.find(zone => zone.id === zoneId);
  if (!point) throw new Error("نقطهٔ تحویل را روی نقشه انتخاب کنید.");
  return mapped.filter(zone => insideDeliveryPolygon(point, zone.polygon!))
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.id.localeCompare(b.id))[0];
}
