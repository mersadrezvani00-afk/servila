"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { decideOrderQuantityChange } from "@/lib/order-changes";
import { addOrderMessage, markGuestMessagesRead, type OrderMessageInput } from "@/lib/order-conversation";
import { assertStaffPermission } from "@/lib/staff-permissions";
import { requireConversationAccess } from "./access";

export async function sendStaffMessage(slug: string, orderId: string, message: OrderMessageInput) {
  const { restaurant } = await requireConversationAccess(slug);
  try {
    await addOrderMessage(restaurant.id, orderId, "STAFF", message);
  } catch (error) {
    if (error instanceof AppError) return { error: error.message };
    throw error;
  }
  revalidatePath(`/dashboard/${restaurant.slug}/orders/${orderId}/conversation`);
  return {};
}

export async function acknowledgeGuestMessages(slug: string, orderId: string, ids: string[]) {
  const { restaurant } = await requireConversationAccess(slug);
  const messages = z.array(z.cuid()).max(100).parse(ids);
  await markGuestMessagesRead(restaurant.id, orderId, messages);
  revalidatePath(`/dashboard/${restaurant.slug}/orders`);
  revalidatePath(`/dashboard/${restaurant.slug}/orders/${orderId}/conversation`);
}

export async function reviewQuantityChange(slug: string, orderId: string, id: string, form: FormData) {
  const access = await requireConversationAccess(slug);
  const decision = z.object({ id: z.uuid(), decision: z.enum(["apply", "decline"]), note: z.string().trim().max(250) })
    .safeParse({ id, decision: form.get("decision"), note: String(form.get("note") ?? "") });
  if (!decision.success) return { success: false, message: "درخواست یا یادداشت معتبر نیست." };
  try {
    const { status } = await decideOrderQuantityChange(access.restaurant.id, orderId, decision.data.id, access.user.id,
      decision.data.decision === "apply", decision.data.note, tx => assertStaffPermission(access, "editOrders", tx));
    revalidatePath(`/dashboard/${access.restaurant.slug}/orders`);
    revalidatePath(`/dashboard/${access.restaurant.slug}/orders/${orderId}/conversation`);
    return { success: true, message: status === "APPLIED" ? "سفارش و مبلغ جدید ذخیره شدند." : status === "REFUND_REVIEW" ? "برای پیگیری وجه به صندوق ارجاع شد." : "درخواست رد شد." };
  } catch (error) {
    if (error instanceof AppError) return { success: false, message: error.message };
    throw error;
  }
}
