import Link from "next/link";
import { notFound } from "next/navigation";
import { OrderConversation } from "@/components/orders/order-conversation";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { formatOrderMoney } from "@/lib/localization";
import { canRequestQuantityChange, requestedLines } from "@/lib/order-change-options";
import { canSendOrderMessage, orderMessageOrder, orderMessageSelect } from "@/lib/order-conversation";
import { prisma } from "@/lib/prisma";
import { getStaffPermissionState } from "@/lib/staff-permissions";
import { OrderLiveAlert } from "../../order-live-alert";
import { acknowledgeGuestMessages, reviewQuantityChange, sendStaffMessage } from "./actions";
import { requireConversationAccess } from "./access";

export default async function StaffOrderConversationPage({ params }: { params: Promise<{ restaurantSlug: string; orderId: string }> }) {
  const { restaurantSlug, orderId } = await params;
  const access = await requireConversationAccess(restaurantSlug);
  const { restaurant } = access;
  const [order, permissions] = await Promise.all([prisma.order.findFirst({
    where: { id: orderId, restaurantId: restaurant.id },
    select: {
      orderNumber: true, status: true, deliveryStatus: true, fulfillmentType: true, currency: true,
      subtotalInCents: true, discountInCents: true,
      restaurant: { select: { timezone: true } },
      messages: { orderBy: orderMessageOrder, select: { ...orderMessageSelect, staffReadAt: true } },
      changeRequests: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 10 },
    },
  }), getStaffPermissionState(access)]);
  if (!order) notFound();
  const messages = order.messages.map(({ id, sender, body, createdAt }) => ({ id, sender, body, createdAt: createdAt.toISOString() }));
  const unreadIds = order.messages.filter(message => message.sender === "GUEST" && !message.staffReadAt).map(message => message.id);
  const open = canSendOrderMessage(order, messages.length);
  return (
    <div className="max-w-3xl space-y-5">
      <Link className="text-sm text-primary underline" href={`/dashboard/${restaurant.slug}/orders`}>بازگشت به سفارش‌ها</Link>
      <h1 className="text-2xl font-bold">سفارش {order.orderNumber.toLocaleString("fa-IR")}</h1>
      <OrderLiveAlert restaurantId={restaurant.id} restaurantSlug={restaurant.slug} />
      {order.changeRequests.length ? <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="text-lg font-bold">درخواست‌های اصلاح تعداد</h2>
        {order.changeRequests.map(change => <div className="space-y-2 border-b pb-4 last:border-0" key={change.id}>
          <p className="text-sm font-semibold">{{ REQUESTED: "در انتظار بررسی", APPLIED: "اعمال شد", DECLINED: "رد شد", REFUND_REVIEW: "نیازمند پیگیری بازپرداخت" }[change.status]}</p>
          <ul className="list-inside list-disc text-sm">
            {requestedLines.parse(change.quantities).map(line => <li key={line.itemId}>{line.name} · {line.before.toLocaleString("fa-IR")} به {line.quantity.toLocaleString("fa-IR")}</li>)}
          </ul>
          {order.currency && change.status === "REQUESTED" ? <p className="text-sm">جمع فعلی اقلام {formatOrderMoney(order.subtotalInCents, { currency: order.currency })} · جمع پیشنهادی {formatOrderMoney(change.proposedSubtotal, { currency: order.currency })}</p> : null}
          {change.staffNote ? <p className="text-sm whitespace-pre-wrap wrap-anywhere">{change.staffNote}</p> : null}
          {change.status === "REFUND_REVIEW" ? <p className="text-sm leading-6">مبلغ و سفارش فعلی برقرار است. در صورت توافق با مشتری، لغو را از فهرست سفارش‌ها و ثبت برگشت وجه را از <Link className="text-primary underline" href={`/dashboard/${restaurant.slug}/pos/bills?order=${orderId}`}>صندوق</Link> انجام دهید.</p> : null}
          {change.status === "REQUESTED" && permissions.editOrders ? <ActionForm action={reviewQuantityChange.bind(null, restaurant.slug, orderId, change.id)} className="space-y-2">
            <label className="grid gap-1 text-sm">
              تصمیم سالن
              <select name="decision" className="min-h-11 rounded-lg border bg-background px-3">
                {canRequestQuantityChange(order) ? <option value="apply">بررسی و اعمال</option> : null}
                <option value="decline">رد درخواست</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm">پیام به مشتری (اختیاری)<input name="note" maxLength={250} className="min-h-11 rounded-lg border bg-background px-3" /></label>
            <Button type="submit" size="sm">ثبت تصمیم</Button>
          </ActionForm> : null}
        </div>)}
      </section> : null}
      {!open && !messages.length ? <p className="text-sm text-muted-foreground">برای این سفارش پیامی ثبت نشده است.</p> : null}
      <OrderConversation messages={messages} open={open} timeZone={order.restaurant.timezone} send={sendStaffMessage.bind(null, restaurant.slug, orderId)}>
        {unreadIds.length ? <form action={acknowledgeGuestMessages.bind(null, restaurant.slug, orderId, unreadIds)}>
          <Button variant="outline" size="sm" type="submit">علامت‌گذاری {unreadIds.length.toLocaleString("fa-IR")} پیام به‌عنوان خوانده‌شده</Button>
        </form> : null}
      </OrderConversation>
    </div>
  );
}
