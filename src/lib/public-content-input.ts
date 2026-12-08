export function isRestaurantImage(url: string, restaurantId: string) {
  const prefix = `/uploads/images/${restaurantId}/`;
  return url.startsWith(prefix) && /^[a-f0-9-]{36}\.webp$/i.test(url.slice(prefix.length));
}

export function isHttpsLink(value: string) {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password;
}
