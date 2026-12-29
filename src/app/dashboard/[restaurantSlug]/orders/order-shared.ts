import { canCancelActiveOrder } from "@/lib/kitchen-order-status";
import type { ReceiptPayment } from "@/lib/order-payment-summary";
import type { TakeawayWindow } from "@/lib/takeaway-options";

export type DashboardOrderStatus =
  | "DRAFT"
  | "NEW"
  | "PLACED"
  | "ACCEPTED"
  | "REJECTED"
  | "PREPARING"
  | "READY"
  | "SERVED"
  | "COMPLETED"
  | "CANCELLED";

export type DashboardOrderItem = {
  id: string;
  quantity: number;
  unitPriceInCents: number;
  totalPriceInCents: number;
  itemNameSnapshot: string;
  menuItem?: { category: { id: string; name: string } } | null;
  itemNotes: string | null;
};

export type DashboardOrder = {
  id: string;
  orderNumber: number;
  unreadMessages?: number;
  needsChangeReview?: boolean;
  status: DashboardOrderStatus;
  customerName: string | null;
  customerPhone: string | null;
  fulfillmentType: "DINE_IN" | "TAKEAWAY" | "DELIVERY" | null;
  takeawaySlot?: TakeawayWindow | null;
  deliveryAddress: string | null;
  note: string | null;
  subtotalInCents: number;
  discountInCents?: number;
  taxInCents: number;
  serviceInCents: number;
  totalInCents: number;
  currency: string | null;
  createdAt: string | Date;
  updatedAt: string | Date;
  table: {
    id: string;
    name: string;
    code: string;
  } | null;
  items: DashboardOrderItem[];
  payments: ReceiptPayment[];
};

export type DashboardOrderRestaurant = {
  id: string;
  name: string;
  slug: string;
  currency: string;
  locale: string;
  timezone: string;
};

export type DashboardOrdersPayload = {
  restaurant: DashboardOrderRestaurant;
  orders: DashboardOrder[];
};

export const ORDER_ACTIVE_STATUSES = ["NEW", "PLACED", "ACCEPTED", "PREPARING", "READY"] as const;

export function isNewOrder(order: Pick<DashboardOrder, "status">) {
  return order.status === "NEW" || order.status === "PLACED";
}

export function canCancelFromManagement(status: DashboardOrderStatus) {
  return canCancelActiveOrder(status);
}
