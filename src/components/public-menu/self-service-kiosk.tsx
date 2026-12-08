"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { ItemModifierDialog } from "@/components/menu/item-modifier-dialog";
import { StartOrderPaymentButton } from "@/components/payments/start-payment-button";
import { Button } from "@/components/ui/button";
import { createTableOrder, type CreateTableOrderState } from "@/app/m/[restaurantSlug]/[menuSlug]/actions";
import { formatOrderMoney } from "@/lib/localization";
import { makeModifierCartLine, mergeModifierCartLine, modifierStartingPrice, type ModifierCartLine } from "@/lib/menu-modifiers";
import type { PublicMenuItem, PublicRestaurantMenu } from "@/lib/public-menu";

type Attempt = { key: string; paymentMethod: "CASH" | "ONLINE" };
const initialState: CreateTableOrderState = { success: false, message: "" };

export function SelfServiceKiosk({ restaurant, device, payments }: {
  restaurant: PublicRestaurantMenu;
  device: { id: string; name: string; idleSeconds: number };
  payments: { cash: boolean; online: boolean };
}) {
  const router = useRouter();
  const [cart, setCart] = useState<ModifierCartLine[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [options, setOptions] = useState<PublicMenuItem | null>(null);
  const [receipt, setReceipt] = useState<CreateTableOrderState["data"]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState<number | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const activeRequest = useRef(false);
  const touchedAt = useRef(Date.now());
  const warningDialog = useRef<HTMLDialogElement>(null);
  const guest = useRef<string | null>(null);
  const money = (value: number) => formatOrderMoney(value, { currency: restaurant.currency });
  const subtotal = cart.reduce((total, line) => total + line.quantity * line.priceInCents, 0);
  const hasSession = Boolean(cart.length || options || receipt || selectedCategory);

  const restart = useCallback(() => {
    if (activeRequest.current) return;
    setCart([]); setSelectedCategory(null); setOptions(null); setReceipt(undefined); setAttempt(null); setError(""); setWarning(null);
    guest.current = null;
    touchedAt.current = Date.now();
    window.scrollTo({ top: 0 });
    router.refresh();
  }, [router]);

  useEffect(() => {
    if (!hasSession || pending) return;
    const touch = () => { if (!warningDialog.current?.open) touchedAt.current = Date.now(); };
    const timer = window.setInterval(() => {
      const remaining = Math.ceil((touchedAt.current + (receipt ? 30 : device.idleSeconds) * 1000 - Date.now()) / 1000);
      if (remaining <= 0) restart();
      else setWarning(remaining <= 15 ? remaining : null);
    }, 1000);
    window.addEventListener("pointerdown", touch);
    window.addEventListener("keydown", touch);
    return () => { clearInterval(timer); window.removeEventListener("pointerdown", touch); window.removeEventListener("keydown", touch); };
  }, [hasSession, pending, receipt, device.idleSeconds, restart]);
  const warningOpen = warning !== null;
  useEffect(() => {
    const dialog = warningDialog.current;
    if (warningOpen && !dialog?.open) dialog?.showModal();
    if (!warningOpen && dialog?.open) dialog.close();
  }, [warningOpen]);

  function add(line: ModifierCartLine) {
    try { setCart(mergeModifierCartLine(cart, line)); setOptions(null); setError(""); }
    catch { setError("سقف تعداد آیتم‌ها در سبد تکمیل شده است."); }
    touchedAt.current = Date.now();
  }

  async function place(method: "CASH" | "ONLINE") {
    if (!cart.length || activeRequest.current) return;
    const current = attempt ?? { key: crypto.randomUUID(), paymentMethod: method };
    guest.current ??= crypto.randomUUID();
    activeRequest.current = true;
    setPending(true);
    setAttempt(current);
    setError("");
    const form = new FormData();
    form.set("restaurantSlug", restaurant.slug);
    form.set("kioskId", device.id);
    form.set("idempotencyKey", current.key);
    form.set("guestId", guest.current);
    form.set("paymentMethod", current.paymentMethod);
    form.set("fulfillmentType", "DINE_IN");
    form.set("cart", JSON.stringify(cart.map(({ id, quantity, selections, priceInCents }) => ({ id, quantity, selections, expectedUnitPriceInCents: priceInCents }))));
    try {
      const result = await createTableOrder(initialState, form);
      if (result.success && result.data) { setReceipt(result.data); setCart([]); setAttempt(null); }
      else {
        setError(result.message || "ثبت سفارش تأیید نشد.");
        if (!result.retryable) { setAttempt(null); router.refresh(); }
      }
    } catch {
      setError("پاسخ سفارش دریافت نشد. ثبت همین سفارش را دوباره بررسی کنید.");
    } finally {
      activeRequest.current = false;
      setPending(false);
      touchedAt.current = Date.now();
    }
  }

  return <main dir="rtl" className="mx-auto min-h-dvh max-w-6xl space-y-5 p-4 sm:p-7">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
      <div><p className="text-sm text-muted-foreground">{device.name}</p><h1 className="text-3xl font-bold">{restaurant.name}</h1></div>
      {hasSession ? <Button className="min-h-12" variant="outline" disabled={pending} onClick={restart}>شروع سفارش تازه</Button> : null}
    </header>
    {receipt ? <section className="mx-auto max-w-lg space-y-4 rounded-2xl border bg-card p-6 text-center" aria-live="polite">
      <h2 className="text-2xl font-bold">سفارش {receipt.orderNumber.toLocaleString("fa-IR")}</h2>
      <p>{receipt.canStartOnlinePayment ? "برای ثبت قطعی سفارش، پرداخت را انجام دهید." : receipt.onlinePaymentExpired ? "مهلت پرداخت این سفارش تمام شده است." : "شمارهٔ سفارش را به صندوق اعلام کنید."}</p>
      {receipt.canStartOnlinePayment ? <StartOrderPaymentButton orderId={receipt.orderId} restaurantSlug={restaurant.slug} label="ادامه به پرداخت" /> : null}
    </section> : !restaurant.orderingEnabled || (!payments.cash && !payments.online) ? <p role="status">ثبت سفارش در این دستگاه موقتاً در دسترس نیست.</p> : <>
      <nav className="flex flex-wrap gap-2" aria-label="دسته‌های کیوسک">
        <Button className="min-h-12" variant={selectedCategory === null ? "default" : "outline"} aria-pressed={selectedCategory === null} onClick={() => setSelectedCategory(null)}>همه</Button>
        {restaurant.categories.map(category => <Button key={category.id} className="min-h-12" variant={selectedCategory === category.id ? "default" : "outline"}
          aria-pressed={selectedCategory === category.id} onClick={() => setSelectedCategory(category.id)}>{category.name}</Button>)}
      </nav>
      <div className="grid items-start gap-5 md:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          {restaurant.categories.filter(category => !selectedCategory || category.id === selectedCategory).map(category => <section key={category.id} className="space-y-3">
            <h2 className="text-xl font-bold">{category.name}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {category.menuItems.map(item => <article key={item.id} className="overflow-hidden rounded-xl border bg-card">
                {item.imageUrl ? <div className="relative aspect-video bg-muted"><Image alt="" src={item.imageUrl} fill sizes="(max-width:768px) 46vw, 30vw" className="object-cover" unoptimized /></div> : null}
                <div className="space-y-2 p-3">
                  <h3 className="font-bold">{item.name}</h3>
                  <p className="text-sm text-muted-foreground">{money(modifierStartingPrice(item.priceInCents, item.modifierGroups))}</p>
                  <Button className="min-h-12 w-full" disabled={!item.isAvailable || pending || Boolean(attempt)} onClick={() => item.modifierGroups?.length ? setOptions(item) : add(makeModifierCartLine(item, []))}>
                    {item.isAvailable ? item.modifierGroups?.length ? "انتخاب افزودنی و تعداد" : "افزودن به سفارش" : "ناموجود"}
                  </Button>
                </div>
              </article>)}
            </div>
          </section>)}
        </div>
        <aside className="space-y-3 rounded-xl border bg-card p-4 md:sticky md:top-4" aria-label="سبد کیوسک">
          <h2 className="text-lg font-bold">سفارش شما</h2>
          {cart.length ? cart.map(line => <div key={line.key} className="space-y-2 border-b pb-3">
            <p className="font-medium">{line.name}</p>
            {line.summary ? <p className="text-sm text-muted-foreground">{line.summary}</p> : null}
            <div className="flex items-center gap-3">
              <Button className="size-12" variant="outline" aria-label={`کاهش تعداد ${line.name}`} disabled={pending || Boolean(attempt)}
                onClick={() => setCart(cart.flatMap(row => row.key !== line.key ? [row] : row.quantity > 1 ? [{ ...row, quantity: row.quantity - 1 }] : []))}>−</Button>
              <output>{line.quantity.toLocaleString("fa-IR")}</output>
              <Button className="size-12" variant="outline" aria-label={`افزایش تعداد ${line.name}`} disabled={pending || Boolean(attempt) || line.quantity >= 99}
                onClick={() => setCart(cart.map(row => row.key === line.key ? { ...row, quantity: row.quantity + 1 } : row))}>+</Button>
            </div>
          </div>) : <p className="text-sm text-muted-foreground">یک آیتم به سفارش اضافه کنید.</p>}
          <p className="font-bold">جمع · {money(subtotal)}</p>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          {attempt ? <Button className="min-h-12 w-full" disabled={pending} onClick={() => void place(attempt.paymentMethod)}>{pending ? "در حال ثبت…" : "بررسی همین سفارش"}</Button> : <>
            {payments.cash ? <Button className="min-h-12 w-full" disabled={!cart.length || pending} onClick={() => void place("CASH")}>ثبت و پرداخت در صندوق</Button> : null}
            {payments.online ? <Button className="min-h-12 w-full" variant={payments.cash ? "outline" : "default"} disabled={!cart.length || pending} onClick={() => void place("ONLINE")}>ثبت و پرداخت آنلاین</Button> : null}
          </>}
        </aside>
      </div>
    </>}
    {options ? <ItemModifierDialog item={options} showFoodInfo stockUnavailableOptionIds={options.stockUnavailableOptionIds} formatMoney={money} onClose={() => setOptions(null)} onConfirm={add} /> : null}
    <dialog ref={warningDialog} className="m-auto max-w-sm space-y-4 rounded-xl border bg-card p-6 backdrop:bg-black/50" onCancel={event => event.preventDefault()} aria-labelledby="kiosk-idle-heading">
      <h2 id="kiosk-idle-heading" className="text-xl font-bold">نشست رو به پایان است</h2>
      <p>این صفحه تا {warning?.toLocaleString("fa-IR")} ثانیهٔ دیگر برای سفارش بعدی آماده می‌شود.</p>
      <Button className="min-h-12" onClick={() => { touchedAt.current = Date.now(); setWarning(null); }}>ادامهٔ همین نشست</Button>
    </dialog>
  </main>;
}
