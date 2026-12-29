import { z } from "zod";
export const channels = { pos: "صندوق قبلی", market: "بازارگاه", other: "سفارش بیرونی" };
export const channelInput = z.object({
  channel: z.enum(["pos", "market", "other"]),
  reference: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,64}$/),
});
export function parseOrderFile(raw: string) {
  const lines = raw
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/);
  if (lines.shift()?.trim() !== "slug,quantity,unitPriceMinor" || lines.length < 1 || lines.length > 50) return null;
  const seen = new Set<string>();
  const cart = [];
  for (const row of lines) {
    const fields = row.split(",").map((s) => s.trim());
    const [slug, quantity, amount] = fields;
    if (
      fields.length !== 3 ||
      !slug ||
      slug.length > 160 ||
      /[\s"=]/.test(slug) ||
      seen.has(slug) ||
      !/^[1-9]\d?$/.test(quantity) ||
      !/^\d{1,10}$/.test(amount) ||
      Number(amount) > 2147483647
    )
      return null;
    seen.add(slug);
    cart.push({ slug, quantity: Number(quantity), expectedUnitPriceInCents: Number(amount) });
  }
  return cart.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
}
