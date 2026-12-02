import { z } from "zod";
export const billSplitSchema = z.array(z.object({ label: z.string().trim().min(1).max(60), amountInCents: z.number().int().positive().max(2_147_483_647).optional(), items: z.array(z.object({ id: z.string().cuid(), quantity: z.number().int().min(1).max(99) }).strict()).max(50).optional() }).strict()).min(2).max(20);
export type BillSplit = z.infer<typeof billSplitSchema>;
export function priceBillParts(total: number, orderItems: { id: string; quantity: number; totalPriceInCents: number }[], parts: BillSplit) {
  if (!Number.isSafeInteger(total) || total <= 0) throw new Error("مبلغ صورتحساب معتبر نیست.");
  const byItems = parts.every(part => part.items?.length && part.amountInCents === undefined);
  if (!byItems) {
    if (parts.some(part => part.items?.length || !part.amountInCents) || parts.reduce((sum, part) => sum + part.amountInCents!, 0) !== total) throw new Error("جمع سهم‌ها باید دقیقاً برابر مبلغ صورتحساب باشد.");
    return parts.map(part => ({ label: part.label, amountInCents: part.amountInCents!, itemAllocation: undefined }));
  }
  const consumed = new Map<string, number>();
  const weights = parts.map(part => part.items!.reduce((sum, entry) => {
    const item = orderItems.find(item => item.id === entry.id);
    if (!item || (consumed.get(entry.id) ?? 0) + entry.quantity > item.quantity) throw new Error("تعداد آیتم‌های تقسیم‌شده معتبر نیست.");
    consumed.set(entry.id, (consumed.get(entry.id) ?? 0) + entry.quantity);
    return sum + BigInt(item.totalPriceInCents) * BigInt(entry.quantity) / BigInt(item.quantity);
  }, BigInt(0)));
  if (orderItems.some(item => consumed.get(item.id) !== item.quantity)) throw new Error("همهٔ آیتم‌های صورتحساب باید فقط یک بار تقسیم شوند.");
  const sum = weights.reduce((sum, weight) => sum + weight, BigInt(0));
  if (!sum) throw new Error("صورتحساب رایگان قابل تقسیم نیست.");
  let remaining = total;
  const result = parts.map((part, index) => { const amount = index === parts.length - 1 ? remaining : Number(BigInt(total) * weights[index] / sum); remaining -= amount; return { label: part.label, amountInCents: amount, itemAllocation: part.items }; });
  if (result.some(part => part.amountInCents <= 0)) throw new Error("هر سهم باید مبلغ مثبت داشته باشد.");
  return result;
}
