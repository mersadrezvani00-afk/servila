import type { OrderStatus } from "@prisma/client";
import { z } from "zod";

export const quantityChangeInput = z.object({
  requestId: z.uuid(),
  quantities: z.array(z.object({ itemId: z.cuid(), quantity: z.number().int().min(0).max(99) }).strict()).min(1).max(50),
}).strict().refine(({ quantities }) => new Set(quantities.map(row => row.itemId)).size === quantities.length);
export type QuantityChangeInput = z.infer<typeof quantityChangeInput>;

export function canRequestQuantityChange(order: { status: OrderStatus; currency: string | null; discountInCents: number }) {
  return (order.status === "NEW" || order.status === "PLACED") && Boolean(order.currency) && order.discountInCents === 0;
}

export const requestedLine = z.object({ itemId: z.cuid(), name: z.string(), before: z.number(), quantity: z.number() });
export const requestedLines = z.array(requestedLine);

export function preparationEstimate(items: { preparationMinutes: number | null }[]) {
  if (!items.length || items.some(item => item.preparationMinutes === null)) return null;
  return Math.max(...items.map(item => item.preparationMinutes ?? 0));
}
