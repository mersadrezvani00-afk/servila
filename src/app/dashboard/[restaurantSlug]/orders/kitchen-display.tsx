"use client";

import type React from "react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Bell, Check, Clock3, Eye, Flame, Loader2, Maximize2, Minimize2, RefreshCw, Volume2, VolumeX, X } from "lucide-react";

import { updateOrderStatus } from "@/app/kitchen/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast-provider";
import { formatDisplayLabel, formatLocalizedDateTime, formatLocalizedNumber } from "@/lib/localization";
import { LATE_ORDER_MINUTES, type KdsOrderStatus } from "@/lib/kitchen-order-status";
import type { RealtimeEvent } from "@/lib/realtime";
import { formatTakeawayWindow, type TakeawayWindow } from "@/lib/takeaway-options";
import { useRealtimeSound } from "@/lib/use-realtime-sound";
import { cn } from "@/lib/utils";
import { PrintOrderButton } from "./print-order-button";

type KitchenOrderItem = {
  id: string;
  quantity: number;
  unitPriceInCents: number;
  totalPriceInCents: number;
  itemNameSnapshot: string;
  itemNotes: string | null;
};

type KitchenPayment = {
  id: string;
  amountInCents: number;
  currency: string;
  provider: string;
  status: string;
  createdAt: string;
};

type KitchenOrder = {
  id: string;
  orderNumber: number;
  status: KdsOrderStatus;
  statusEnteredAt: string | null;
  customerName: string | null;
  customerPhone: string | null;
  fulfillmentType: "DINE_IN" | "TAKEAWAY" | "DELIVERY" | null;
  kitchenReleaseAt?: string | null;
  takeawaySlot?: TakeawayWindow | null;
  deliveryAddress: string | null;
  note: string | null;
  subtotalInCents: number;
  taxInCents: number;
  serviceInCents: number;
  totalInCents: number;
  currency: string | null;
  createdAt: string;
  updatedAt: string;
  table: {
    id: string;
    name: string;
    code: string;
  } | null;
  items: KitchenOrderItem[];
  payments: KitchenPayment[];
};

type KitchenRestaurant = {
  id: string;
  name: string;
  slug: string;
  currency: string;
  locale: string;
  timezone: string;
};

type KitchenOrdersPayload = {
  permissions?: { cancelOrders: boolean };
  restaurant: KitchenRestaurant;
  orders: KitchenOrder[];
  syncedAt: string;
  nextReleaseAt?: string | null;
};

type ToastState = {
  type: "success" | "error" | "info";
  message: string;
} | null;

const columns = [
  {
    id: "new",
    title: "جدید",
    description: "سفارش‌های جدید",
    statuses: ["NEW", "PLACED"],
  },
  {
    id: "accepted",
    title: "پذیرفته‌شده",
    description: "سفارش‌های پذیرفته‌شده",
    statuses: ["ACCEPTED"],
  },
  {
    id: "preparing",
    title: "در حال آماده‌سازی",
    description: "در حال آماده‌سازی",
    statuses: ["PREPARING"],
  },
  {
    id: "ready",
    title: "آماده",
    description: "آماده سرو",
    statuses: ["READY"],
  },
] as const;

const fulfillmentFilters = ["all", "DINE_IN", "TAKEAWAY", "DELIVERY"] as const;
type FulfillmentFilter = (typeof fulfillmentFilters)[number];
type StreamState = "connecting" | "live" | "disconnected";
const orderEvents = ["order.created", "order.updated", "order.status_changed"] as const;
const STREAM_TIMEOUT_MS = 55_000;
const FALLBACK_REFRESH_MS = 30_000;

export function KitchenDisplay({
  initialData,
}: {
  initialData: KitchenOrdersPayload;
}) {
  const [data, setData] = useState(initialData);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [streamState, setStreamState] = useState<StreamState>("connecting");
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [fulfillmentFilter, setFulfillmentFilter] = useState<FulfillmentFilter>("all");
  const [highlightedOrderIds, setHighlightedOrderIds] = useState<Set<string>>(new Set());
  const [pendingScrollOrderId, setPendingScrollOrderId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.parse(initialData.syncedAt));
  const refreshSequence = useRef(0);
  const [isPending, startTransition] = useTransition();
  const globalToast = useToast();
  const {
    soundEnabled,
    soundUnlocked,
    toggleSound,
    testSound,
    playEventSound,
  } = useRealtimeSound();
  const playEventSoundRef = useRef(playEventSound);
  useEffect(() => { playEventSoundRef.current = playEventSound; }, [playEventSound]);

  const { id: restaurantId, slug: restaurantSlug } = data.restaurant;
  const visibleOrders = fulfillmentFilter === "all" ? data.orders : data.orders.filter(order => fulfillmentType(order) === fulfillmentFilter);
  const oldestId = visibleOrders[0]?.id;
  const selectedOrder = data.orders.find((order) => order.id === selectedOrderId) ?? null;

  const fetchOrders = useCallback(
    async (showError = false) => {
      const sequence = ++refreshSequence.current;
      setIsRefreshing(true);
      try {
        const response = await fetch(`/api/dashboard/${restaurantSlug}/orders`, {
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(15_000),
        });

        if (!response.ok) throw new Error("دریافت سفارش‌ها انجام نشد.");

        const payload = (await response.json()) as KitchenOrdersPayload;
        if (payload.restaurant?.id !== restaurantId || !Array.isArray(payload.orders) || !Number.isFinite(Date.parse(payload.syncedAt))) {
          throw new Error("پاسخ سفارش‌ها معتبر نیست.");
        }
        if (sequence === refreshSequence.current) {
          setData(payload);
          setRefreshFailed(false);
          setNow(Date.now());
        }
      } catch {
        if (sequence !== refreshSequence.current) return;
        setRefreshFailed(true);
        if (showError) globalToast.error("دریافت سفارش‌ها انجام نشد.");
      } finally {
        if (sequence === refreshSequence.current) setIsRefreshing(false);
      }
    },
    [restaurantId, restaurantSlug, globalToast],
  );

  useEffect(() => {
    const updateClock = () => setNow(Date.now());
    updateClock();
    const interval = window.setInterval(updateClock, 15_000);
    document.addEventListener("visibilitychange", updateClock);
    return () => {
      document.removeEventListener("visibilitychange", updateClock);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!data.nextReleaseAt) return;
    const delay = Math.max(0, Date.parse(data.nextReleaseAt) - Date.parse(data.syncedAt));
    if (!Number.isFinite(delay)) return;
    const due = Date.now() + delay;
    const refreshAtRelease = () => {
      if (!document.hidden && navigator.onLine && Date.now() >= due) void fetchOrders();
    };
    const timer = window.setTimeout(refreshAtRelease, Math.min(delay, 2_147_483_647));
    const retry = window.setInterval(refreshAtRelease, 15_000);
    document.addEventListener("visibilitychange", refreshAtRelease);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(retry);
      document.removeEventListener("visibilitychange", refreshAtRelease);
    };
  }, [data.nextReleaseAt, data.syncedAt, fetchOrders]);

  useEffect(() => {
    let source: EventSource | undefined;
    let lastSignal = Date.now(), lastFallback = lastSignal, connected = false;
    let eventRefresh: ReturnType<typeof setTimeout> | undefined;
    const highlights = new Map<string, ReturnType<typeof setTimeout>>();

    function disconnect() {
      source?.close();
      source = undefined;
      connected = false;
      setStreamState("disconnected");
    }

    function connect() {
      lastSignal = Date.now();
      const stream = new EventSource(`/api/dashboard/${restaurantSlug}/orders/stream`);
      source = stream;

      function markLive() {
        lastSignal = Date.now();
        connected = true;
        setStreamState("live");
      }

      stream.onopen = () => {
        if (source !== stream) return;
        markLive();
        void fetchOrders();
      };
      stream.onerror = () => {
        if (source !== stream) return;
        connected = false;
        setStreamState("disconnected");
      };
      stream.addEventListener("realtime.heartbeat", () => {
        if (source === stream) markLive();
      });
      const handleOrderEvent = (event: MessageEvent<string>) => {
        if (source !== stream) return;
        let orderEvent: RealtimeEvent<{ orderId?: string; kitchenReleaseAt?: string }>;
        try { orderEvent = JSON.parse(event.data); } catch { return; }
        if (orderEvent?.restaurantId !== restaurantId || orderEvent.payload?.orderId !== orderEvent.entityId) return;
        markLive();
        clearTimeout(eventRefresh);
        eventRefresh = setTimeout(() => void fetchOrders(), 250);
        if (orderEvent.payload.kitchenReleaseAt && Date.parse(orderEvent.payload.kitchenReleaseAt) > Date.parse(orderEvent.timestamp)) return;
        void playEventSoundRef.current(orderEvent.eventId);
        setToast({ type: "info", message: orderEvent.type === "order.created" ? "سفارش جدید دریافت شد." : "سفارش به‌روزرسانی شد." });
        if (orderEvent.type === "order.created") {
          const id = orderEvent.entityId;
          setPendingScrollOrderId(id);
          setHighlightedOrderIds(current => new Set(current).add(id));
          clearTimeout(highlights.get(id));
          highlights.set(id, setTimeout(() => {
            highlights.delete(id);
            setHighlightedOrderIds(current => {
              const next = new Set(current);
              next.delete(id);
              return next;
            });
          }, 7000));
        }
      };
      orderEvents.forEach(event => stream.addEventListener(event, handleOrderEvent as EventListener));
    }

    function checkConnection() {
      if (!navigator.onLine || document.visibilityState === "hidden") return;
      const checkedAt = Date.now();
      if (source && checkedAt - lastSignal >= STREAM_TIMEOUT_MS) disconnect();
      if (!source) connect();
      if (!connected && checkedAt - lastFallback >= FALLBACK_REFRESH_MS) {
        lastFallback = checkedAt;
        void fetchOrders();
      }
    }

    if (navigator.onLine) connect();
    else disconnect();
    const monitor = window.setInterval(checkConnection, 5_000);
    window.addEventListener("online", checkConnection);
    window.addEventListener("offline", disconnect);
    document.addEventListener("visibilitychange", checkConnection);

    return () => {
      source?.close();
      source = undefined;
      clearTimeout(eventRefresh);
      highlights.forEach(timeout => clearTimeout(timeout));
      window.clearInterval(monitor);
      window.removeEventListener("online", checkConnection);
      window.removeEventListener("offline", disconnect);
      document.removeEventListener("visibilitychange", checkConnection);
    };
  }, [restaurantId, restaurantSlug, fetchOrders]);

  useEffect(() => {
    if (!pendingScrollOrderId) return;
    if (!data.orders.some(order => order.id === pendingScrollOrderId)) return;
    document.querySelector<HTMLElement>(
      `[data-kitchen-order-id="${CSS.escape(pendingScrollOrderId)}"]`,
    )?.scrollIntoView({ behavior: "smooth", block: "center" });
    setPendingScrollOrderId(null);
  }, [data.orders, pendingScrollOrderId]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  function submitStatusChange(orderId: string, status: KdsOrderStatus) {
    if (status === "CANCELLED" || status === "REJECTED") {
      const order = data.orders.find(order => order.id === orderId);
      if (!order) return;
      const paid = order.payments.some(payment => payment.status === "SUCCEEDED" && payment.amountInCents > 0);
      const note = paid ? " دریافت‌های این سفارش برای پیگیری برگشت وجه در صندوق ثبت می‌شوند." : "";
      if (!window.confirm(`سفارش #${order.orderNumber} ${status === "REJECTED" ? "رد" : "لغو"} شود؟${note}`)) return;
    }
    startTransition(async () => {
      const formData = new FormData();
      formData.set("restaurantSlug", data.restaurant.slug);
      formData.set("orderId", orderId);
      formData.set("status", status);

      const result = await updateOrderStatus(formData);
      setToast({ type: result.success ? "success" : "error", message: result.message });
      if (result.success) globalToast.success(result.message);
      else globalToast.error(result.message);
      if (result.success) await fetchOrders();
    });
  }

  async function toggleFullscreen() {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
      setIsFullscreen(true);
      return;
    }

    await document.exitFullscreen();
    setIsFullscreen(false);
  }

  const isLive = streamState === "live" && !refreshFailed;
  const connectionLabel = streamState === "disconnected" ? "اتصال زنده قطع است"
    : refreshFailed ? "دریافت سفارش‌ها ناموفق بود"
      : streamState === "live" ? "اتصال زنده فعال است" : "در حال اتصال به سفارش‌ها";

  return (
    <div className="space-y-6">
      {toast ? <ToastMessage toast={toast} /> : null}
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">نمایشگر سفارش‌های {data.restaurant.name}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <span className={cn("inline-flex items-center gap-2 font-medium", isLive ? "text-success" : "text-warning")} role="status">
              <span aria-hidden="true" className={cn("size-2 rounded-full", isLive ? "bg-success" : "bg-warning")} />
              {connectionLabel}
            </span>
            <span className="text-muted-foreground">آخرین دریافت موفق · <time dateTime={data.syncedAt}>{formatLocalizedDateTime(data.syncedAt, { locale: data.restaurant.locale, timeZone: data.restaurant.timezone })}</time></span>
            {data.nextReleaseAt ? <span className="text-muted-foreground">آماده‌سازی پیش‌سفارش بعدی · <time dateTime={data.nextReleaseAt}>{formatLocalizedDateTime(data.nextReleaseAt, { timeZone: data.restaurant.timezone })}</time></span> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={toggleSound} type="button" variant="outline">
            {soundEnabled ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
            {soundEnabled ? "صدا روشن" : "صدا خاموش"}
          </Button>
          <Button
            disabled={!soundEnabled}
            onClick={() => void testSound()}
            type="button"
            variant="outline"
          >
            تست صدا
          </Button>
          <Button onClick={toggleFullscreen} type="button" variant="secondary">
            {isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            {isFullscreen ? "خروج از تمام‌صفحه" : "تمام‌صفحه"}
          </Button>
          <Button disabled={isRefreshing} onClick={() => void fetchOrders(true)} type="button" variant="outline">
            {isRefreshing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            به‌روزرسانی
          </Button>
        </div>
      </section>
      <p className={cn("text-xs text-warning", (!soundEnabled || soundUnlocked) && "invisible")}>
        برای فعال‌شدن صدای اعلان، یک‌بار روی صفحه کلیک کنید.
      </p>

      <div aria-label="نوع تحویل" className="flex flex-wrap gap-2" role="group">
        {fulfillmentFilters.map(filter => (
          <Button aria-pressed={fulfillmentFilter === filter} key={filter} onClick={() => setFulfillmentFilter(filter)} size="sm" type="button" variant={fulfillmentFilter === filter ? "default" : "outline"}>
            {filter === "all" ? "همهٔ سفارش‌ها" : formatDisplayLabel(filter)}
          </Button>
        ))}
      </div>

      <section className="grid gap-4 xl:grid-cols-4">
        {columns.map((column) => {
          const orders = visibleOrders.filter((order) => (column.statuses as readonly string[]).includes(order.status));
          return (
            <Card className="h-fit min-h-64" key={column.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <CardTitle>{column.title}</CardTitle>
                    <CardDescription>{column.description}</CardDescription>
                  </div>
                  <Badge variant="outline">{formatLocalizedNumber(orders.length, { locale: data.restaurant.locale })}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {orders.length > 0 ? (
                  orders.map((order) => (
                    <OrderCard
                      highlighted={highlightedOrderIds.has(order.id)}
                      isPending={isPending}
                      key={order.id}
                      locale={data.restaurant.locale}
                      now={now}
                      oldestLabel={oldestId === order.id ? (fulfillmentFilter === "all" ? "قدیمی‌ترین سفارش باز" : "قدیمی‌ترین در این فیلتر") : undefined}
                      onOpen={() => setSelectedOrderId(order.id)}
                      onStatusChange={submitStatusChange}
                      canCancel={data.permissions?.cancelOrders !== false}
                      order={order}
                      restaurant={data.restaurant}
                      timeZone={data.restaurant.timezone}
                    />
                  ))
                ) : (
                  <div className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                    سفارش فعالی وجود ندارد.
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </section>

      {selectedOrder ? (
        <OrderDetailPanel
          locale={data.restaurant.locale}
          onClose={() => setSelectedOrderId(null)}
          order={selectedOrder}
          restaurant={data.restaurant}
          timeZone={data.restaurant.timezone}
        />
      ) : null}
    </div>
  );
}

function orderAge(start: number, now: number, locale: string) {
  const minutes = Math.max(0, Math.floor((now - start) / 60_000));
  const number = (value: number) => formatLocalizedNumber(value, { locale });
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return `${number(Math.floor(hours / 24))} روز${hours % 24 ? ` و ${number(hours % 24)} ساعت` : ""}`;
  if (hours) return `${number(hours)} ساعت${minutes % 60 ? ` و ${number(minutes % 60)} دقیقه` : ""}`;
  return minutes ? `${number(minutes)} دقیقه` : `کمتر از ${number(1)} دقیقه`;
}

function fulfillmentType(order: KitchenOrder) {
  return order.fulfillmentType ?? (order.table ? "DINE_IN" : null);
}

function fulfillmentLabel(order: KitchenOrder) {
  const type = fulfillmentType(order);
  return type ? formatDisplayLabel(type) : "نوع تحویل ثبت نشده";
}

function OrderCard({
  order,
  restaurant,
  locale,
  timeZone,
  now,
  oldestLabel,
  highlighted,
  isPending,
  onOpen,
  onStatusChange,
  canCancel,
}: {
  order: KitchenOrder;
  restaurant: KitchenRestaurant;
  locale: string;
  timeZone: string;
  now: number;
  oldestLabel?: string;
  highlighted: boolean;
  isPending: boolean;
  onOpen: () => void;
  onStatusChange: (orderId: string, status: KdsOrderStatus) => void;
  canCancel: boolean;
}) {
  const queueStart = Date.parse(order.kitchenReleaseAt ?? order.createdAt);
  const stageStart = order.statusEnteredAt ? Math.max(queueStart, Date.parse(order.statusEnteredAt)) : null;
  const late = now - queueStart >= LATE_ORDER_MINUTES * 60_000;

  return (
    <article
      data-kitchen-order-id={order.id}
      className={cn("rounded-2xl border bg-background p-4 shadow-sm transition",
        oldestLabel && "border-warning ring-1 ring-warning/35",
        highlighted && "animate-pulse border-primary bg-primary/5 ring-2 ring-primary/30")}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">سفارش #{formatLocalizedNumber(order.orderNumber, { locale })}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{fulfillmentLabel(order)}</Badge>
            {order.table ? <span className="text-xs text-muted-foreground">میز {order.table.name} · <bdi>{order.table.code}</bdi></span> : null}
          </div>
        </div>
        <Badge className={badgeClassForStatus(order.status)} variant={badgeVariantForStatus(order.status)}>{formatDisplayLabel(order.status)}</Badge>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-medium"><Clock3 aria-hidden="true" className="size-4" />زمان انتظار · {orderAge(queueStart, now, locale)}</span>
        {late ? <Badge className="border-destructive-border bg-destructive-muted text-destructive" variant="outline">دیرکرد سفارش</Badge> : null}
        {oldestLabel ? <Badge className="border-warning-border bg-warning-muted text-warning" variant="outline">{oldestLabel}</Badge> : null}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {stageStart === null ? "زمان شروع مرحله ثبت نشده" : `زمان در این مرحله · ${orderAge(stageStart, now, locale)}`}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">ثبت سفارش · <time dateTime={order.createdAt}>{formatLocalizedDateTime(order.createdAt, { locale, timeZone })}</time></p>
      {order.takeawaySlot ? <p className="mt-1 text-sm font-medium text-primary">بازهٔ دریافت · {formatTakeawayWindow(order.takeawaySlot)}</p> : null}

      <div className="mt-4 space-y-2">
        {order.items.map((item) => (
          <div className="text-sm" key={item.id}>
            <p className="min-w-0 font-medium">
              {formatLocalizedNumber(item.quantity, { locale })} × {item.itemNameSnapshot}
            </p>
            {item.itemNotes ? <p className="mt-1 break-words text-sm text-muted-foreground">{item.itemNotes}</p> : null}
          </div>
        ))}
      </div>

      {order.note ? (
        <div className="mt-4 rounded-xl border bg-muted/30 p-3 text-sm">
          <p className="font-medium">یادداشت</p>
          <p className="mt-1 text-muted-foreground">{order.note}</p>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={onOpen} size="sm" type="button" variant="outline">
          <Eye className="size-4" />
          جزئیات
        </Button>
        <PrintOrderButton label="چاپ" order={order} restaurant={restaurant} template="kitchen" />
        {statusActions(order.status).filter(action => canCancel || !["CANCELLED", "REJECTED"].includes(action.status)).map((action) => (
          <Button
            disabled={isPending}
            key={action.status}
            onClick={() => onStatusChange(order.id, action.status)}
            size="sm"
            type="button"
            variant={action.variant}
          >
            {action.icon}
            {action.label}
          </Button>
        ))}
      </div>
    </article>
  );
}

function OrderDetailPanel({
  order,
  restaurant,
  locale,
  timeZone,
  onClose,
}: {
  order: KitchenOrder;
  restaurant: KitchenRestaurant;
  locale: string;
  timeZone: string;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="ms-auto flex h-full max-w-xl flex-col overflow-hidden rounded-3xl border bg-background shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b p-5">
          <div>
            <Badge className={badgeClassForStatus(order.status)} variant={badgeVariantForStatus(order.status)}>{formatDisplayLabel(order.status)}</Badge>
            <h2 className="mt-3 text-2xl font-semibold">سفارش #{formatLocalizedNumber(order.orderNumber, { locale })}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {fulfillmentLabel(order)}{order.table ? ` · میز ${order.table.name} · ${order.table.code}` : ""} · {formatLocalizedDateTime(order.createdAt, { locale, timeZone })}
            </p>
          </div>
          <Button onClick={onClose} size="icon" type="button" variant="ghost">
            <X className="size-4" />
          </Button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <div className="flex flex-wrap gap-2">
            <PrintOrderButton label="تیکت آشپزخانه" order={order} restaurant={restaurant} template="kitchen" variant="default" />
            <PrintOrderButton label="چاپ کامل" order={order} restaurant={restaurant} template="full" />
          </div>
          <section>
            <h3 className="font-medium">آیتم‌ها</h3>
            <div className="mt-3 space-y-3">
              {order.items.map((item) => (
                <div className="rounded-2xl border p-3" key={item.id}>
                  <p className="font-medium">
                    {formatLocalizedNumber(item.quantity, { locale })} × {item.itemNameSnapshot}
                  </p>
                  {item.itemNotes ? <p className="mt-2 text-sm text-muted-foreground">{item.itemNotes}</p> : null}
                </div>
              ))}
            </div>
          </section>

          {order.fulfillmentType === "DELIVERY" && order.deliveryAddress ? (
            <section className="rounded-2xl border bg-muted/30 p-4">
              <h3 className="font-medium">آدرس ارسال</h3>
              <p className="mt-2 text-sm">{order.deliveryAddress}</p>
              {order.customerPhone ? <p className="mt-1 text-sm" dir="ltr">{order.customerPhone}</p> : null}
            </section>
          ) : null}
          {order.note ? (
            <section className="rounded-2xl border bg-muted/30 p-4">
              <h3 className="font-medium">یادداشت سفارش</h3>
              <p className="mt-2 text-sm text-muted-foreground">{order.note}</p>
            </section>
          ) : null}

        </div>
      </div>
    </div>
  );
}

function ToastMessage({ toast }: { toast: NonNullable<ToastState> }) {
  return (
    <div
      className={`fixed left-4 top-4 z-[60] rounded-2xl border px-4 py-3 text-sm shadow-lg ${
        toast.type === "error"
          ? "border-destructive-border bg-destructive-muted text-destructive"
          : toast.type === "success"
            ? "border-primary/20 bg-primary/10 text-primary"
            : "border-primary/20 bg-primary/10 text-primary"
      }`}
    >
      {toast.message}
    </div>
  );
}

function badgeVariantForStatus(status: KdsOrderStatus) {
  if (status === "READY" || status === "COMPLETED") return "default";
  return "outline";
}

function badgeClassForStatus(status: KdsOrderStatus) {
  if (status === "REJECTED" || status === "CANCELLED") return "border-destructive-border bg-destructive-muted text-destructive";
  if (status === "NEW" || status === "PLACED") return "border-primary/20 bg-primary/10 text-primary";
  return "";
}

function statusActions(status: KdsOrderStatus): Array<{
  status: KdsOrderStatus;
  label: string;
  variant: "default" | "secondary" | "outline" | "destructive";
  icon: React.ReactNode;
}> {
  const cancel = { status: "CANCELLED", label: "لغو", variant: "destructive", icon: <X className="size-4" /> } as const;
  switch (status) {
    case "NEW":
    case "PLACED":
      return [
        { status: "ACCEPTED", label: "پذیرش", variant: "default", icon: <Check className="size-4" /> },
        { status: "REJECTED", label: "رد", variant: "destructive", icon: <X className="size-4" /> },
      ];
    case "ACCEPTED":
      return [{ status: "PREPARING", label: "شروع آماده‌سازی", variant: "secondary", icon: <Flame className="size-4" /> }, cancel];
    case "PREPARING":
      return [{ status: "READY", label: "آماده شد", variant: "default", icon: <Bell className="size-4" /> }, cancel];
    case "READY":
      return [{ status: "COMPLETED", label: "تکمیل", variant: "default", icon: <Check className="size-4" /> }, cancel];
    default:
      return [];
  }
}
