"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { OrderFeedbackForm } from "@/components/public-menu/order-feedback-form";
import { GalleryUploadForm } from "@/components/public-menu/gallery-upload-form";
import { OrderQuantityForm } from "@/components/public-menu/order-quantity-form";
import { OrderConversation } from "@/components/orders/order-conversation";
import type { ConversationMessage, OrderMessageInput } from "@/lib/order-conversation";
import { formatDisplayLabel, formatLocalizedDateTime, formatOrderMoney } from "@/lib/localization";
import { formatTakeawayWindow } from "@/lib/takeaway-options";
import type { readTrackedOrder } from "@/lib/customer-orders";
type Data = Awaited<ReturnType<typeof readTrackedOrder>>;
const delivery: Record<string, string> = { WAITING: "منتظر تخصیص ارسال", ASSIGNED: "مسئول ارسال مشخص شده", OUT_FOR_DELIVERY: "در مسیر شما", DELIVERED: "تحویل داده شد" };
export function OrderTracking({ initial, token }: { initial: Data; token: string }) {
  const [order, setOrder] = useState(initial), [error, setError] = useState("");
  const endpoint = `/api/public/${encodeURIComponent(initial.restaurantSlug)}/orders/${initial.id}`;
  useEffect(() => {
    const abort = new AbortController(); let active = true;
    const refresh = async () => {
      if (document.hidden) return;
      try { const response = await fetch(`${endpoint}${token ? `?token=${encodeURIComponent(token)}` : ""}`, { cache: "no-store", signal: abort.signal, referrerPolicy: "no-referrer" }); if (!response.ok) throw new Error(); const data = await response.json(); if (active) { setOrder(data); setError(""); } } catch { if (active) setError("به‌روزرسانی موقتاً انجام نشد؛ آخرین وضعیت دریافت‌شده نمایش داده می‌شود."); }
    };
    const timer = setInterval(() => { void refresh(); }, 15000); document.addEventListener("visibilitychange", refresh);
    return () => { active = false; abort.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [endpoint, token]);
  const money = (value: number) => formatOrderMoney(value, { currency: order.currency });
  const deliveryLabel = order.deliveryStatus ? delivery[order.deliveryStatus] ?? "در انتظار ارسال" : "";
  const orderStatusLabel = order.onlinePaymentExpired ? "مهلت پرداخت پایان یافته" :
    order.scheduledWaiting ? "پیش‌سفارش ثبت شده" : formatDisplayLabel(order.status);
  const statusLabel = order.handoffConfirmed && order.fulfillmentType === "DELIVERY"
    ? delivery.DELIVERED
    : [orderStatusLabel, deliveryLabel].filter(Boolean).join(" · ");
  const awaiting = order.status === "AWAITING_PAYMENT" && !order.onlinePaymentExpired;
  async function sendMessage(message: OrderMessageInput) {
    const response = await fetch(`${endpoint}/messages`, { method: "POST", headers: { "Content-Type": "application/json" },
      referrerPolicy: "no-referrer", cache: "no-store", body: JSON.stringify({ token, message }) });
    const result = await response.json();
    if (!response.ok) return { error: result.error?.message ?? result.message ?? "پیام ارسال نشد." };
    const created: ConversationMessage = result.message;
    setOrder(current => current.conversation.messages.some(row => row.id === created.id) ? current : {
      ...current, conversation: { ...current.conversation, messages: [...current.conversation.messages, created] },
    });
    return {};
  }
  const date = (value: string) => formatLocalizedDateTime(value, { timeZone: order.timeZone });
  return <main className="mx-auto min-h-dvh max-w-2xl space-y-5 p-4 sm:p-8" dir="rtl">
    <h1 className="text-2xl font-bold">پیگیری سفارش — {order.restaurantName}</h1>
    <p className="text-sm text-muted-foreground">این لینک خصوصی است؛ آن را با دیگران به اشتراک نگذارید. وضعیت هر ۱۵ ثانیه تازه می‌شود.</p>
    <Card><CardContent className="space-y-4 p-5">
      <h2 className="text-lg font-bold">سفارش #{order.orderNumber.toLocaleString("fa-IR")}</h2>
      <p className="rounded-xl bg-primary/10 p-4 font-semibold text-primary" aria-live="polite">{statusLabel}</p>
      {order.courierHref ? <Button variant="outline" asChild><Link href={order.courierHref}>رهگیری زندهٔ پیک</Link></Button> : null}
      {order.pickup ? <p className="text-sm font-medium">بازهٔ دریافت بیرون‌بر · {formatTakeawayWindow(order.pickup)}</p> : null}
      {order.prepMinutes ? <p className="text-sm text-muted-foreground">آماده‌سازی حدود {order.prepMinutes.toLocaleString("fa-IR")} دقیقه
        {order.prepReadyAt ? ` · آماده‌شدن حدود ${date(order.prepReadyAt)}` : order.status === "NEW" || order.status === "PLACED" ? " پس از تأیید سالن" : ""}.
      </p> : null}
      {order.paymentReviewRequired ? <p className="rounded-xl border p-3 text-sm">وجه تأیید شده و در صندوق نیازمند پیگیری است. برای هماهنگی با رستوران تماس بگیرید.</p> : null}
      {awaiting && order.onlinePaymentExpiresAt ? <p className="text-sm text-muted-foreground">مهلت پرداخت تا {date(order.onlinePaymentExpiresAt)}. آشپزخانه پس از تأیید پرداخت سفارش را دریافت می‌کند.</p> : null}
      <p className="text-xs text-muted-foreground">ثبت در {date(order.createdAt)}</p>
      {order.items.map(item => <div className="border-b pb-3 text-sm" key={item.id}><p>{item.quantity.toLocaleString("fa-IR")} × {item.itemNameSnapshot}{order.currency ? ` — ${money(item.totalPriceInCents)}` : ""}</p>{item.itemNotes ? <p className="mt-1 text-xs text-muted-foreground">{item.itemNotes}</p> : null}</div>)}
      <div className="space-y-2 text-sm">{order.currency ? <><p>تخفیف: {money(order.discount)}</p><p>ارسال: {money(order.deliveryFee)}</p><p className="font-bold">جمع: {money(order.total)}</p><p>پرداخت موفق: {money(order.paid)}</p>{order.refunded > 0 ? <p>وجه برگشت‌داده‌شده · {money(order.refunded)}</p> : null}</> : <p>واحد پول این سفارش نامشخص است. مبلغ را با صندوق بررسی کنید.</p>}{order.etaMinutes ? <p className="text-muted-foreground">زمان برآوردی اعلام‌شده هنگام سفارش: {order.etaMinutes.toLocaleString("fa-IR")} دقیقه؛ زمان قطعی تحویل نیست.</p> : null}</div>
      <time className="block text-xs text-muted-foreground">آخرین تغییر سفارش: {date(order.updatedAt)}</time>
      {error ? <p role="status" className="text-sm text-destructive">{error}</p> : null}
    </CardContent></Card>
    <OrderQuantityForm key={order.quantityChange.latest?.id ?? order.id} order={order} endpoint={endpoint} token={token} />
    <OrderConversation key={`conversation-${order.id}`} messages={order.conversation.messages} open={order.conversation.open} timeZone={order.timeZone} send={sendMessage} />
    <OrderFeedbackForm key={order.id} endpoint={endpoint} token={token} feedback={order.feedback} />
    {order.handoffConfirmed ? <GalleryUploadForm endpoint={endpoint} token={token} slug={order.restaurantSlug} existing={order.galleryPhotoStatus} /> : null}
    <Button asChild variant="outline"><Link href={`/m/${order.restaurantSlug}/main?skipTable=1`}>بازگشت به منو</Link></Button>
  </main>;
}
