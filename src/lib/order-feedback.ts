import type { OrderFulfillmentType, OrderStatus } from "@prisma/client";
import { z } from "zod";

export const servedOrderStatuses: readonly OrderStatus[] = ["SERVED", "COMPLETED"];
export const deliveredOrderStatuses: readonly OrderStatus[] = ["READY", ...servedOrderStatuses];

export function hasOrderHandoff(order: {
  status: OrderStatus;
  fulfillmentType: OrderFulfillmentType | null;
  deliveryStatus: string | null;
}) {
  if (order.fulfillmentType === "DELIVERY") {
    return order.deliveryStatus === "DELIVERED" && deliveredOrderStatuses.includes(order.status);
  }
  return servedOrderStatuses.includes(order.status);
}

type OrderedFood = { id: string; menuItemId: string | null; itemNameSnapshot: string };

export function distinctFeedbackFoods(items: readonly OrderedFood[]) {
  const foods = new Map<string, OrderedFood>();
  for (const item of items) {
    const key = item.menuItemId ? `id:${item.menuItemId}` : `name:${item.itemNameSnapshot}`;
    const previous = foods.get(key);
    if (!previous || item.id < previous.id) foods.set(key, item);
  }
  return [...foods.values()];
}

const rating = z.number().int().min(1).max(5);
export const orderFeedbackInput = z.object({
  token: z.string().max(100).default(""),
  serviceRating: rating.optional(),
  foods: z.array(z.object({ itemId: z.string().cuid(), rating }).strict()).max(50).default([]),
  comment: z.string().trim().min(1).max(400).optional(),
  allowPublication: z.boolean().optional(),
}).strict()
  .refine(input => input.serviceRating !== undefined || input.foods.length > 0 || Boolean(input.comment))
  .refine(input => !input.allowPublication || Boolean(input.comment));

export type OrderFeedbackInput = z.output<typeof orderFeedbackInput>;
