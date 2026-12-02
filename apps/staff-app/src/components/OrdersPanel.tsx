import { useRef, useState, type FormEvent } from "react";
import { Check, ChevronDown, Clock3, CreditCard, Receipt, Utensils } from "lucide-react";
import type { Order, OrderCounts, Session } from "../types";
import { api, ApiError } from "../lib/api";
import { dateTime, money, number, numericInput, requestId, statusLabels } from "../lib/format";
import { Alert, Button, Empty, Modal } from "./ui";
import { tableTitle } from "../lib/tables";
import { elapsedTime } from "../lib/workflow";
import { useNow } from "../lib/useNow";

function PaymentModal({ order, session, server, currency, onClose, onSuccess }: { order: Order; session: Session; server: string; currency: string; onClose(): void; onSuccess(message: string): void }) {
  const remaining = order.remainingInCents || 0;
  const [amount, setAmount] = useState(String(currency === "USD" ? remaining / 100 : remaining));
  const [method, setMethod] = useState<"CASH" | "CARD">("CASH"), [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [error, setError] = useState("");
  const key = useRef(requestId());
  const attempt = useRef<{ idempotencyKey: string; method: "CASH" | "CARD"; amountInCents: number } | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    const text = numericInput(amount).replace("٫", ".");
    if (!(currency === "USD" ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/).test(text)) { setError("مبلغ معتبر وارد کنید."); return; }
    const value = Math.round(Number(text) * (currency === "USD" ? 100 : 1));
    if (!confirmed || !value || value > remaining) { setError("دریافت واقعی وجه و مبلغ تا سقف مانده را تأیید کنید."); return; }
    attempt.current ??= { idempotencyKey: key.current, method, amountInCents: value };
    setBusy(true);
    try {
      const result = await api<{ message: string }>(server, `orders/${order.id}/payments`, session, "POST", attempt.current);
      onSuccess(result.message); onClose();
    } catch (error) {
      setError((error as Error).message);
      if (!(error instanceof ApiError) || !error.status || error.status >= 500) setUncertain(true);
      else { setUncertain(false); attempt.current = null; }
    } finally { setBusy(false); }
  }
  return <Modal title={`دریافت وجه · سفارش ${number(order.orderNumber)}`} onClose={onClose} locked={busy || uncertain}><form className="form-stack" onSubmit={submit}>
    <div className="payment-balance"><span>مانده صورتحساب</span><strong>{money(remaining, currency)}</strong></div>
    {order.isQrCashBill ? <p className="small muted">دریافت کامل این صورتحساب در شیفت باز صندوق ثبت می‌شود.</p> : null}
    {error ? <Alert>{error}</Alert> : null}{uncertain ? <Alert kind="info">نتیجه دریافت هنوز مشخص نیست. پس از اتصال، نتیجه همین ثبت را با دکمه پایین بررسی کنید.</Alert> : null}
    <fieldset className="form-stack" disabled={busy || uncertain}><label htmlFor="payment-amount">مبلغ دریافتی ({currency === "USD" ? "دلار" : currency === "IRR" ? "ریال" : "تومان"})<input id="payment-amount" dir="ltr" inputMode="decimal" value={amount} readOnly={order.isQrCashBill} onChange={event => { setAmount(event.target.value); attempt.current = null; }} required /></label>
      <fieldset className="method-options"><legend>روش دریافت</legend>{([["CASH", "نقدی"], ["CARD", "کارتخوان"]] as const).map(([value, label]) => <label className={`method-option ${method === value ? "selected" : ""}`} key={value}><input type="radio" name="payment-method" value={value} checked={method === value} onChange={() => { setMethod(value); attempt.current = null; }} />{label}</label>)}</fieldset>
      <label className="check-label"><input type="checkbox" checked={confirmed} required onChange={event => setConfirmed(event.target.checked)} />وجه را از مشتری دریافت کردم.</label>
    </fieldset>
    <Button type="submit" busy={busy} className="button-full button-tall"><Receipt aria-hidden="true" size={19} />{uncertain ? "بررسی نتیجه دریافت" : "ثبت دریافت وجه"}</Button>
  </form></Modal>;
}

const filters = [{ value: "active", label: "در جریان" }, { value: "READY", label: "آماده تحویل" }, { value: "PREPARING", label: "آماده‌سازی" }, { value: "all", label: "همه" }] as const;
export function OrdersPanel({ orders, counts, loading = false, session, server, currency, timezone, filter, onFilter, onSuccess, nextCursor, onMore, busyMore }: {
  orders: Order[]; session: Session; server: string; currency: string; timezone: string; filter: string;
  counts?: OrderCounts; loading?: boolean;
  onFilter(value: string): void; onSuccess(message: string): void; nextCursor: string | null; onMore(): void; busyMore: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState("");
  const [payment, setPayment] = useState<Order | null>(null), [cancelOrder, setCancelOrder] = useState<Order | null>(null);
  const manager = session.role === "RESTAURANT_OWNER";
  const now = useNow();
  async function status(order: Order, next: string) {
    setError(""); setBusy(order.id);
    try { const result = await api<{ message: string }>(server, `orders/${order.id}/status`, session, "PATCH", { status: next }); onSuccess(result.message); setCancelOrder(null); }
    catch (error) { setError((error as Error).message); } finally { setBusy(null); }
  }
  const sorted = [...orders].sort((a, b) => Number(b.status === "READY") - Number(a.status === "READY"));
  const count = counts?.[filter as keyof OrderCounts];
  return <section className="work-panel" aria-label="سفارش‌ها">
    <div className="work-filters" role="group" aria-label="فیلتر وضعیت سفارش">{filters.map(item => <button type="button" className={"work-filter " + (filter === item.value ? "is-selected" : "")} onClick={() => onFilter(item.value)} key={item.value} aria-pressed={filter === item.value}><span>{item.label}</span>{counts ? <span>{number(counts[item.value])}</span> : null}</button>)}</div>
    <p className="work-count" role="status">{loading ? "در حال به‌روزرسانی فهرست…" : count !== undefined ? number(count) + (filter === "active" ? " سفارش فعال" : filter === "READY" ? " سفارش آماده تحویل" : filter === "PREPARING" ? " سفارش در حال آماده‌سازی" : " سفارش") : number(orders.length) + " سفارش در فهرست"}</p>
    {error ? <Alert>{error}</Alert> : null}
    {loading ? <div className="work-loading" role="status"><span className="loading-circle" />در حال دریافت سفارش‌ها…</div> : <div className="work-cards" aria-busy={busyMore}>{sorted.map(order => {
      const next = ["NEW", "PLACED"].includes(order.status) ? { status: "ACCEPTED", label: "پذیرفتن سفارش" }
        : order.status === "ACCEPTED" ? { status: "PREPARING", label: "شروع آماده‌سازی" }
        : order.status === "PREPARING" ? { status: "READY", label: "سفارش آماده است" }
        : ["READY", "SERVED"].includes(order.status) ? { status: "COMPLETED", label: "به مشتری تحویل دادم" } : null;
      const waiting = order.status === "PREPARING" ? "در آشپزخانه" : ["NEW", "PLACED"].includes(order.status) ? "در انتظار پذیرش" : order.status === "ACCEPTED" ? "در انتظار آماده‌سازی" : null;
      const badge = order.status === "READY" ? "is-ready" : ["PREPARING", "ACCEPTED"].includes(order.status) ? "is-preparing" : ["NEW", "PLACED"].includes(order.status) ? "is-new" : ["CANCELLED", "REJECTED"].includes(order.status) ? "is-cancelled" : "";
      const closed = order.status === "CANCELLED" || order.status === "REJECTED";
      const orderCurrency = order.currency === undefined ? currency : order.currency;
      return <article className={"work-card " + (order.status === "READY" ? "is-ready" : "")} id={`order-card-${order.id}`} data-order-card key={order.id} aria-labelledby={"order-" + order.id}>
        <div className="work-card-top"><div><h2 id={"order-" + order.id}>{order.table ? tableTitle(order.table) : order.fulfillmentType === "DELIVERY" ? "سفارش ارسالی" : "سفارش حضوری"}</h2>
          <p className="work-meta"><span>سفارش {number(order.orderNumber)}</span><span aria-hidden="true">·</span><time dateTime={order.createdAt} title={dateTime(order.createdAt, timezone)}>{elapsedTime(order.createdAt, now)}</time></p>
        </div><span className={"work-badge " + badge}>{order.status === "PREPARING" ? "آماده‌سازی" : statusLabels[order.status] || order.status}</span></div>
        {order.customerName ? <p className="work-meta">{order.customerName}</p> : null}
        {order.isQrCashBill ? <p className="work-meta">سفارش QR · پرداخت در محل</p> : null}
        <ul className="work-order-items">{order.items.slice(0, 3).map(item => <li key={item.id}><span>{number(item.quantity)} × {item.itemNameSnapshot}</span>{item.itemNotes ? <p className="item-note">{item.itemNotes}</p> : null}</li>)}</ul>
        {order.items.length > 3 ? <details className="work-order-extra"><summary>{number(order.items.length - 3)} آیتم دیگر <ChevronDown aria-hidden="true" size={15} /></summary><ul className="work-order-items">{order.items.slice(3).map(item => <li key={item.id}>{number(item.quantity)} × {item.itemNameSnapshot}{item.itemNotes ? <p className="item-note">{item.itemNotes}</p> : null}</li>)}</ul></details> : null}
        {order.note ? <p className="work-order-note">{order.note}</p> : null}
        <div className="work-order-total"><span>جمع سفارش</span><strong>{orderCurrency ? money(order.totalInCents, orderCurrency) : "واحد پول نامشخص"}</strong></div>
        {order.remainingInCents !== undefined ? <div className="order-payment-state">
          <span>{order.refundPending ? "نیازمند پیگیری برگشت وجه در صندوق" : order.currencyNeedsReview ? "واحد پول نیازمند بررسی" : order.refunded ? "دارای برگشت وجه" : closed ? "صورتحساب بسته شده" : order.remainingInCents === 0 ? "صورتحساب تسویه شده" : order.receivedInCents ? "بخشی پرداخت شده" : "در انتظار تسویه"}</span>
          {!closed && orderCurrency && order.remainingInCents > 0 ? <span>مانده: {money(order.remainingInCents, orderCurrency)}</span> : null}
        </div> : null}
        {order.qrReceipt ? <p className="work-meta">رسید {order.qrReceipt.method === "CASH" ? "نقدی" : "کارتخوان"} · {money(order.qrReceipt.amountInCents, order.qrReceipt.currency)}</p> : null}
        <div className="work-order-actions">
          {next && (manager || next.status === "COMPLETED" && session.permissions.pos) ? <Button busy={busy === order.id} onClick={() => status(order, next.status)}><Check aria-hidden="true" size={18} />{next.label}</Button> : null}
          {order.canCollect && (order.remainingInCents || 0) > 0 && session.permissions.payments ? <Button tone="secondary" disabled={busy === order.id} onClick={() => setPayment(order)}><CreditCard aria-hidden="true" size={18} />دریافت وجه</Button> : null}
          {manager && session.permissions.cancelOrders && ["NEW", "PLACED", "ACCEPTED", "PREPARING", "READY"].includes(order.status) ? <Button tone="quiet" disabled={busy === order.id} onClick={() => setCancelOrder(order)}>لغو سفارش</Button> : null}
        </div>
        {waiting && !manager ? <p className="work-kitchen"><Clock3 aria-hidden="true" size={13} />{waiting}</p> : null}
      </article>;
    })}</div>}
    {!loading && !orders.length ? <Empty title="سفارشی در این فهرست نیست" icon={<Utensils size={34} aria-hidden="true" />}>با ثبت سفارش یا تغییر فیلتر، فهرست اینجا به‌روز می‌شود.</Empty> : null}
    {!loading && nextCursor ? <Button tone="secondary" className="load-more" busy={busyMore} onClick={onMore}>نمایش سفارش‌های بیشتر</Button> : null}
    {payment ? <PaymentModal order={payment} session={session} server={server} currency={payment.currency ?? currency} onClose={() => setPayment(null)} onSuccess={onSuccess} /> : null}
    {cancelOrder ? <Modal title="لغو سفارش" onClose={() => setCancelOrder(null)} locked={!!busy}><div className="form-stack"><p>سفارش {number(cancelOrder.orderNumber)} برای {cancelOrder.table?.name || "مشتری"} لغو شود؟ این تغییر به آشپزخانه اعلام می‌شود.</p>{cancelOrder.receivedInCents ? <p>دریافت‌های این سفارش برای پیگیری برگشت وجه در صندوق ثبت می‌شوند.</p> : null}<Button tone="danger" busy={busy === cancelOrder.id} onClick={() => status(cancelOrder, "CANCELLED")}>تأیید لغو سفارش</Button><Button tone="secondary" onClick={() => setCancelOrder(null)} disabled={!!busy}>بازگشت</Button></div></Modal> : null}
  </section>;
}
