"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { formatOrderMoney } from "@/lib/localization";
import type { readTrackedOrder } from "@/lib/customer-orders";

type Order = Awaited<ReturnType<typeof readTrackedOrder>>;
const status = {
  REQUESTED: "در انتظار بررسی سالن",
  APPLIED: "تعدادهای تازه روی سفارش اعمال شد.",
  DECLINED: "سالن درخواست اصلاح را رد کرد.",
  REFUND_REVIEW: "صندوق باید پرداخت قبلی را بررسی کند. مبلغ و تعداد فعلی سفارش معتبر است.",
};

export function OrderQuantityForm({ order, endpoint, token }: { order: Order; endpoint: string; token: string }) {
  const { canRequest, latest } = order.quantityChange;
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const attempt = useRef<{ body: string; id: string } | null>(null);
  if ((!canRequest || !order.items.length) && !latest) return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const quantities = order.items.flatMap(item => {
      const quantity = Number(form.get(item.id));
      return quantity !== item.quantity ? [{ itemId: item.id, quantity }] : [];
    });
    if (!quantities.length) { setError("تعداد دست‌کم یک ردیف را تغییر دهید."); return; }
    const body = JSON.stringify(quantities);
    if (attempt.current?.body !== body) attempt.current = { body, id: crypto.randomUUID() };
    setPending(true);
    setError("");
    try {
      const response = await fetch(`${endpoint}/changes`, { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        referrerPolicy: "no-referrer", body: JSON.stringify({ token, change: { requestId: attempt.current.id, quantities } }),
      });
      const result = await response.json();
      if (response.ok && result.submitted) setSent(true);
      else setError(result.message ?? result.error?.message ?? "درخواست ذخیره نشد.");
    } catch {
      setError("ثبت درخواست تأیید نشد. دوباره تلاش کنید.");
    } finally {
      setPending(false);
    }
  }

  return <section className="space-y-3 rounded-xl border bg-card p-5">
    <h2 className="text-lg font-bold">درخواست اصلاح تعداد</h2>
    {latest ? <div className="space-y-2 text-sm">
      <p className="font-medium">{status[latest.status]}</p>
      <ul className="list-inside list-disc">
        {latest.quantities.map(line => <li key={line.itemId}>{line.name} · {line.before.toLocaleString("fa-IR")} به {line.quantity.toLocaleString("fa-IR")}</li>)}
      </ul>
      {latest.status === "REQUESTED" && order.currency ? <p>جمع پیشنهادی اقلام · {formatOrderMoney(latest.proposedSubtotal, { currency: order.currency })}</p> : null}
      {latest.staffNote ? <p className="whitespace-pre-wrap wrap-anywhere">{latest.staffNote}</p> : null}
    </div> : null}
    {sent ? <p role="status" className="text-sm text-primary">درخواست برای سالن ارسال شد.</p> : null}
    {canRequest && !sent && order.items.length ? <details>
      <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">درخواست تازه</summary>
      <form className="space-y-3" onSubmit={submit}>
        <p className="text-sm text-muted-foreground">تعداد صفر برای حذف ردیف است. سفارش بعد از تأیید سالن تغییر می‌کند.</p>
        {order.items.map(item => <label key={item.id} className="flex items-center justify-between gap-3 text-sm">
          <span>{item.itemNameSnapshot}{item.itemNotes ? ` · ${item.itemNotes}` : ""}</span>
          <input type="number" required min={0} max={99} step={1} name={item.id} defaultValue={item.quantity} disabled={pending} className="min-h-11 w-20 rounded-lg border bg-background px-2" />
        </label>)}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <Button disabled={pending} type="submit">{pending ? "در حال ارسال…" : "ارسال درخواست"}</Button>
      </form>
    </details> : null}
  </section>;
}
