import type { OrderStatus } from "@prisma/client";

export const LATE_ORDER_MINUTES = 30;
export const OPEN_KITCHEN_ORDER_STATUSES = ["NEW", "PLACED", "ACCEPTED", "PREPARING", "READY"] as const satisfies readonly OrderStatus[];

export const KDS_ORDER_STATUSES = [
  "DRAFT",
  "NEW",
  "PLACED",
  "ACCEPTED",
  "REJECTED",
  "PREPARING",
  "READY",
  "SERVED",
  "COMPLETED",
  "CANCELLED",
] as const;

export type KdsOrderStatus = (typeof KDS_ORDER_STATUSES)[number];

const transitions: Record<KdsOrderStatus, readonly KdsOrderStatus[]> = {
  DRAFT: ["NEW", "CANCELLED"],
  NEW: ["ACCEPTED", "REJECTED", "CANCELLED"],
  PLACED: ["ACCEPTED", "REJECTED", "CANCELLED"],
  ACCEPTED: ["PREPARING", "CANCELLED"],
  REJECTED: [],
  PREPARING: ["READY", "CANCELLED"],
  READY: ["COMPLETED", "CANCELLED"],
  SERVED: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
};

export function canTransitionOrderStatus(current: OrderStatus, next: KdsOrderStatus) {
  return current !== "AWAITING_PAYMENT" && (current === next || transitions[current].includes(next));
}

export function canCancelActiveOrder(status: OrderStatus) {
  return status !== "DRAFT" && status !== "CANCELLED" && canTransitionOrderStatus(status, "CANCELLED");
}

export function canVoidPosBill(status: OrderStatus) {
  return canCancelActiveOrder(status) || status === "SERVED";
}
