"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Eye, Loader2, X } from "lucide-react";

import { updateOrderStatus } from "@/app/kitchen/actions";
import { Badge } from "@/components/ui/badge";
import { ExportCsvButton } from "@/components/dashboard/export-csv-button";
import { Button } from "@/components/ui/button";
import { PersianDatePicker } from "@/components/ui/persian-date-picker";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast-provider";
import { formatDisplayLabel, formatLocalizedDateTime, formatLocalizedNumber, formatMoneyFromMinorUnits, formatOrderMoney } from "@/lib/localization";
import type { DashboardOrder, DashboardOrderRestaurant, DashboardOrderStatus } from "./order-shared";
import { canCancelFromManagement } from "./order-shared";
import { OrderLiveAlert } from "./order-live-alert";
import { isReceiptPayment, orderPaymentSummary, summarizeOrderReceipt } from "@/lib/order-payment-summary";
import { OrderReceiptRows, OrderReceiptTotals } from "./order-receipt-details";
import { BulkPrintOrdersButton, PrintOrderButton } from "./print-order-button";
import { formatTakeawayWindow } from "@/lib/takeaway-options";

type OrdersManagementProps = {
  permissions?: { cancelOrders: boolean; exports: boolean; payments?: boolean; exportCustomerContact?: boolean };
  canReadConversations: boolean;
  restaurant: DashboardOrderRestaurant & {
    tables: Array<{ id: string; name: string; code: string }>;
  };
  orders: DashboardOrder[];
  pagination: {
    page: number;
    pageSize: number;
    totalOrders: number;
    totalPages: number;
  };
  filters: {
    search: string;
    status: string;
    tableId: string;
    dateFrom: string;
    dateTo: string;
    currencyReview?: string;
    late?: string;
  };
};

const managementStatuses = [
  { value: "pending", label: "در انتظار" },
  { value: "preparing", label: "در حال آماده‌سازی" },
  { value: "ready", label: "آماده" },
  { value: "completed", label: "تکمیل‌شده" },
  { value: "rejected", label: "ردشده" },
  { value: "cancelled", label: "لغوشده" },
];

export function OrdersManagement({ restaurant, orders, pagination, filters, permissions, canReadConversations }: OrdersManagementProps) {
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const [isPending, startTransition] = useTransition();
  const toast = useToast();
  const selectedOrder = orders.find((order) => order.id === selectedOrderId);
  const selectedOrders = orders.filter((order) => selectedOrderIds.has(order.id));
  const exportSearchParams = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value) exportSearchParams.set(key, value);
  });
  const exportHref = `/api/dashboard/${restaurant.slug}/exports/orders${exportSearchParams.toString() ? `?${exportSearchParams.toString()}` : ""}`;
  const contactExportParams = new URLSearchParams(exportSearchParams);
  contactExportParams.set("contact", "1");

  function toggleOrderSelection(orderId: string) {
    setSelectedOrderIds((current) => {
      const next = new Set(current);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  }

  function toggleAllOrders() {
    setSelectedOrderIds((current) =>
      current.size === orders.length
        ? new Set()
        : new Set(orders.map((order) => order.id)),
    );
  }

  function cancelOrder(order: DashboardOrder) {
    const hasReceivedMoney = order.payments.some(payment => payment.status === "SUCCEEDED" && payment.amountInCents > 0);
    const note = hasReceivedMoney ? " دریافت‌های این سفارش برای پیگیری برگشت وجه در صندوق ثبت می‌شوند." : "";
    if (!window.confirm(`سفارش #${order.orderNumber} لغو شود؟${note}`)) return;

    startTransition(async () => {
      const formData = new FormData();
      formData.set("restaurantSlug", restaurant.slug);
      formData.set("orderId", order.id);
      formData.set("status", "CANCELLED");
      const result = await updateOrderStatus(formData);
      if (result.success) toast.success(result.message);
      else toast.error(result.message);
      if (result.success) window.location.reload();
    });
  }

  return (
    <div className="space-y-8">
      <OrderLiveAlert restaurantId={restaurant.id} restaurantSlug={restaurant.slug} />
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">مدیریت سفارش‌ها</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            مشاهده، فیلتر، چاپ و لغو سفارش‌های رستوران {restaurant.name}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {permissions?.exports !== false ? (
            <ExportCsvButton href={exportHref} label={`دانلود CSV (${formatLocalizedNumber(pagination.totalOrders, { locale: restaurant.locale })} سفارش)`} />
          ) : null}
          {permissions?.exports && permissions.exportCustomerContact ? (
            <ExportCsvButton href={`/api/dashboard/${restaurant.slug}/exports/orders?${contactExportParams}`} label="دانلود CSV با اطلاعات تماس" />
          ) : null}
          <Button asChild variant="outline">
            <Link href={`/kitchen/${restaurant.slug}`}>نمای آشپزخانه</Link>
          </Button>
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>فیلترها</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="grid gap-3 md:grid-cols-6" method="get">
            <input
              className="h-10 rounded-md border bg-background px-3 text-sm md:col-span-2"
              defaultValue={filters.search}
              name="search"
              placeholder="جست‌وجو با شماره، شناسه، میز"
            />
            <select className="h-10 rounded-md border bg-background px-3 text-sm" defaultValue={filters.status} name="status">
              <option value="">همه وضعیت‌ها</option>
              {managementStatuses.map((status) => (
                <option key={status.value} value={status.value}>
                  {status.label}
                </option>
              ))}
            </select>
            <select className="h-10 rounded-md border bg-background px-3 text-sm" defaultValue={filters.tableId} name="tableId">
              <option value="">همه میزها</option>
              {restaurant.tables.map((table) => (
                <option key={table.id} value={table.id}>
                  {table.name} / {table.code}
                </option>
              ))}
            </select>
            <PersianDatePicker defaultValue={filters.dateFrom} name="dateFrom" aria-label="از تاریخ" placeholder="از تاریخ (شمسی)" />
            <PersianDatePicker defaultValue={filters.dateTo} name="dateTo" aria-label="تا تاریخ" placeholder="تا تاریخ (شمسی)" />
            <div className="flex flex-wrap gap-3 md:col-span-6">
              <label className="inline-flex items-center gap-2 text-sm"><input name="currencyReview" type="checkbox" value="1" defaultChecked={filters.currencyReview === "1"} />واحد پول نامشخص</label>
              <label className="inline-flex items-center gap-2 text-sm"><input name="late" type="checkbox" value="1" defaultChecked={filters.late === "1"} />فقط سفارش‌های دیرکرده</label>
              <Button type="submit">اعمال فیلتر</Button>
              <Button asChild type="button" variant="outline">
                <Link href={`/dashboard/${restaurant.slug}/orders`}>پاک کردن</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <CardTitle>لیست سفارش‌ها</CardTitle>
          <div className="flex items-center gap-2">
            <BulkPrintOrdersButton orders={selectedOrders} restaurant={restaurant} />
            <Badge variant="outline">{formatLocalizedNumber(pagination.totalOrders, { locale: restaurant.locale })} سفارش</Badge>
          </div>
        </CardHeader>
        <CardContent>
          {orders.length > 0 ? (
            <div className="overflow-x-auto rounded-2xl border">
              <table className="w-full min-w-[980px] text-sm">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 text-right">
                      <input
                        aria-label="انتخاب همه سفارش‌های صفحه"
                        checked={orders.length > 0 && selectedOrderIds.size === orders.length}
                        onChange={toggleAllOrders}
                        type="checkbox"
                      />
                    </th>
                    <th className="px-4 py-3 text-right">سفارش</th>
                    <th className="px-4 py-3 text-right">نوع تحویل / میز</th>
                    <th className="px-4 py-3 text-right">وضعیت</th>
                    <th className="px-4 py-3 text-right">آیتم‌ها</th>
                    <th className="px-4 py-3 text-right">پرداخت</th>
                    <th className="px-4 py-3 text-right">مبلغ</th>
                    <th className="px-4 py-3 text-right">زمان</th>
                    <th className="px-4 py-3 text-right">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {orders.map((order) => (
                    <tr key={order.id}>
                      <td className="px-4 py-3">
                        <input
                          aria-label={`انتخاب سفارش ${order.orderNumber}`}
                          checked={selectedOrderIds.has(order.id)}
                          onChange={() => toggleOrderSelection(order.id)}
                          type="checkbox"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">#{formatLocalizedNumber(order.orderNumber, { locale: restaurant.locale })}</div>
                        <div className="text-xs text-muted-foreground" dir="ltr">{order.id}</div>
                      </td>
                      <td className="px-4 py-3">{order.fulfillmentType ? formatDisplayLabel(order.fulfillmentType) : order.table ? "سرو در محل" : "بدون میز"}{order.table ? ` · ${order.table.name} / ${order.table.code}` : ""}</td>
                      <td className="px-4 py-3"><StatusBadge status={order.status} /></td>
                      <td className="px-4 py-3">{formatLocalizedNumber(order.items.length, { locale: restaurant.locale })} آیتم</td>
                      <td className="px-4 py-3">
                        {orderPaymentSummary(order, order.currency).label}
                        {permissions?.payments !== false && orderPaymentSummary(order, order.currency).refundPending ? (
                          <Link className="mt-1 block text-xs text-primary underline" href={`/dashboard/${restaurant.slug}/pos/bills?order=${order.id}`}>مشاهده در صندوق</Link>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 font-medium">{formatOrderMoney(order.totalInCents, { currency: order.currency, locale: restaurant.locale })}</td>
                      <td className="px-4 py-3">
                        {formatLocalizedDateTime(order.createdAt, { locale: restaurant.locale, timeZone: restaurant.timezone })}
                        {order.takeawaySlot ? <p className="mt-1 text-xs text-primary">دریافت · {formatTakeawayWindow(order.takeawaySlot)}</p> : null}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-2">
                          <Button onClick={() => setSelectedOrderId(order.id)} size="sm" type="button" variant="outline">
                            <Eye className="size-4" />
                            مشاهده
                          </Button>
                          {canReadConversations ? <Button asChild size="sm" variant={order.unreadMessages ? "default" : "outline"}>
                            <Link href={`/dashboard/${restaurant.slug}/orders/${order.id}/conversation`}>
                              {order.unreadMessages ? `${order.unreadMessages.toLocaleString("fa-IR")} پیام خوانده‌نشده` : "گفت‌وگو"}
                            </Link>
                          </Button> : null}
                          {canReadConversations && order.needsChangeReview ? <Button asChild size="sm" variant="outline">
                            <Link href={`/dashboard/${restaurant.slug}/orders/${order.id}/conversation`}>درخواست اصلاح</Link>
                          </Button> : null}
                          <PrintOrderButton label="چاپ کامل" order={order} restaurant={restaurant} template="full" />
                          <PrintOrderButton label="تیکت آشپزخانه" order={order} restaurant={restaurant} template="kitchen" />
                          {permissions?.cancelOrders !== false && canCancelFromManagement(order.status) ? (
                            <Button disabled={isPending} onClick={() => cancelOrder(order)} size="sm" type="button" variant="destructive">
                              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                              لغو
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              سفارشی با این فیلترها پیدا نشد.
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              صفحه {formatLocalizedNumber(pagination.page, { locale: restaurant.locale })} از {formatLocalizedNumber(pagination.totalPages, { locale: restaurant.locale })}
            </p>
            <div className="flex gap-2">
              <Button asChild disabled={pagination.page <= 1} variant="outline">
                <Link href={pageHref(restaurant.slug, filters, pagination.page - 1)}>قبلی</Link>
              </Button>
              <Button asChild disabled={pagination.page >= pagination.totalPages} variant="outline">
                <Link href={pageHref(restaurant.slug, filters, pagination.page + 1)}>بعدی</Link>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {selectedOrder ? (
        <OrderDetailDialog
          onClose={() => setSelectedOrderId(null)}
          order={selectedOrder}
          restaurant={restaurant}
        />
      ) : null}
    </div>
  );
}

function OrderDetailDialog({
  order,
  restaurant,
  onClose,
}: {
  order: DashboardOrder;
  restaurant: DashboardOrderRestaurant;
  onClose: () => void;
}) {
  const receipt = summarizeOrderReceipt(order);
  const attempts = order.payments.filter(payment => !isReceiptPayment(payment));

  return (
    <div className="fixed inset-0 z-50 bg-black/40 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="ms-auto flex h-full max-w-2xl flex-col overflow-hidden rounded-3xl border bg-background shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b p-5">
          <div>
            <StatusBadge status={order.status} />
            <h2 className="mt-3 text-2xl font-semibold">سفارش #{formatLocalizedNumber(order.orderNumber, { locale: restaurant.locale })}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {order.fulfillmentType ? formatDisplayLabel(order.fulfillmentType) : order.table ? "سرو در محل" : "بدون میز"}{order.table ? ` · ${order.table.name} / ${order.table.code}` : ""} · {formatLocalizedDateTime(order.createdAt, { locale: restaurant.locale, timeZone: restaurant.timezone })}
              {order.takeawaySlot ? <span className="mt-1 block font-medium">بازهٔ دریافت · {formatTakeawayWindow(order.takeawaySlot)}</span> : null}
            </p>
          </div>
          <Button onClick={onClose} size="icon" type="button" variant="ghost">
            <X className="size-4" />
          </Button>
        </div>
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <div className="flex flex-wrap gap-2">
            <PrintOrderButton label="چاپ کامل" order={order} restaurant={restaurant} template="full" variant="default" />
            <PrintOrderButton label="تیکت آشپزخانه" order={order} restaurant={restaurant} template="kitchen" />
            <PrintOrderButton label="رسید" order={order} restaurant={restaurant} template="receipt" />
          </div>
          <section className="space-y-3">
            {order.items.map((item) => (
              <div className="rounded-2xl border p-4" key={item.id}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{formatLocalizedNumber(item.quantity, { locale: restaurant.locale })} × {item.itemNameSnapshot}</p>
                    <p className="mt-1 text-sm text-muted-foreground">قیمت واحد: {formatOrderMoney(item.unitPriceInCents, { currency: order.currency, locale: restaurant.locale })}</p>
                  </div>
                  <p className="font-semibold">{formatOrderMoney(item.totalPriceInCents, { currency: order.currency, locale: restaurant.locale })}</p>
                </div>
                {item.itemNotes ? <p className="mt-2 text-sm text-muted-foreground">{item.itemNotes}</p> : null}
              </div>
            ))}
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
              <h3 className="font-medium">یادداشت</h3>
              <p className="mt-2 text-sm text-muted-foreground">{order.note}</p>
            </section>
          ) : null}
          <section className="space-y-3 rounded-2xl border p-4">
            <h3 className="font-medium">رسید پرداخت</h3>
            <OrderReceiptTotals receipt={receipt} locale={restaurant.locale} />
            {receipt.lines.length ? <ul className="divide-y">
              {receipt.lines.map(line => <li className="py-2" key={line.payment.id}><OrderReceiptRows line={line} locale={restaurant.locale} timeZone={restaurant.timezone} /></li>)}
            </ul> : <p className="text-sm text-muted-foreground">دریافتی ثبت نشده است.</p>}
            {attempts.length ? <details className="text-sm text-muted-foreground">
              <summary className="cursor-pointer">تلاش‌های پرداخت</summary>
              <ul className="space-y-1 py-2">
                {attempts.map(payment => <li className="flex justify-between gap-3" key={payment.id}>
                  <span>{formatDisplayLabel(payment.provider)} · {formatDisplayLabel(payment.status)}</span>
                  <span>{formatMoneyFromMinorUnits(payment.amountInCents, { currency: payment.currency, locale: restaurant.locale })}</span>
                </li>)}
              </ul>
            </details> : null}
          </section>
        </div>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: DashboardOrderStatus }) {
  const className =
    status === "CANCELLED" || status === "REJECTED"
      ? "border-destructive-border bg-destructive-muted text-destructive"
      : status === "NEW" || status === "PLACED"
        ? "border-primary/20 bg-primary/10 text-primary"
        : "";

  return <Badge className={className} variant={status === "READY" || status === "COMPLETED" ? "default" : "outline"}>{formatDisplayLabel(status)}</Badge>;
}

function pageHref(
  restaurantSlug: string,
  filters: OrdersManagementProps["filters"],
  page: number,
) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value) params.set(key, value);
  });
  params.set("page", String(Math.max(1, page)));
  return `/dashboard/${restaurantSlug}/orders?${params.toString()}`;
}
