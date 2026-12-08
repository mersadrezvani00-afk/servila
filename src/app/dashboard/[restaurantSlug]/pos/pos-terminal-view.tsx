"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Loader2,
  Minus,
  Plus,
  Search,
  ShoppingBasket,
  Store,
  Trash2,
  Utensils,
  X,
} from "lucide-react";
import {
  FormEvent,
  ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast-provider";
import {
  formatLocalizedNumber,
  formatMoneyFromMinorUnits,
} from "@/lib/localization";
import { cn } from "@/lib/utils";
import { createPosOrder } from "./actions";
import { PosCustomerBenefits, type SelectedPosReward } from "./pos-customer-benefits";
import { rewardDiscount, rewardDescription } from "@/lib/customer-account-options";
import { ItemModifierDialog } from "@/components/menu/item-modifier-dialog";
import { DeliveryZoneFields } from "@/components/menu/delivery-zone-fields";
import { CashierSwitch } from "./cashier-switch";
import { useStaffPermissions } from "@/components/dashboard/staff-permission-context";
import { defaultRestaurantOperations, quoteDelivery, type RestaurantOperations } from "@/lib/restaurant-operation-options";
import type { GeoPoint } from "@/lib/delivery-geo";
import { makeModifierCartLine, mergeModifierCartLine, modifierStartingPrice, restoreModifierCart, type ModifierCartLine, type ModifierGroup, type ModifierSelection } from "@/lib/menu-modifiers";

type PosMenuItem = {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  priceInCents: number;
  modifierGroups?: ModifierGroup[];
};

type PosCategory = {
  id: string;
  name: string;
  menuItems: PosMenuItem[];
};

type PosTable = {
  id: string;
  name: string;
  code: string;
};

type CartLine = ModifierCartLine & { item: PosMenuItem };
type PosPaymentMethod = "UNPAID" | "CASH" | "CARD";
type FulfillmentType = "DINE_IN" | "TAKEAWAY" | "DELIVERY";

export function PosTerminal({
  categories,
  currency,
  locale,
  restaurantName,
  restaurantSlug,
  tables,
  takeawayEnabled,
  deliveryEnabled,
  pendingPayments,
  canHandlePayments,
  customerAccountsEnabled,
  deliveryZones = [],
}: {
  categories: PosCategory[];
  currency: string;
  locale: string;
  restaurantName: string;
  restaurantSlug: string;
  tables: PosTable[];
  takeawayEnabled: boolean;
  deliveryEnabled: boolean;
  pendingPayments: ReactNode;
  canHandlePayments: boolean;
  customerAccountsEnabled: boolean;
  deliveryZones?: RestaurantOperations["deliveryZones"];
}) {
  const toast = useToast();
  const staffRights = useStaffPermissions();
  const router = useRouter();
  const idempotencyKeyRef = useRef<string | null>(null);
  const cartDialogRef = useRef<HTMLDivElement>(null);
  const [isPending, startTransition] = useTransition();
  const [activeCategory, setActiveCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<ModifierCartLine[]>([]);
  const [modifierItem, setModifierItem] = useState<{ item: PosMenuItem; lineKey?: string; selections?: ModifierSelection[] } | null>(null);
  const [tableId, setTableId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerReward, setCustomerReward] = useState<SelectedPosReward>(null);
  const [customerVerificationToken, setCustomerVerificationToken] = useState("");
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>("DINE_IN");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryZoneId, setDeliveryZoneId] = useState(""), [deliveryPostalCode, setDeliveryPostalCode] = useState("");
  const [deliveryPoint, setDeliveryPoint] = useState<GeoPoint>();
  const [note, setNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>("UNPAID");
  const [lastOrder, setLastOrder] = useState<{ number: number; paymentMethod: PosPaymentMethod; paymentRequired?: boolean } | null>(null);
  const [isCartOpen, setIsCartOpen] = useState(false);

  const allItems = useMemo(
    () => categories.flatMap((category) => category.menuItems),
    [categories],
  );
  const itemsById = useMemo(
    () => new Map(allItems.map((item) => [item.id, item])),
    [allItems],
  );
  const normalizedSearch = search.trim().toLocaleLowerCase(locale || "fa-IR");
  const visibleCategories = useMemo(
    () =>
      categories
        .filter(
          (category) =>
            activeCategory === "all" || category.id === activeCategory,
        )
        .map((category) => ({
          ...category,
          menuItems: category.menuItems.filter((item) => {
            if (!normalizedSearch) return true;
            return `${item.name} ${item.description ?? ""}`
              .toLocaleLowerCase(locale || "fa-IR")
              .includes(normalizedSearch);
          }),
        }))
        .filter((category) => category.menuItems.length > 0),
    [activeCategory, categories, locale, normalizedSearch],
  );
  const cartLines = useMemo<CartLine[]>(
    () =>
      restoreModifierCart(cart, itemsById).map((line) => ({ ...line, item: itemsById.get(line.id)! })),
    [cart, itemsById],
  );
  const cartQuantity = cartLines.reduce((sum, line) => sum + line.quantity, 0);
  const cartTotal = cartLines.reduce(
    (sum, line) => sum + line.priceInCents * line.quantity,
    0,
  );
  const pricingLines = cartLines.map((line) => ({ menuItemId: line.item.id, quantity: line.quantity, unitPriceInCents: line.priceInCents, basePriceInCents: line.item.priceInCents }));
  const customerDiscount = customerReward ? rewardDiscount(customerReward, cartTotal, pricingLines) : 0;
  const rewardEligible = !customerReward || customerDiscount > 0;
  let deliveryFee = 0, deliveryError = "";
  try { deliveryFee = quoteDelivery({ ...defaultRestaurantOperations(), deliveryZones }, { fulfillmentType, zoneId: deliveryZoneId, postalCode: deliveryPostalCode, point: deliveryPoint, subtotal: cartTotal, discount: customerDiscount }).fee; }
  catch (error) { deliveryError = error instanceof Error ? error.message : "محدودهٔ ارسال را بررسی کنید."; }
  const payableTotal = cartTotal - customerDiscount + deliveryFee;

  const formatMoney = (amount: number) =>
    formatMoneyFromMinorUnits(amount, { currency, locale });

  useEffect(() => {
    if (!isCartOpen) return;

    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsCartOpen(false);
      if (event.key === "Tab") {
        const controls = Array.from(cartDialogRef.current?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex="0"]') ?? []).filter(element => element.getClientRects().length > 0);
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && (document.activeElement === first || !cartDialogRef.current?.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };

    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [isCartOpen]);

  function setQuantity(lineKey: string, quantity: number) {
    if (isPending) return;
    setLastOrder(null);
    setCart((current) => {
      if (quantity <= 0) return current.filter((line) => line.key !== lineKey);
      if (!current.some((line) => line.key === lineKey)) {
        const item = itemsById.get(lineKey);
        if (!item || item.modifierGroups?.length || current.length >= 50) return current;
        return [...current, makeModifierCartLine(item, [], Math.min(quantity, 99))];
      }
      return current.map((line) => line.key === lineKey ? { ...line, quantity: Math.min(quantity, 99) } : line);
    });
  }

  function confirmModifierLine(selected: ModifierCartLine) {
    if (isPending) return;
    try {
      setCart(mergeModifierCartLine(cartLines, selected, modifierItem?.lineKey));
      setLastOrder(null);
      setModifierItem(null);
    } catch (error) { toast.error(error instanceof Error ? error.message : "انتخاب‌ها ثبت نشد."); }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!navigator.onLine) { toast.error("اتصال شبکه قطع است؛ پس از اتصال دوباره ارسال کنید."); return; }
    if (cartLines.length === 0 || isPending || !rewardEligible || deliveryError) { if (deliveryError) toast.error(deliveryError); return; }

    idempotencyKeyRef.current ??= window.crypto.randomUUID();
    const formData = new FormData();
    formData.set("restaurantSlug", restaurantSlug);
    formData.set("idempotencyKey", idempotencyKeyRef.current);
    formData.set("tableId", tableId);
    formData.set("customerName", customerName);
    formData.set("customerPhone", customerPhone);
    formData.set("customerRewardId", customerReward?.id ?? "");
    formData.set("customerVerificationToken", customerVerificationToken);
    formData.set("note", note);
    formData.set("fulfillmentType", fulfillmentType);
    formData.set("deliveryAddress", deliveryAddress);
    formData.set("deliveryZoneId", deliveryZoneId);
    formData.set("deliveryPostalCode", deliveryPostalCode);
    if (deliveryPoint) formData.set("deliveryPoint", JSON.stringify(deliveryPoint));
    formData.set("paymentMethod", paymentMethod);
    formData.set(
      "cart",
      JSON.stringify(
        cartLines.map((line) => ({
          id: line.item.id,
          quantity: line.quantity,
          selections: line.selections,
          expectedUnitPriceInCents: line.priceInCents,
        })),
      ),
    );

    startTransition(async () => {
      try {
        const result = await createPosOrder(formData);
        if (!result.success || !result.data) {
          toast.error(result.message);
          return;
        }

        toast.success(result.message);
        setLastOrder({ number: result.data.orderNumber, paymentMethod: result.data.paymentMethod, paymentRequired: result.data.paymentRequired });
        setCart([]);
        setTableId("");
        setCustomerName("");
        setCustomerPhone("");
        setCustomerReward(null);
        setCustomerVerificationToken("");
        setFulfillmentType("DINE_IN");
        setDeliveryAddress("");
        setDeliveryPoint(undefined);
        setNote("");
        setPaymentMethod("UNPAID");
        setIsCartOpen(false);
        idempotencyKeyRef.current = null;
        router.refresh();
      } catch {
        toast.error("تأیید سرور دریافت نشد. سبد حفظ شده؛ اتصال را بررسی و دوباره ارسال کنید. درخواست تکراری دوباره ثبت نمی‌شود.");
      }
    });
  }

  const cartPanelProps: Omit<CartPanelProps, "idPrefix" | "embedded"> = {
    cartLines,
    cartQuantity,
    cartTotal: payableTotal,
    rewardEligible: rewardEligible && !deliveryError,
    deliveryOptions: <div key="delivery-options"><DeliveryZoneFields zones={deliveryZones} zoneId={deliveryZoneId} postalCode={deliveryPostalCode} point={deliveryPoint} onPointChange={setDeliveryPoint} onZoneChange={setDeliveryZoneId} onPostalChange={setDeliveryPostalCode} currency={currency} />{deliveryError ? <p className="text-xs text-destructive" role="status">{deliveryError}</p> : null}{deliveryFee > 0 ? <p className="text-sm text-muted-foreground">هزینهٔ ارسال منظور شده: {formatMoney(deliveryFee)}</p> : null}</div>,
    customerBenefits: customerAccountsEnabled && canHandlePayments && staffRights?.discounts !== false ? <div key="pos-customer-benefits" className="space-y-2"><PosCustomerBenefits key={customerPhone} slug={restaurantSlug} phone={customerPhone} onReward={setCustomerReward} onName={setCustomerName} onAddress={setDeliveryAddress} onVerification={setCustomerVerificationToken} />{customerReward ? <p className="text-xs leading-6 text-muted-foreground">{rewardDescription(customerReward, formatMoney)}</p> : null}{!rewardEligible ? <p className="text-xs leading-6 text-muted-foreground" role="status">آیتم هدیه و حداقل خرید را بررسی کنید یا «بدون پاداش» را انتخاب کنید.</p> : null}{customerDiscount > 0 ? <p className="text-xs text-primary">تخفیف مشتری: {formatMoney(customerDiscount)}{payableTotal === 0 ? " · نیازی به دریافت وجه نیست" : ""}</p> : null}</div> : null,
    customerName,
    customerPhone,
    fulfillmentType,
    deliveryAddress,
    takeawayEnabled,
    deliveryEnabled,
    formatMoney,
    isPending,
    locale,
    note,
    canHandlePayments,
    paymentMethod,
    onCustomerNameChange: setCustomerName,
    onCustomerPhoneChange: (phone) => { setCustomerPhone(phone); setCustomerReward(null); setCustomerVerificationToken(""); },
    onFulfillmentChange: (value) => {
      setFulfillmentType(value);
      if (value !== "DINE_IN") setTableId("");
    },
    onDeliveryAddressChange: setDeliveryAddress,
    onNoteChange: setNote,
    onPaymentMethodChange: setPaymentMethod,
    onQuantityChange: setQuantity,
    onEdit: (line) => setModifierItem({ item: line.item, lineKey: line.key, selections: line.selections }),
    onSubmit: handleSubmit,
    onTableChange: setTableId,
    tableId,
    tables,
  };

  return (
    <div className="space-y-5 pb-24 xl:pb-0">
      <CashierSwitch slug={restaurantSlug} />
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Store aria-hidden="true" className="size-6" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                صندوق فروش
              </h1>
              <Badge className="bg-primary/10 text-primary" variant="secondary">
                آماده ثبت سفارش
              </Badge>
            </div>
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {restaurantName} · سفارش حضوری{takeawayEnabled ? "، بیرون‌بر" : ""}{deliveryEnabled ? " و ارسال" : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canHandlePayments ? <><Button asChild className="h-11" variant="outline"><Link href={`/dashboard/${restaurantSlug}/pos/bills`}>صورتحساب و دریافت مرحله‌ای</Link></Button><Button asChild className="h-11" variant="outline"><Link href={`/dashboard/${restaurantSlug}/pos/shift`}>شیفت و تطبیق صندوق</Link></Button></> : null}
          <Button asChild className="h-11" variant="outline">
            <Link href={`/dashboard/${restaurantSlug}/orders`}>
              <ClipboardCheck aria-hidden="true" className="size-4" />
              سفارش‌های ثبت‌شده
            </Link>
          </Button>
        </div>
      </header>


      {pendingPayments}

      {lastOrder ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4"
          role="status"
        >
          <div className="flex items-center gap-3">
            <CheckCircle2 aria-hidden="true" className="size-6 shrink-0 text-primary" />
            <div>
              <p className="font-semibold">
                سفارش شماره {formatLocalizedNumber(lastOrder.number, { locale })} ثبت شد
              </p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {lastOrder.paymentRequired === false ? "سفارش با پاداش تسویه شد؛ وجهی دریافت نشده و سفارش در صف آشپزخانه است." : lastOrder.paymentMethod === "UNPAID"
                  ? "سفارش در صف آشپزخانه است و پرداخت آن در انتظار تسویه است."
                  : `پرداخت ${lastOrder.paymentMethod === "CASH" ? "نقدی" : "کارتخوان"} ثبت شد و سفارش در صف آشپزخانه است.`}
              </p>
            </div>
          </div>
          <Button asChild className="h-11" variant="outline">
            <Link href={`/dashboard/${restaurantSlug}/orders`}>پیگیری سفارش</Link>
          </Button>
        </div>
      ) : null}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_25rem]">
        <section className="min-w-0 space-y-5" aria-label="انتخاب آیتم‌های سفارش">
          <Card className="sticky top-0 z-20 border-border/70 bg-card/95 p-3 backdrop-blur-xl sm:p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative lg:w-72 lg:shrink-0">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute right-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  aria-label="جست‌وجوی آیتم منو"
                  className="h-12 pr-12 text-base lg:text-sm"
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="جست‌وجوی سریع..."
                  value={search}
                />
                {search ? (
                  <button
                    aria-label="پاک کردن جست‌وجو"
                    className="absolute left-1 top-1/2 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setSearch("")}
                    type="button"
                  >
                    <X aria-hidden="true" className="size-4" />
                  </button>
                ) : null}
              </div>
              <div
                aria-label="دسته‌بندی‌های منو"
                className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1 lg:pb-0"
                role="tablist"
              >
                <CategoryButton
                  active={activeCategory === "all"}
                  count={allItems.length}
                  label="همه"
                  onClick={() => setActiveCategory("all")}
                />
                {categories.map((category) => (
                  <CategoryButton
                    active={activeCategory === category.id}
                    count={category.menuItems.length}
                    key={category.id}
                    label={category.name}
                    onClick={() => setActiveCategory(category.id)}
                  />
                ))}
              </div>
            </div>
          </Card>

          {visibleCategories.length > 0 ? (
            visibleCategories.map((category) => (
              <section className="space-y-3" key={category.id}>
                <div className="flex items-center justify-between gap-3 px-1">
                  <h2 className="text-lg font-bold">{category.name}</h2>
                  <span className="text-sm text-muted-foreground">
                    {formatLocalizedNumber(category.menuItems.length, { locale })} آیتم
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-4">
                  {category.menuItems.map((item) => (
                    <MenuItemCard
                      formatMoney={formatMoney}
                      item={item}
                      key={item.id}
                      onQuantityChange={(quantity) =>
                        setQuantity(item.id, quantity)
                      }
                      onChoose={() => setModifierItem({ item })}
                      quantity={cartLines.filter((line) => line.id === item.id).reduce((sum, line) => sum + line.quantity, 0)}
                    />
                  ))}
                </div>
              </section>
            ))
          ) : (
            <Card className="grid min-h-64 place-items-center border-dashed p-6 text-center">
              <div>
                <span className="mx-auto grid size-14 place-items-center rounded-full bg-muted text-muted-foreground">
                  <Utensils aria-hidden="true" className="size-7" />
                </span>
                <p className="mt-4 font-semibold">آیتمی پیدا نشد</p>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">
                  عبارت جست‌وجو یا دسته‌بندی انتخاب‌شده را تغییر دهید.
                </p>
              </div>
            </Card>
          )}
        </section>

        <aside className="sticky top-0 hidden xl:block" aria-label="سبد سفارش">
          <CartPanel {...cartPanelProps} idPrefix="desktop" />
        </aside>
      </div>

      {cartQuantity > 0 ? (
        <div className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 xl:hidden">
          <Button
            aria-haspopup="dialog"
            className="h-16 w-full touch-manipulation justify-between rounded-xl px-5 text-base shadow-xl shadow-primary/20"
            onClick={() => setIsCartOpen(true)}
            type="button"
          >
            <span className="flex items-center gap-3">
              <span className="relative grid size-10 place-items-center rounded-lg bg-primary-foreground/15">
                <ShoppingBasket aria-hidden="true" className="size-5" />
                <span className="absolute -right-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-card px-1 text-xs font-bold text-primary">
                  {formatLocalizedNumber(cartQuantity, { locale })}
                </span>
              </span>
              مشاهده سفارش
            </span>
            <span className="font-bold">{formatMoney(payableTotal)}</span>
          </Button>
        </div>
      ) : null}

      {isCartOpen ? (
        <div
          aria-labelledby="mobile-pos-cart-title"
          aria-modal="true"
          className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm xl:hidden"
          role="dialog"
          ref={cartDialogRef}
        >
          <button
            aria-label="بستن سبد سفارش"
            className="absolute inset-0 cursor-default"
            onClick={() => setIsCartOpen(false)}
            type="button"
          />
          <aside className="absolute inset-x-0 bottom-0 flex max-h-[92dvh] flex-col overflow-hidden rounded-t-2xl border-t bg-card pb-[env(safe-area-inset-bottom)] shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b px-4 py-3">
              <div>
                <h2 className="font-bold" id="mobile-pos-cart-title">
                  تکمیل سفارش
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {formatLocalizedNumber(cartQuantity, { locale })} آیتم در سبد
                </p>
              </div>
              <Button
                aria-label="بستن"
                autoFocus
                className="size-12"
                onClick={() => setIsCartOpen(false)}
                size="icon"
                type="button"
                variant="ghost"
              >
                <X aria-hidden="true" className="size-5" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
              <CartPanel {...cartPanelProps} embedded idPrefix="mobile" />
            </div>
          </aside>
        </div>
      ) : null}
      {modifierItem ? <ItemModifierDialog key={modifierItem.lineKey ?? modifierItem.item.id}
        item={modifierItem.item} initialSelections={modifierItem.selections}
        confirmLabel={modifierItem.lineKey ? "ذخیره انتخاب‌ها" : "افزودن به سفارش"}
        formatMoney={formatMoney} onClose={() => setModifierItem(null)} onConfirm={confirmModifierLine}
      /> : null}
    </div>
  );
}

function CategoryButton({
  active,
  count,
  label,
  onClick,
}: {
  active: boolean;
  count: number;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      aria-selected={active}
      className={cn(
        "flex min-h-12 shrink-0 cursor-pointer touch-manipulation items-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-[background-color,border-color,color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:bg-primary/15",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
      )}
      onClick={onClick}
      role="tab"
      type="button"
    >
      <span>{label}</span>
      <span
        className={cn(
          "grid min-w-6 place-items-center rounded-full px-1.5 py-0.5 text-xs tabular-nums",
          active ? "bg-primary-foreground/15" : "bg-muted text-muted-foreground",
        )}
      >
        {count}
      </span>
    </button>
  );
}

function MenuItemCard({
  formatMoney,
  item,
  onQuantityChange,
  onChoose,
  quantity,
}: {
  formatMoney: (amount: number) => string;
  item: PosMenuItem;
  onQuantityChange: (quantity: number) => void;
  onChoose: () => void;
  quantity: number;
}) {
  const isSelected = quantity > 0;

  return (
    <article
      className={cn(
        "group relative flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-sm transition-[border-color,box-shadow,background-color]",
        isSelected
          ? "border-primary bg-primary/[0.025] shadow-md shadow-primary/10 ring-1 ring-primary/15"
          : "hover:border-primary/30 hover:shadow-md",
      )}
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-muted">
        {item.imageUrl ? (
          <Image
            alt={item.name}
            className="object-cover transition-transform duration-200 group-hover:scale-[1.025] motion-reduce:transition-none"
            fill
            sizes="(max-width: 767px) 50vw, (max-width: 1535px) 33vw, 25vw"
            src={item.imageUrl}
            unoptimized
          />
        ) : (
          <div className="grid h-full place-items-center bg-gradient-to-br from-muted to-background text-muted-foreground">
            <Utensils aria-hidden="true" className="size-9" />
          </div>
        )}
        {isSelected ? (
          <span className="absolute right-2 top-2 grid min-h-8 min-w-8 place-items-center rounded-full bg-primary px-2 text-sm font-bold text-primary-foreground shadow-lg">
            {quantity}
          </span>
        ) : null}
      </div>

      <div className="flex min-h-36 flex-1 flex-col p-3 sm:p-4">
        <h3 className="line-clamp-2 text-sm font-bold leading-6 sm:text-base">
          {item.name}
        </h3>
        {item.description ? (
          <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
            {item.description}
          </p>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">آماده سفارش</p>
        )}
        <p className="mt-auto pb-3 pt-4 text-sm font-bold sm:text-base">
          {item.modifierGroups?.length ? "از " : ""}{formatMoney(modifierStartingPrice(item.priceInCents, item.modifierGroups))}
        </p>
        {item.modifierGroups?.length ? (
          <Button className="min-h-12 w-full touch-manipulation" onClick={onChoose} type="button" variant="outline"><Plus aria-hidden="true" className="size-5" />انتخاب گزینه‌ها</Button>
        ) : isSelected ? (
          <QuantityStepper
            onChange={onQuantityChange}
            quantity={quantity}
          />
        ) : (
          <button
            aria-label={`افزودن ${item.name} به سفارش`}
            className="flex min-h-12 w-full cursor-pointer touch-manipulation items-center justify-center gap-2 rounded-lg border border-primary/25 bg-primary/10 px-3 text-sm font-bold text-primary transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:bg-primary/80"
            onClick={() => onQuantityChange(1)}
            type="button"
          >
            <Plus aria-hidden="true" className="size-5" />
            افزودن
          </button>
        )}
      </div>
    </article>
  );
}

type CartPanelProps = {
  deliveryOptions: ReactNode;
  customerBenefits: ReactNode;
  cartLines: CartLine[];
  cartQuantity: number;
  cartTotal: number;
  rewardEligible: boolean;
  customerName: string;
  customerPhone: string;
  fulfillmentType: FulfillmentType;
  deliveryAddress: string;
  takeawayEnabled: boolean;
  deliveryEnabled: boolean;
  embedded?: boolean;
  formatMoney: (amount: number) => string;
  idPrefix: string;
  isPending: boolean;
  locale: string;
  note: string;
  canHandlePayments: boolean;
  paymentMethod: PosPaymentMethod;
  onCustomerNameChange: (value: string) => void;
  onCustomerPhoneChange: (value: string) => void;
  onFulfillmentChange: (value: FulfillmentType) => void;
  onDeliveryAddressChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onPaymentMethodChange: (value: PosPaymentMethod) => void;
  onQuantityChange: (itemId: string, quantity: number) => void;
  onEdit: (line: CartLine) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onTableChange: (value: string) => void;
  tableId: string;
  tables: PosTable[];
};

function CartPanel({
  deliveryOptions,
  customerBenefits,
  cartLines,
  cartQuantity,
  cartTotal,
  rewardEligible,
  customerName,
  customerPhone,
  fulfillmentType,
  deliveryAddress,
  takeawayEnabled,
  deliveryEnabled,
  embedded = false,
  formatMoney,
  idPrefix,
  isPending,
  locale,
  note,
  canHandlePayments,
  paymentMethod,
  onCustomerNameChange,
  onCustomerPhoneChange,
  onFulfillmentChange,
  onDeliveryAddressChange,
  onNoteChange,
  onPaymentMethodChange,
  onQuantityChange,
  onEdit,
  onSubmit,
  onTableChange,
  tableId,
  tables,
}: CartPanelProps) {
  return (
    <Card
      className={cn(
        "flex flex-col overflow-hidden",
        embedded
          ? "border-0 shadow-none"
          : "max-h-[calc(100dvh-8rem)] border-border/70",
      )}
    >
      {!embedded ? (
        <div className="flex shrink-0 items-center justify-between border-b bg-muted/30 p-4">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-xl bg-primary text-primary-foreground">
              <ShoppingBasket aria-hidden="true" className="size-5" />
            </span>
            <div>
              <h2 className="font-bold">سفارش جاری</h2>
              <p className="mt-0.5 text-xs text-muted-foreground" role="status">
                {cartQuantity > 0
                  ? `${formatLocalizedNumber(cartQuantity, { locale })} آیتم انتخاب شده`
                  : "هنوز آیتمی انتخاب نشده"}
              </p>
            </div>
          </div>
          {cartQuantity > 0 ? (
            <Badge variant="secondary">
              {formatLocalizedNumber(cartQuantity, { locale })}
            </Badge>
          ) : null}
        </div>
      ) : null}

      {cartLines.length > 0 ? (
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>
          <div
            className={cn(
              "space-y-2 overflow-y-auto overscroll-contain",
              embedded ? "max-h-60 pb-4" : "max-h-72 p-4",
            )}
          >
            {cartLines.map((line) => (
              <div
                className="rounded-xl border bg-background p-3"
                key={line.key}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{line.item.name}</p>
                    {line.summary ? <p className="mt-1 break-words text-xs leading-6 text-muted-foreground">{line.summary}</p> : null}
                    {line.item.modifierGroups?.length ? <button className="min-h-11 text-xs text-primary underline" disabled={isPending} onClick={() => onEdit(line)} type="button">تغییر انتخاب‌ها</button> : null}
                    <p className="mt-1 text-xs font-medium text-muted-foreground">
                      {formatMoney(line.priceInCents * line.quantity)}
                    </p>
                  </div>
                  <Button
                    aria-label={`حذف ${line.item.name}`}
                    className="size-11 shrink-0 touch-manipulation text-destructive hover:text-destructive"
                    onClick={() => onQuantityChange(line.key, 0)}
                    size="icon"
                    type="button"
                    variant="ghost"
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                  </Button>
                </div>
                <div className="mt-2">
                  <QuantityStepper
                    onChange={(quantityValue) =>
                      onQuantityChange(line.key, quantityValue)
                    }
                    quantity={line.quantity}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className={cn("space-y-4 border-t", embedded ? "pt-4" : "p-4")}>
            {(takeawayEnabled || deliveryEnabled) ? (
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold">نوع تحویل</legend>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    ["DINE_IN", "سرو در محل"],
                    ...(takeawayEnabled ? [["TAKEAWAY", "بیرون‌بر"]] as const : []),
                    ...(deliveryEnabled ? [["DELIVERY", "ارسال"]] as const : []),
                  ] as const).map(([value, label]) => (
                    <label className={cn("flex min-h-12 cursor-pointer touch-manipulation items-center justify-center rounded-lg border px-2 text-center text-xs font-semibold", fulfillmentType === value ? "border-primary bg-primary/10 text-primary" : "bg-background")} key={value}>
                      <input checked={fulfillmentType === value} className="sr-only" name={`${idPrefix}-fulfillment`} onChange={() => onFulfillmentChange(value)} type="radio" />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor={`${idPrefix}-pos-table`}>میز سفارش</Label>
              <select
                className="h-12 w-full cursor-pointer rounded-lg border bg-background px-3 text-sm outline-none transition focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20"
                id={`${idPrefix}-pos-table`}
                disabled={fulfillmentType !== "DINE_IN"}
                onChange={(event) => onTableChange(event.target.value)}
                value={tableId}
              >
                <option value="">بدون میز / سفارش حضوری</option>
                {tables.map((table) => (
                  <option key={table.id} value={table.id}>
                    {table.name} · {table.code}
                  </option>
                ))}
              </select>
            </div>

            {fulfillmentType === "DELIVERY" ? (
              <div className="space-y-3 rounded-xl border p-3">
                <div className="space-y-2">
                  <Label htmlFor={`${idPrefix}-delivery-phone`}>موبایل مشتری برای هماهنگی ارسال</Label>
                  <Input dir="ltr" id={`${idPrefix}-delivery-phone`} inputMode="tel" maxLength={20} onChange={(event) => onCustomerPhoneChange(event.target.value)} pattern="(?:09\d{9}|\+989\d{9}|989\d{9})" required value={customerPhone} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${idPrefix}-delivery-address`}>نشانی دقیق تحویل</Label>
                  <textarea className="min-h-20 w-full rounded-lg border bg-background p-3 text-sm" id={`${idPrefix}-delivery-address`} maxLength={300} minLength={5} onChange={(event) => onDeliveryAddressChange(event.target.value)} required value={deliveryAddress} />
                </div>
                {deliveryOptions}
              </div>
            ) : null}

            <details className="group rounded-xl border bg-muted/20">
              <summary className="flex min-h-12 cursor-pointer touch-manipulation list-none items-center justify-between gap-3 px-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span>نام مشتری و توضیحات</span>
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="space-y-4 border-t p-3">
                {fulfillmentType !== "DELIVERY" ? (
                  <div className="space-y-2">
                    <Label htmlFor={`${idPrefix}-pos-customer-phone`}>شماره موبایل مشتری (اختیاری)</Label>
                    <Input
                      dir="ltr"
                      id={`${idPrefix}-pos-customer-phone`}
                      inputMode="tel"
                      maxLength={20}
                      onChange={(event) => onCustomerPhoneChange(event.target.value)}
                      pattern="(?:09\d{9}|\+989\d{9}|989\d{9})"
                      placeholder="09123456789"
                      value={customerPhone}
                    />
                    <p className="text-xs text-muted-foreground">برای شناسایی خریدهای بعدی در باشگاه مشتریان؛ پیام تبلیغاتی خودکار ارسال نمی‌شود.</p>
                  </div>
                ) : null}
                <div className="space-y-2">
                  <Label htmlFor={`${idPrefix}-pos-customer-name`}>
                    نام مشتری (اختیاری)
                  </Label>
                  <Input
                    className="h-12"
                    id={`${idPrefix}-pos-customer-name`}
                    maxLength={80}
                    onChange={(event) => onCustomerNameChange(event.target.value)}
                    placeholder="مثلاً آقای رضایی"
                    value={customerName}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${idPrefix}-pos-note`}>
                    توضیحات سفارش (اختیاری)
                  </Label>
                  <textarea
                    className="min-h-24 w-full resize-y rounded-lg border bg-background px-3 py-2 text-sm outline-none transition placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20"
                    id={`${idPrefix}-pos-note`}
                    maxLength={500}
                    onChange={(event) => onNoteChange(event.target.value)}
                    placeholder="بدون پیاز، بسته‌بندی جدا و..."
                    value={note}
                  />
                </div>
              </div>
            </details>

            {customerBenefits}
            <div className="rounded-xl bg-muted/40 p-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm text-muted-foreground">مبلغ قابل ثبت</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatLocalizedNumber(cartQuantity, { locale })} آیتم
                  </p>
                </div>
                <strong className="text-xl tracking-tight">
                  {formatMoney(cartTotal)}
                </strong>
              </div>
            </div>

            {cartTotal > 0 ? <fieldset className="space-y-2">
              <legend className="text-sm font-semibold">وضعیت دریافت وجه</legend>
              <div className={cn("grid gap-2", canHandlePayments ? "grid-cols-3" : "grid-cols-1")}>
                {([
                  ["UNPAID", "بعداً"],
                  ...(canHandlePayments ? [["CASH", "نقدی"], ["CARD", "کارتخوان"]] as const : []),
                ] as const).map(([method, label]) => (
                  <label className={cn(
                    "flex min-h-12 cursor-pointer touch-manipulation items-center justify-center rounded-lg border px-2 text-center text-sm font-semibold transition-colors",
                    paymentMethod === method ? "border-primary bg-primary/10 text-primary" : "bg-background hover:border-primary/40",
                  )} key={method}>
                    <input
                      checked={paymentMethod === method}
                      className="sr-only"
                      name={`${idPrefix}-payment-method`}
                      onChange={() => onPaymentMethodChange(method)}
                      type="radio"
                      value={method}
                    />
                    {label}
                  </label>
                ))}
              </div>
              {canHandlePayments ? <p className="text-xs leading-5 text-muted-foreground">
                نقدی و کارتخوان را فقط پس از دریافت واقعی وجه انتخاب کنید؛ کارتخوان در این صفحه به دستگاه متصل نیست.
              </p> : null}
            </fieldset> : <p className="text-sm text-primary" role="status">تسویه با پاداش؛ دریافت وجه لازم نیست.</p>}

            <Button
              className="h-14 w-full touch-manipulation text-base font-bold"
              disabled={isPending || !rewardEligible}
              type="submit"
            >
              {isPending ? (
                <Loader2 aria-hidden="true" className="size-5 animate-spin" />
              ) : (
                <ClipboardCheck aria-hidden="true" className="size-5" />
              )}
              {isPending ? "در حال ثبت سفارش..." : "ثبت و ارسال به آشپزخانه"}
            </Button>
          </div>
        </form>
      ) : (
        <div className="grid min-h-72 flex-1 place-items-center p-6 text-center">
          <div>
            <span className="mx-auto grid size-16 place-items-center rounded-full bg-muted text-muted-foreground">
              <ShoppingBasket aria-hidden="true" className="size-8" />
            </span>
            <p className="mt-4 font-semibold">سبد سفارش خالی است</p>
            <p className="mt-1 max-w-56 text-sm leading-6 text-muted-foreground">
              از منوی کنار صفحه، آیتم موردنظر مشتری را انتخاب کنید.
            </p>
          </div>
        </div>
      )}
    </Card>
  );
}

function QuantityStepper({
  onChange,
  quantity,
}: {
  onChange: (quantity: number) => void;
  quantity: number;
}) {
  return (
    <div className="grid h-12 w-full grid-cols-[3rem_minmax(2rem,1fr)_3rem] overflow-hidden rounded-lg border bg-background">
      <button
        aria-label="افزایش تعداد"
        className="grid cursor-pointer touch-manipulation place-items-center border-l text-primary transition-colors hover:bg-primary/10 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-40"
        disabled={quantity >= 99}
        onClick={() => onChange(quantity + 1)}
        type="button"
      >
        <Plus aria-hidden="true" className="size-5" />
      </button>
      <span
        aria-live="polite"
        className="grid place-items-center text-base font-bold tabular-nums"
      >
        {quantity}
      </span>
      <button
        aria-label={quantity === 1 ? "حذف آیتم" : "کاهش تعداد"}
        className="grid cursor-pointer touch-manipulation place-items-center border-r text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:bg-muted"
        onClick={() => onChange(quantity - 1)}
        type="button"
      >
        {quantity === 1 ? (
          <Trash2 aria-hidden="true" className="size-4" />
        ) : (
          <Minus aria-hidden="true" className="size-5" />
        )}
      </button>
    </div>
  );
}
