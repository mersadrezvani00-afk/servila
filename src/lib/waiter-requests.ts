import { z } from "zod";
import type { RestaurantUserRole } from "@prisma/client";

export const WAITER_REQUEST_ACCESS_ROLES = [
  "RESTAURANT_OWNER",
  "STAFF",
  "KITCHEN_STAFF",
] as const satisfies readonly RestaurantUserRole[];

export const waiterRequestTypes = [
  "CALL_WAITER",
  "ADD_ORDER_HELP",
  "ISSUE",
  "PAYMENT_REQUEST",
] as const;

export const waiterRequestStatuses = ["NEW", "SEEN", "IN_PROGRESS", "DONE"] as const;

export const waiterRequestCreateSchema = z.object({
  tableId: z.string().cuid().optional(),
  tableCode: z.string().trim().min(1).max(80).optional(),
  tableToken: z.string().trim().min(20).max(80),
  tableSessionId: z.string().cuid(),
  type: z.enum(waiterRequestTypes).default("CALL_WAITER"),
  message: z.string().trim().max(400).optional(),
});

export const waiterRequestUpdateSchema = z.object({
  id: z.string().cuid(),
  status: z.enum(["SEEN", "IN_PROGRESS", "DONE"]),
});

export function formatWaiterRequestType(type: string) {
  const labels: Record<string, string> = {
    CALL_WAITER: "درخواست گارسون",
    ADD_ORDER_HELP: "کمک برای سفارش",
    ISSUE: "مشکل / ایراد",
    PAYMENT_REQUEST: "درخواست پرداخت",
  };

  return labels[type] ?? type;
}

export function formatWaiterRequestStatus(status: string) {
  const labels: Record<string, string> = {
    NEW: "جدید",
    SEEN: "دیده‌شده",
    IN_PROGRESS: "در حال پیگیری",
    DONE: "انجام‌شده",
  };

  return labels[status] ?? status;
}

export function waiterRequestPriority(type: string) {
  if (type === "PAYMENT_REQUEST") return 0;
  if (type === "ISSUE") return 1;
  if (type === "CALL_WAITER") return 2;
  return 3;
}
