import "server-only";
import { z } from "zod";
import { deviceIdentity } from "./device-jobs";
import { channelOrder } from "./channel-order";
import { channelInput } from "./channel-import";
import { withPosCollectionTransaction } from "./pos-bills";
import { cancelOrderWithPayments } from "./order-cancellation";
import { createPosOrder } from "./restaurant-pos-actions";
import { operationError } from "./restaurant-operations";
import { publishScopedRealtimeEvent } from "./realtime";
import { revalidatePath } from "next/cache";

const schema = z.discriminatedUnion("op", [
  channelInput.extend({ op: z.literal("create"), csv: z.string().max(25000) }).strict(),
  z.object({ op: z.enum(["status", "cancel"]), orderId: z.cuid() }).strict(),
]);
const refused = () => operationError("دسترسی کانال یا وضعیت سفارش معتبر نیست.");
export async function channelExchange(token: string, raw: unknown) {
  const input = schema.parse(raw);
  const { device, order, changed } = await withPosCollectionTransaction(async (tx) => {
    const d = await deviceIdentity(tx, token);
    if (d.kind !== "CHANNEL") throw refused();
    if (input.op === "create") return { device: d };
    const restaurantId = d.restaurantId,
      orderId = input.orderId;
    const current = await tx.order.findFirst({
      where: { id: orderId, restaurantId, idempotencyPayloadHash: { startsWith: "channel:" + d.id + ":" } },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        payments: { where: { status: { in: ["SUCCEEDED", "REFUNDED"] } }, select: { id: true } },
      },
    });
    if (!current) throw refused();
    const summary = { orderId, orderNumber: current.orderNumber, status: current.status };
    if (input.op === "status" || current.status === "CANCELLED") return { device: d, order: summary };
    if (current.payments.length || !["NEW", "PLACED"].includes(current.status)) throw refused();
    await cancelOrderWithPayments(tx, {
      restaurantId,
      orderId,
      actorUserId: d.ownerId,
      status: "CANCELLED",
      posReason: "لغو از کانال " + d.id,
    });
    return { device: d, order: { ...summary, status: "CANCELLED" }, changed: true };
  });
  if (input.op === "create") {
    const link = await channelOrder(
      device.restaurantId,
      device.restaurant.slug,
      input.channel,
      input.reference,
      input.csv,
      device.id,
    );
    if (!link) throw refused();
    const result = await createPosOrder(
      link.form,
      {
        restaurant: device.restaurant,
        user: { id: device.ownerId, role: "USER" },
        role: "RESTAURANT_OWNER",
        isSuperAdmin: false,
      },
      undefined,
      link.fingerprint,
      token,
    );
    if (!result.success || !result.data) throw refused();
    return { orderId: result.data.orderId, orderNumber: result.data.orderNumber };
  }
  if (changed) {
    revalidatePath("/dashboard/" + device.restaurant.slug + "/orders");
    await publishScopedRealtimeEvent({
      entity: "order",
      type: "order.status_changed",
      restaurantId: device.restaurantId,
      entityId: input.orderId,
      timestamp: new Date(),
      payload: { orderId: input.orderId, status: "CANCELLED" },
    }).catch(() => {});
  }
  return order;
}
