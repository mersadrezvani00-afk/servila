export function buildPublicOrderPath(restaurantSlug: string, tableToken?: string | null) {
  return `/m/${encodeURIComponent(restaurantSlug)}/${encodeURIComponent(tableToken || "main")}`;
}

export function buildPublicOrderUrl(origin: string, restaurantSlug: string, tableToken?: string | null) {
  return new URL(buildPublicOrderPath(restaurantSlug, tableToken), origin).toString();
}
