import { z } from "zod";
import { normalizeTimeZone } from "./timezone";
export const INVENTORY_UNITS = { UNIT: "عدد", KG: "کیلوگرم", LITER: "لیتر" } as const;
export const quantityMilliSchema = z.number().int().positive().max(2_147_483_647);
const entry = z.object({ resourceId: z.string().cuid(), quantityMilli: quantityMilliSchema }).strict();
export const inventoryRecipeSchema = z.object({ base: z.array(entry).max(20), options: z.array(z.object({ optionId: z.string().uuid(), entries: z.array(entry).min(1).max(20) }).strict()).max(160) }).strict().superRefine((recipe, context) => {
  const lists = [recipe.base, ...recipe.options.map(option => option.entries)];
  if (lists.some(list => new Set(list.map(entry => entry.resourceId)).size !== list.length) || new Set(recipe.options.map(option => option.optionId)).size !== recipe.options.length) context.addIssue({ code: "custom", message: "منبع یا گزینهٔ تکراری در دستور مصرف مجاز نیست." });
});
export type InventoryRecipe = z.infer<typeof inventoryRecipeSchema>;
export function readInventoryRecipe(value: unknown): InventoryRecipe { return value == null ? { base: [], options: [] } : inventoryRecipeSchema.parse(value); }
export function parseInventoryQuantity(value: string): number | null {
  const text = value.trim().replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[,٬\s]/g, "").replace("٫", ".");
  if (!/^\d+(?:\.\d{1,3})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split("."); const result = BigInt(whole) * BigInt(1000) + BigInt(fraction.padEnd(3, "0"));
  return result > BigInt(2_147_483_647) ? null : Number(result);
}
export function inventoryDay(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: normalizeTimeZone(timeZone), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  return ["year", "month", "day"].map(type => parts.find(part => part.type === type)!.value).join("-");
}
export function inventoryUsage(recipe: InventoryRecipe, selected: string[], quantity: number) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new Error("تعداد سفارش معتبر نیست.");
  const entries = [...recipe.base, ...recipe.options.filter(option => selected.includes(option.optionId)).flatMap(option => option.entries)];
  const total = new Map<string, number>();
  for (const entry of entries) { const amount = (total.get(entry.resourceId) ?? 0) + entry.quantityMilli * quantity; if (!Number.isSafeInteger(amount) || amount > 2_147_483_647) throw new Error("مقدار مصرف از سقف مجاز بیشتر است."); total.set(entry.resourceId, amount); }
  return total;
}
