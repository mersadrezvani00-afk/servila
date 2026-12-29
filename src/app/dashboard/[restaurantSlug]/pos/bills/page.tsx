import Link from "next/link";
import {DeviceOverview} from "../devices/overview";
import { randomUUID } from "node:crypto";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ActionForm } from "@/components/ui/action-form";
import { prisma } from "@/lib/prisma";
import { requireKitchenAccess, requireAdminCrossTenantAccess } from "@/lib/tenant";
import { assertStaffPermission } from "@/lib/staff-permissions";
import { staffPermissions } from "@/lib/staff-permission-options";
import { readModifierGroups, type ModifierCartEntry } from "@/lib/menu-modifiers";
import { formatMoneyFromMinorUnits, formatOrderMoney, formatLocalizedDateTime, formatDisplayLabel } from "@/lib/localization";
import { qrCashBill, qrCashOrders } from "@/lib/qr-cash-bill";
import { canVoidPosBill } from "@/lib/kitchen-order-status";
import { orderPaymentReviewLabels, orderRefundReviewFilter, posReceiptRefundMethod, refundMethodLabels, refundReviewReason, summarizeOrderReceipt } from "@/lib/order-payment-summary";
import { getOpenBillIds, isCollectibleBill } from "@/lib/restaurant-followup";
import { orderTrackingHref } from "@/lib/customer-orders";
import { OrderReceiptRows, OrderReceiptTotals } from "../../orders/order-receipt-details";
import { PrintOrderButton } from "../../orders/print-order-button";
import { managePosBill } from "./actions";
import { BillEditForm, BillSplitForm, Common, Reason } from "./bill-controls";

export const dynamic = "force-dynamic";
export default async function PosBillsPage({ params, searchParams }: { params: Promise<{ restaurantSlug: string }>; searchParams: Promise<{ order?: string; review?: string; open?: string; page?: string }> }) {
  const { restaurantSlug } = await params, access = await requireKitchenAccess(restaurantSlug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("View POS bills", access.restaurant.id);
  await assertStaffPermission(access, "payments");
  const search = await searchParams;
  const filter = search.open === "1" ? "open" : search.review === "1" ? "review" : "all";
  return <FeatureGate feature="orders" restaurantId={access.restaurant.id} restaurantSlug={restaurantSlug}><Content access={access} orderId={search.order} filter={filter} requestedPage={Number(search.page)} /></FeatureGate>;
}
async function Content({ access, orderId, filter, requestedPage }: { access: Awaited<ReturnType<typeof requireKitchenAccess>>; orderId?: string; filter: "all" | "review" | "open"; requestedPage: number }) {
  const rid = access.restaurant.id, slug = access.restaurant.slug;
  const reviewOrders = orderRefundReviewFilter(rid);
  const openIds = filter === "open" ? await getOpenBillIds(rid) : [];
  const pageSize = 50;
  const totalPages = Math.max(1, Math.ceil(openIds.length / pageSize));
  const page = Number.isSafeInteger(requestedPage) ? Math.min(totalPages, Math.max(1, requestedPage)) : 1;
  const pageIds = openIds.slice((page - 1) * pageSize, page * pageSize);
  const openWhere = { id: { in: orderId ? openIds.filter(id => id === orderId) : pageIds } };
  const [restaurant, orders, membership] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({ where: { id: rid }, select: { name: true, locale: true, currency: true, timezone: true, tables: { where: { status: "ACTIVE" }, select: { id: true, name: true } }, menuItems: { where: { isAvailable: true, category: { isActive: true } }, select: { id: true, name: true, priceInCents: true, imageUrl: true, modifierGroups: true } } } }),
    prisma.order.findMany({
      where: { restaurantId: rid, ...(orderId ? { id: orderId } : {}), ...(filter === "open" ? openWhere : filter === "review" ? reviewOrders : { OR: [
        { payments: { some: { restaurantId: rid, providerPaymentId: { startsWith: "pos:" } } } },
        qrCashOrders(rid),
        reviewOrders,
        { payments: { some: { restaurantId: rid, posRefund: { isNot: null } } } },
      ] }) },
      include: { items: true, billParts: true, payments: { where: { restaurantId: rid }, include: { posRefund: true, posShift: { select: { openedAt: true } } } }, table: { select: { id: true, name: true, code: true } } },
      orderBy: filter === "all" ? [{ createdAt: "desc" }, { id: "desc" }] : [{ createdAt: "asc" }, { id: "asc" }], take: orderId ? 1 : pageSize,
    }),
    prisma.restaurantUser.findFirst({ where: { restaurantId: rid, userId: access.user.id, isActive: true }, select: { permissions: true } }),
  ]);
  const rights = staffPermissions(access.role, membership?.permissions);
  const receipts = orders.map(order => ({ order, qr: qrCashBill({ ...order, billPartCount: order.billParts.length }) }));
  const cashierIds = [...new Set(receipts.flatMap(({ order, qr }) => [
    order.refundFollowupUserId, ...(qr?.kind === "receipt" ? [qr.payment.receivedByUserId] : []),
    ...order.payments.map(payment => payment.posRefund?.actorUserId),
  ].filter((id): id is string => Boolean(id))))];
  const cashiers = cashierIds.length ? await prisma.user.findMany({ where: { id: { in: cashierIds } }, select: { id: true, name: true } }) : [];
  const cashierNames = new Map(cashiers.map(({ id, name }) => [id, name]));
  const date = (value: Date) => formatLocalizedDateTime(value, { timeZone: restaurant.timezone });
  const billsHref = `/dashboard/${slug}/pos/bills`;

  return <div className="space-y-6" dir="rtl"><header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">صورتحساب‌های صندوق</h1><p className="mt-2 text-sm text-muted-foreground">دریافت وجه سفارش QR، تسویهٔ مرحله‌ای و تقسیم صورتحساب‌های صندوق.</p></div>{rights.pos ? <Button asChild variant="outline"><Link href={`/dashboard/${slug}/pos`}>بازگشت به صندوق</Link></Button> : null}</header>
    {!access.isSuperAdmin && access.role !== "KITCHEN_STAFF" && <DeviceOverview key={rid} slug={slug}/>}
    <div className="flex flex-wrap gap-2">
      {!access.isSuperAdmin&&<Button asChild variant="outline"><Link href={`/dashboard/${slug}/pos/devices`}>تجهیزات صندوق</Link></Button>}
      <Button asChild variant={filter === "all" ? "default" : "outline"}><Link aria-current={filter === "all" ? "page" : undefined} href={billsHref}>همهٔ صورتحساب‌ها</Link></Button>
      <Button asChild variant={filter === "open" ? "default" : "outline"}><Link aria-current={filter === "open" ? "page" : undefined} href={`${billsHref}?open=1`}>دریافت‌های باز</Link></Button>
      <Button asChild variant={filter === "review" ? "default" : "outline"}><Link aria-current={filter === "review" ? "page" : undefined} href={`${billsHref}?review=1`}>پیگیری برگشت وجه</Link></Button>
    </div>
    <p className="rounded-xl border p-4 text-sm leading-7 text-muted-foreground">{filter === "open" ? `${openIds.length.toLocaleString("fa-IR")} صورتحساب با ماندهٔ قابل دریافت · قدیمی‌ترین اول.` : filter === "review" ? "۵۰ صورتحساب در انتظار پیگیری به ترتیب قدیمی‌تر نمایش داده می‌شود." : "آخرین ۵۰ صورتحساب نمایش داده می‌شود."} پس از جابه‌جایی واقعی وجه، دریافت یا روش برگشت را اینجا ثبت کنید.</p>
    {receipts.map(({ order, qr }) => {
      const isPos = order.payments.some(payment => payment.providerPaymentId?.startsWith("pos:"));
      const closed = order.status === "CANCELLED" || order.status === "REJECTED";
      const pendingRefunds = order.payments.filter(payment => refundReviewReason(order.status, payment));
      const pendingTotals = new Map<string, number>();
      for (const payment of pendingRefunds) pendingTotals.set(payment.currency, (pendingTotals.get(payment.currency) ?? 0) + payment.amountInCents);
      const pendingAmounts = [...pendingTotals].map(([currency, amount]) => formatMoneyFromMinorUnits(amount, { currency })).join(" · ");
      const currency = order.currency;
      const receipt = summarizeOrderReceipt(order);
      const { currencyNeedsReview, remaining } = receipt;
      const money = (n: number) => formatOrderMoney(n, { currency });
      const hasReceived = receipt.lines.some(({ payment }) => payment.amountInCents > 0);
      const refunded = receipt.lines.some(({ refund }) => refund !== null);
      const open = !["CANCELLED", "REJECTED", "DRAFT", "AWAITING_PAYMENT"].includes(order.status);
      const editable = isPos && !currencyNeedsReview && currency === restaurant.currency && rights.editOrders && ["NEW", "PLACED", "ACCEPTED"].includes(order.status) && !hasReceived && !refunded && !order.billParts.length && !order.discountInCents;
      const props = { slug, orderId: order.id, version: order.updatedAt.toISOString(), currency: currency ?? restaurant.currency, total: order.totalInCents, lines: order.items.map(item => ({ id: item.id, name: item.itemNameSnapshot, quantity: item.quantity, cart: item.menuItemId ? { id: item.menuItemId, quantity: item.quantity, selections: ((item.modifiersSnapshot as { options?: { groupId: string; optionId: string }[] } | null)?.options ?? []).map(option => ({ groupId: option.groupId, optionId: option.optionId })) } as ModifierCartEntry : null })) };
      const printOrder = {
        orderNumber: order.orderNumber, status: order.status, fulfillmentType: order.fulfillmentType, deliveryAddress: order.deliveryAddress,
        customerPhone: order.customerPhone, note: order.note, discountInCents: order.discountInCents, currency, totalInCents: order.totalInCents,
        createdAt: order.createdAt, table: order.table,
        items: order.items.map(({ id, quantity, unitPriceInCents, totalPriceInCents, itemNameSnapshot, itemNotes }) => ({ id, quantity, unitPriceInCents, totalPriceInCents, itemNameSnapshot, itemNotes })),
        payments: order.payments.map(({ id, currency, provider, amountInCents, createdAt, paidAt, status, posRefund }) => ({
          id, currency, provider, amountInCents, createdAt, paidAt, status,
          posRefund: posRefund && { amountInCents: posRefund.amountInCents, currency: posRefund.currency, createdAt: posRefund.createdAt, provider: posRefund.provider, refundMethod: posRefund.refundMethod },
        })),
      };
      return <Card key={`${order.id}:${order.updatedAt.toISOString()}:${order.payments.map(payment => `${payment.id}:${payment.status}`).join(":")}`}><CardHeader><CardTitle className="flex flex-wrap justify-between gap-2"><span>سفارش #{order.orderNumber.toLocaleString("fa-IR")} {order.table ? `— ${order.table.name}` : ""}</span><span className="text-sm text-muted-foreground">{formatDisplayLabel(order.status)}</span></CardTitle><p className="text-xs text-muted-foreground">{qr ? "سفارش QR · پرداخت در محل · " : ""}{date(order.createdAt)}</p></CardHeader><CardContent className="space-y-4">
        <OrderReceiptTotals receipt={receipt} locale={restaurant.locale} />
        {!access.isSuperAdmin&&<Button asChild variant="outline"><Link href={`/dashboard/${slug}/pos/devices?order=${order.id}`}>چاپگر و کارت‌خوان</Link></Button>}
        <PrintOrderButton order={printOrder} restaurant={restaurant} template="receipt" label="چاپ رسید"
          trackingHref={open ? orderTrackingHref({ id: rid, slug }, order) : null} />
        {pendingAmounts || closed ? <p className="text-sm text-muted-foreground">{pendingAmounts ? `نیازمند برگشت وجه · ${pendingAmounts}` : "صورتحساب بسته شده"}</p> : null}
        {currencyNeedsReview ? <p className="text-sm text-muted-foreground">واحد پول فاکتور یا رسیدها را با مدیر تطبیق دهید.</p> : null}
        {pendingAmounts ? <p className="text-sm text-muted-foreground">مسئول پیگیری · {order.refundFollowupUserId ? cashierNames.get(order.refundFollowupUserId) || "مدیر رستوران" : "مدیر رستوران"}</p> : null}
        <ul className="space-y-1 text-sm">{order.items.map(item => <li key={item.id}>{item.quantity.toLocaleString("fa-IR")} × {item.itemNameSnapshot}{item.itemNotes ? ` (${item.itemNotes})` : ""} — {money(item.totalPriceInCents)}</li>)}</ul>
        {isCollectibleBill(order, receipt, qr) && remaining !== null ? (
          <ActionForm action={managePosBill} className="grid items-end gap-3 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-4">
            <Common {...props} operation="collect" />
            <input type="hidden" name="requestId" value={randomUUID()} />
            <Label>مبلغ دریافت ({currency})<Input className="mt-2 min-h-11" name="amount" inputMode="decimal" readOnly={!!qr} defaultValue={qr ? String(currency === "USD" ? remaining / 100 : remaining) : undefined} required /></Label>
            <Label>روش دریافت<select className="mt-2 min-h-11 w-full rounded-lg border bg-background px-3" name="method"><option value="CASH">نقدی</option><option value="CARD">کارتخوان</option></select></Label>
            {order.billParts.length ? <Label>سهم<select className="mt-2 min-h-11 w-full rounded-lg border bg-background px-3" name="partId" required><option value="">انتخاب سهم</option>{order.billParts.map(part => <option key={part.id} value={part.id}>{part.label}: {money(part.amountInCents - order.payments.filter(payment => payment.status === "SUCCEEDED" && payment.posBillPartId === part.id).reduce((sum, payment) => sum + payment.amountInCents, 0))}</option>)}</select></Label> : null}
            {qr ? <Label className="flex min-h-11 items-center gap-2"><input className="size-5" type="checkbox" name="confirmed" required /> وجه را از مشتری دریافت کردم.</Label> : null}
            <Button className="min-h-11" type="submit">تأیید دریافت واقعی وجه</Button>
          </ActionForm>
        ) : null}
        {receipt.lines.map(line => {
          const { payment } = line;
          const review = refundReviewReason(order.status, payment);
          const suggestedMethod = posReceiptRefundMethod(payment);
          return <div className="space-y-3 rounded-xl border p-3 text-sm" key={payment.id}>
          <OrderReceiptRows line={line} locale={restaurant.locale} timeZone={restaurant.timezone} />
          {review ? <div>
            <p className="font-semibold">وجه وصول‌شدهٔ نیازمند پیگیری</p>
            <p className="text-muted-foreground">{orderPaymentReviewLabels[review]}{payment.providerTransactionId ? <> · شماره پیگیری <bdi>{payment.providerTransactionId}</bdi></> : null}</p>
          </div> : null}
          {qr?.kind === "receipt" && qr.payment.id === payment.id ? <p className="text-xs text-muted-foreground">{[
            payment.receivedByUserId && (cashierNames.get(payment.receivedByUserId) || "صندوقدار ثبت‌شده در سابقه"),
            payment.posShift && `شیفت از ${date(payment.posShift.openedAt)}`,
          ].filter(Boolean).join(" · ")}</p> : null}
          {payment.posRefund ? <p className="text-muted-foreground">{cashierNames.get(payment.posRefund.actorUserId) || "ثبت‌کنندهٔ برگشت"} · {payment.posRefund.reason}</p> : null}
          {rights.refunds && payment.status === "SUCCEEDED" && payment.amountInCents > 0 && !payment.posRefund && (review || suggestedMethod) ? (
            <details>
              <summary className="min-h-11 cursor-pointer text-destructive">برگشت این رسید با مجوز مدیر</summary>
              <ActionForm action={managePosBill} className="space-y-3">
                <Common {...props} operation="refund" /><input type="hidden" name="paymentId" value={payment.id} />
                <Reason />
                <Label>روش واقعی برگشت<select className="mt-2 min-h-11 w-full rounded-lg border bg-background px-3" name="refundMethod" defaultValue={suggestedMethod ?? ""} required>
                  <option value="">انتخاب روش برگشت</option>
                  {Object.entries(refundMethodLabels).map(([method, label]) => <option key={method} value={method}>{label}</option>)}
                </select></Label>
                <Label className="flex min-h-11 items-center gap-2"><input className="size-5" type="checkbox" name="confirmed" required /> مبلغ کامل این رسید واقعاً به مشتری برگشت داده شد.</Label>
                <Button className="min-h-11" type="submit" variant="destructive">ثبت برگشت وجه</Button>
              </ActionForm>
            </details>
          ) : null}
        </div>;
        })}
        {isPos && open && !currencyNeedsReview && !hasReceived && !refunded ? <details className="rounded-xl border p-4"><summary className="min-h-11 cursor-pointer font-medium">تقسیم صورتحساب</summary><BillSplitForm {...props} /></details> : null}
        {editable ? <details className="rounded-xl border p-4"><summary className="min-h-11 cursor-pointer font-medium">ویرایش سفارش باز</summary><BillEditForm {...props} catalog={restaurant.menuItems.map(item => ({ ...item, modifierGroups: readModifierGroups(item.modifierGroups) }))} /></details> : null}
        {isPos && rights.editOrders && open && !order.tableSessionId && (!order.fulfillmentType || order.fulfillmentType === "DINE_IN") ? <details className="rounded-xl border p-4"><summary className="min-h-11 cursor-pointer font-medium">انتقال به میز دیگر</summary><ActionForm action={managePosBill} className="space-y-3"><Common {...props} operation="move" /><Label>میز مقصد<select className="mt-2 min-h-11 w-full rounded-lg border bg-background px-3" name="tableId" required>{restaurant.tables.map(table => <option key={table.id} value={table.id}>{table.name}</option>)}</select></Label><Reason /><Button className="min-h-11" type="submit">تأیید انتقال میز</Button></ActionForm></details> : null}
        {(isPos || qr) && rights.cancelOrders && canVoidPosBill(order.status) ? <details className="rounded-xl border border-destructive/30 p-4"><summary className="min-h-11 cursor-pointer text-destructive">لغو صورتحساب</summary><ActionForm action={managePosBill} className="space-y-3"><Common {...props} operation="void" />{receipt.lines.some(({ payment }) => payment.status === "SUCCEEDED" && payment.amountInCents > 0) ? <p className="text-sm">دریافت‌های ثبت‌شده برای پیگیری برگشت وجه در صندوق قرار می‌گیرند.</p> : null}<Reason /><Button className="min-h-11" variant="destructive" type="submit">تأیید لغو سفارش</Button></ActionForm></details> : null}
      </CardContent></Card>;
    })}
    {!orders.length ? <Card><CardContent className="p-8 text-center text-muted-foreground">{filter === "open" ? "صورتحسابی با ماندهٔ قابل دریافت وجود ندارد." : filter === "review" ? "مورد باز برای پیگیری برگشت وجه وجود ندارد." : "صورتحسابی پیدا نشد. سفارش جدید را از صندوق ثبت کنید."}</CardContent></Card> : null}
    {filter === "open" && !orderId && totalPages > 1 ? <nav aria-label="صفحه‌های دریافت باز" className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm text-muted-foreground">صفحهٔ {page.toLocaleString("fa-IR")} از {totalPages.toLocaleString("fa-IR")}</span>
      <div className="flex gap-2">
        {page > 1 ? <Button asChild variant="outline"><Link href={`${billsHref}?open=1&page=${page - 1}`}>قبلی</Link></Button> : null}
        {page < totalPages ? <Button asChild variant="outline"><Link href={`${billsHref}?open=1&page=${page + 1}`}>بعدی</Link></Button> : null}
      </div>
    </nav> : null}
  </div>;
}
