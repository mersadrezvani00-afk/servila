"use client";

import {useState} from "react";
import {stationTickets} from "@/lib/print-stations";
import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatDisplayLabel, formatLocalizedDateTime, formatOrderMoney } from "@/lib/localization";
import { formatReceiptLine, formatReceiptTotals, summarizeOrderReceipt } from "@/lib/order-payment-summary";
import type { DashboardOrder, DashboardOrderRestaurant } from "./order-shared";

type PrintTemplate = "full" | "kitchen" | "receipt";
type PrintableOrder = Pick<DashboardOrder, "orderNumber" | "fulfillmentType" | "deliveryAddress" | "customerPhone" | "note" | "discountInCents" | "currency" | "totalInCents" | "createdAt" | "table" | "items" | "payments"> & { status: string };
type PrintableRestaurant = Pick<DashboardOrderRestaurant, "name" | "locale" | "timezone">;

export function BulkPrintOrdersButton({
  orders,
  restaurant,
}: {
  orders: DashboardOrder[];
  restaurant: DashboardOrderRestaurant;
}) {
  function printOrders() {
    if (orders.length === 0) return;
    const printWindow = window.open("", "_blank", "width=520,height=760");
    if (!printWindow) return;

    printWindow.document.write(buildBulkPrintHtml(orders, restaurant));
    printWindow.document.close();
    printWindow.focus();
    window.setTimeout(() => {
      printWindow.print();
      printWindow.close();
    }, 250);
  }

  return (
    <Button
      disabled={orders.length === 0}
      onClick={printOrders}
      size="sm"
      type="button"
      variant="outline"
    >
      <Printer className="size-4" />
      چاپ گروهی ({orders.length})
    </Button>
  );
}

export function PrintOrderButton({
  order,
  restaurant,
  template,
  label,
  variant = "outline",
  trackingHref,
}: {
  order: PrintableOrder;
  restaurant: PrintableRestaurant;
  template: PrintTemplate;
  label: string;
  variant?: "default" | "outline" | "secondary" | "ghost";
  trackingHref?: string | null;
}) {
  const [failed,setFailed]=useState(false);
  const stations=template==="kitchen"?stationTickets(order.items):[];
  async function printOrder(station?:typeof stations[number]) {
    const printWindow = window.open("", "_blank", "width=420,height=720");
    setFailed(!printWindow);
    if (!printWindow) return;

    let trackingQr: string | undefined;
    if (template === "receipt" && trackingHref) {
      try {
        const { toDataURL } = await import("qrcode");
        trackingQr = await toDataURL(new URL(trackingHref, window.location.origin).href, { margin: 4, width: 192 });
      } catch {
        // A failed QR must not prevent printing the financial receipt.
      }
    }
    if (printWindow.closed) return;
    printWindow.document.write(buildPrintHtml({ order: station?{...order,items:station.items}:order, restaurant, template, trackingQr,stationName:station?.name }));
    printWindow.document.close();
    printWindow.focus();
    window.setTimeout(() => {
      printWindow.print();
      printWindow.close();
    }, 250);
  }

  return (
    <>
    <Button onClick={()=>void printOrder()} size="sm" type="button" variant={variant}>
      <Printer className="size-4" />
      {label}
    </Button>
    {stations.length>1 && <details className="text-sm"><summary className="cursor-pointer p-2">چاپ جداگانهٔ دسته‌ها</summary><div className="flex flex-wrap gap-2">{stations.map(station=><Button key={station.id} type="button" size="sm" variant="outline" onClick={()=>void printOrder(station)}>چاپ {station.name}</Button>)}</div><p>چاپگر مقصد را در پنجرهٔ چاپ انتخاب کنید.</p></details>}
    {failed && <span role="alert">پنجرهٔ چاپ مسدود شد. باز شدن پنجره را مجاز کنید و دوباره بزنید.</span>}
    </>
  );
}

function buildPrintHtml({
  order,
  restaurant,
  template,
  trackingQr,
  stationName,
}: {
  stationName?:string;
  order: PrintableOrder;
  restaurant: PrintableRestaurant;
  template: PrintTemplate;
  trackingQr?: string;
}) {
  const title =
    template === "kitchen" ? "تیکت "+(stationName??"آشپزخانه") : template === "receipt" ? "رسید" : "سفارش کامل";
  const showPrices = template !== "kitchen";
  const pageSize = template === "full" ? "A5" : template === "receipt" ? "58mm auto" : "80mm auto";
  const ticketWidth = template === "full" ? "140mm" : template === "receipt" ? "54mm" : "76mm";
  const money = (value: number) => formatOrderMoney(value, { currency: order.currency, locale: restaurant.locale });
  const itemsHtml = order.items
    .map(
      (item) => `
        <tr>
          <td>${escapeHtml(String(item.quantity))}× ${escapeHtml(item.itemNameSnapshot)}</td>
          ${showPrices ? `<td>${escapeHtml(money(item.totalPriceInCents))}</td>` : ""}
        </tr>
        ${item.itemNotes ? `<tr><td colspan="2" class="note">یادداشت: ${escapeHtml(item.itemNotes)}</td></tr>` : ""}
      `,
    )
    .join("");
  const receiptHtml = template === "receipt" ? buildReceiptHtml(order, restaurant) : "";

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)} #${escapeHtml(String(order.orderNumber))}</title>
  <style>
    @page { size: ${pageSize}; margin: ${template === "full" ? "10mm" : "3mm"}; }
    * { box-sizing: border-box; }
    body { color: #000; font-family: Arial, sans-serif; font-size: 12px; line-height: 1.45; margin: 0; }
    .ticket { max-width: ${ticketWidth}; margin: 0 auto; }
    .center { text-align: center; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    h2 { font-size: 15px; margin: 12px 0 6px; border-top: 1px dashed #000; padding-top: 8px; }
    .meta { border-top: 1px dashed #000; border-bottom: 1px dashed #000; margin: 10px 0; padding: 8px 0; }
    .row { display: flex; justify-content: space-between; gap: 10px; margin: 3px 0; }
    table { border-collapse: collapse; width: 100%; }
    td { border-bottom: 1px dotted #999; padding: 5px 0; vertical-align: top; }
    td:last-child { text-align: left; white-space: nowrap; }
    .note { color: #000; font-size: 11px; padding-top: 0; }
    .total { border-top: 1px dashed #000; font-size: 14px; font-weight: 700; margin-top: 10px; padding-top: 8px; }
    .receipt-totals { margin-top: 10px; border-top: 1px dashed #000; padding-top: 5px; }
    .receipt-entry { border-bottom: 1px dotted #999; padding-bottom: 4px; }
    .receipt-entry small { display: block; color: #333; }
    .receipt-entry strong { white-space: nowrap; }
    .receipt-qr { margin: 12px 0 0; border-top: 1px dashed #000; padding-top: 8px; break-inside: avoid; }
    .receipt-qr img { display: block; width: 34mm; height: 34mm; margin: 3px auto; }
    .no-print { display: none; }
  </style>
</head>
<body>
  <main class="ticket">
    <div class="center">
      <h1>${escapeHtml(restaurant.name)}</h1>
      <div>${escapeHtml(title)}</div>
    </div>
    <section class="meta">
      <div class="row"><span>سفارش</span><strong>#${escapeHtml(String(order.orderNumber))}</strong></div>
      <div class="row"><span>وضعیت</span><strong>${escapeHtml(formatDisplayLabel(order.status))}</strong></div>
      <div class="row"><span>نوع تحویل</span><strong>${escapeHtml(order.fulfillmentType ? formatDisplayLabel(order.fulfillmentType) : order.table ? "سرو در محل" : "بدون میز")}</strong></div>
      <div class="row"><span>میز</span><strong>${escapeHtml(order.table ? `${order.table.name} / ${order.table.code}` : "-")}</strong></div>
      ${order.fulfillmentType === "DELIVERY" && order.deliveryAddress ? `<div><strong>آدرس ارسال:</strong> ${escapeHtml(order.deliveryAddress)}</div>${order.customerPhone ? `<div><strong>شماره تماس:</strong> ${escapeHtml(order.customerPhone)}</div>` : ""}` : ""}
      <div class="row"><span>زمان</span><strong>${escapeHtml(formatLocalizedDateTime(order.createdAt, { locale: restaurant.locale, timeZone: restaurant.timezone }))}</strong></div>
    </section>
    <h2>آیتم‌ها</h2>
    <table>${itemsHtml}</table>
    ${order.note ? `<h2>یادداشت سفارش</h2><p>${escapeHtml(order.note)}</p>` : ""}
    ${showPrices && (order.discountInCents ?? 0) > 0 ? `<div class="row"><span>تخفیف باشگاه مشتریان</span><span>${escapeHtml(money(order.discountInCents!))}</span></div>` : ""}
    ${
      template === "full"
        ? `<div class="row total"><span>جمع کل</span><span>${escapeHtml(money(order.totalInCents))}</span></div>`
        : ""
    }
    ${receiptHtml}
    ${template === "receipt" && trackingQr ? `<div class="center receipt-qr"><strong>پیگیری و بازخورد پس از تحویل</strong><img alt="کد خصوصی پیگیری سفارش" src="${escapeHtml(trackingQr)}"><small>این کد را خصوصی نگه دارید.</small></div>` : ""}
  </main>
</body>
</html>`;
}

function buildReceiptHtml(order: PrintableOrder, restaurant: PrintableRestaurant) {
  const receipt = summarizeOrderReceipt(order);
  const totals = formatReceiptTotals(receipt, restaurant.locale).map(({ label, value }) =>
    `<div class="row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`,
  ).join("");
  const entries = receipt.lines.flatMap(line => formatReceiptLine(line, restaurant.locale, restaurant.timezone)).map(({ label, amount, date }) =>
    `<div class="row receipt-entry"><span>${escapeHtml(label)}${date ? `<small>${escapeHtml(date)}</small>` : ""}</span><strong>${escapeHtml(amount)}</strong></div>`,
  ).join("");

  return `<section class="receipt-totals">${totals}</section><h2>دریافت‌ها و برگشت‌ها</h2>${entries || "<p>دریافتی ثبت نشده است.</p>"}`;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function buildBulkPrintHtml(
  orders: DashboardOrder[],
  restaurant: DashboardOrderRestaurant,
) {
  const documents = orders.map((order) =>
    buildPrintHtml({ order, restaurant, template: "full" }),
  );
  const style = documents[0]?.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
  const tickets = documents
    .map((document) => document.match(/<body>([\s\S]*?)<\/body>/)?.[1] ?? "")
    .join("");

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>چاپ گروهی سفارش‌ها</title>
  <style>${style}
    .ticket { break-after: page; page-break-after: always; }
    .ticket:last-child { break-after: auto; page-break-after: auto; }
  </style>
</head>
<body>${tickets}</body>
</html>`;
}
