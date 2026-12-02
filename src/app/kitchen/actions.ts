"use server";

import * as operations from "@/lib/restaurant-order-actions";

export async function updateOrderStatus(formData: FormData) {
  return operations.updateOrderStatus(formData);
}
