import Link from "next/link";
import { CheckCircle2, Clock3, XCircle } from "lucide-react";
import { notFound } from "next/navigation";

import { ReconcilePaymentButton } from "@/components/payments/reconcile-payment-button";
import { RetryOrderPaymentButton } from "@/components/payments/start-payment-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  formatDisplayLabel,
  formatMoneyFromMinorUnits,
} from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { orderTrackingHref } from "@/lib/customer-orders";
import { buildPublicOrderPath } from "@/lib/public-order";
import { onlineOrderWindowEnded } from "@/lib/payments/order-hold";
import { orderPaymentReviewLabels, refundReviewReason } from "@/lib/order-payment-summary";
import {
  canReconcileClosedOrderPayment, canRetryOrderPayment, orderPaymentContextSelect, verifyPaymentResultAccess,
} from "@/lib/payments/service";

export default async function PaymentResultPage({
  searchParams,
}: {
  searchParams: Promise<{ access?: string | string[]; paymentId?: string | string[] }>;
}) {
  const { access, paymentId } = await searchParams;
  if (typeof paymentId !== "string" || typeof access !== "string" || !verifyPaymentResultAccess(paymentId, access)) notFound();

  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      order: {
        select: {
          ...orderPaymentContextSelect,
          createdAt: true,
        },
      },
      restaurant: { select: { id: true, name: true, slug: true } },
      subscription: { select: { plan: { select: { name: true } } } },
    },
  });
  if (!payment) notFound();

  const order = payment.order?.restaurantId === payment.restaurantId ? payment.order : null;
  const table = order?.table?.status === "ACTIVE" && order.table.restaurantId === payment.restaurantId &&
    (!order.tableSessionId || (order.tableSession?.tableId === order.tableId && order.tableSession.restaurantId === payment.restaurantId)) ? order.table : null;
  const menuHref = buildPublicOrderPath(payment.restaurant.slug, table?.publicToken) + (table ? "" : "?skipTable=1");
  const trackingHref = order ? orderTrackingHref(payment.restaurant, order) : null;
  const succeeded = payment.status === "SUCCEEDED";
  const pending = payment.status === "PENDING";
  const refunded = payment.status === "REFUNDED";
  const review = order ? refundReviewReason(order.status, payment) : null;
  const previousReceipt = order && !succeeded && !refunded ? await prisma.payment.findFirst({
    where: { orderId: order.id, restaurantId: payment.restaurantId, status: { in: ["SUCCEEDED", "REFUNDED"] } },
    select: { status: true }, orderBy: { status: "asc" },
  }) : null;
  const orderReceived = previousReceipt?.status === "SUCCEEDED";
  const expiredCheckout = order && onlineOrderWindowEnded(order);
  const canReconcile = pending || canReconcileClosedOrderPayment(payment);
  const eligibleToRetry = order && !previousReceipt && canRetryOrderPayment(payment);
  const platform = eligibleToRetry ? await prisma.platformSetting.findUnique({ where: { key: "platform" }, select: { enablePayments: true, maintenanceMode: true } }) : null;
  const canRetry = eligibleToRetry && platform?.enablePayments !== false && !platform?.maintenanceMode;
  const Icon = succeeded || refunded ? CheckCircle2 : pending ? Clock3 : XCircle;

  return (
    <main
      className="grid min-h-screen place-items-center bg-[#fafafa] px-4 py-10"
      dir="rtl"
    >
      <Card className="w-full max-w-lg">
        <CardHeader className="items-center text-center">
          <span
            className={`grid size-14 place-items-center rounded-2xl ${
              succeeded || refunded
                ? "bg-[#e75c00]/10 text-[#e75c00]"
                : pending
                  ? "bg-amber-50 text-amber-600"
                  : "bg-red-50 text-red-600"
            }`}
          >
            <Icon className="size-6" />
          </span>
          <CardTitle className="mt-4">
            {refunded ? "وجه برگشت داده شد" : review
              ? "وجه دریافت شد و نیازمند پیگیری است"
              : succeeded
              ? "پرداخت با موفقیت انجام شد"
              : pending
                ? "پرداخت در انتظار بررسی است"
                : orderReceived ? "این سفارش قبلاً پرداخت شده است"
                : expiredCheckout ? "مهلت پرداخت سفارش پایان یافت"
                : payment.status === "CANCELED" ? "پرداخت لغو شد" : "پرداخت تأیید نشد"}
          </CardTitle>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {refunded ? "مبلغ این دریافت به مشتری برگشت داده شده است." : review
              ? `${orderPaymentReviewLabels[review]}. برای پیگیری مبلغ با صندوق رستوران تماس بگیرید.`
              : succeeded
              ? payment.subscriptionId
                ? "اشتراک رستوران فعال شد."
                : "پرداخت سفارش ثبت و تأیید شد."
              : pending
                ? "نتیجه پرداخت هنوز از زرین‌پال دریافت نشده است. چند لحظه بعد دوباره بررسی کنید."
                : orderReceived ? "وضعیت سفارش را از پیگیری سفارش ببینید."
                : canRetry ? "وجه تأیید نشده است. می‌توانید پرداخت همین سفارش را ادامه دهید."
                : canReconcile ? "برای بررسی دریافت بانکی، وضعیت همین پرداخت را دوباره بررسی کنید."
                : order ? "وضعیت را در پیگیری سفارش ببینید."
                : "برای اقدام دوباره از بخش صورتحساب استفاده کنید."}
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-3 rounded-xl border border-black/[0.06] bg-[#fafafa] p-4 text-sm">
            <ResultRow label="رستوران" value={payment.restaurant.name} />
            <ResultRow
              label="نوع پرداخت"
              value={payment.orderId ? "پرداخت سفارش" : "پرداخت اشتراک"}
            />
            <ResultRow
              label="مبلغ"
              value={formatMoneyFromMinorUnits(payment.amountInCents, {
                currency: payment.currency,
              })}
            />
            <div className="flex items-center justify-between gap-4">
              <span className="text-[#737373]">وضعیت</span>
              <Badge variant={succeeded ? "default" : "outline"}>
                {formatDisplayLabel(payment.status)}
              </Badge>
            </div>
            {order ? (
              <ResultRow
                label="سفارش"
                value={`#${order.orderNumber}`}
              />
            ) : null}
            {table ? <ResultRow label="میز" value={table.name} /> : null}
            {payment.subscription ? (
              <ResultRow
                label="پلن"
                value={payment.subscription.plan.name}
              />
            ) : null}
            {payment.providerTransactionId ? (
              <ResultRow
                label="شماره پیگیری"
                value={payment.providerTransactionId}
                ltr
              />
            ) : null}
          </div>

          {canReconcile ? (
            <ReconcilePaymentButton
              accessToken={access}
              paymentId={payment.id}
            />
          ) : null}
          {canRetry ? <RetryOrderPaymentButton paymentId={payment.id} accessToken={access} /> : null}

          <div className="grid gap-2 sm:grid-cols-2">
            {order ? (
              <Button
                asChild
                className="bg-[#e75c00] text-white hover:bg-[#cb5100]"
              >
                <Link
                  href={menuHref}
                >
                  {table ? "بازگشت به منوی میز" : "بازگشت به منو"}
                </Link>
              </Button>
            ) : (
              <Button
                asChild
                className="bg-[#e75c00] text-white hover:bg-[#cb5100]"
              >
                <Link href={`/dashboard/${payment.restaurant.slug}/billing`}>
                  مشاهده صورتحساب
                </Link>
              </Button>
            )}
            {trackingHref ? <Button asChild variant="outline"><Link href={trackingHref}>پیگیری سفارش</Link></Button> : <Button asChild variant="outline">
              <Link
                href={
                  payment.subscriptionId
                    ? `/dashboard/${payment.restaurant.slug}/settings`
                    : "/"
                }
              >
                {payment.subscriptionId ? "مدیریت اشتراک" : "صفحه اصلی"}
              </Link>
            </Button>}
          </div>
        </CardContent>
      </Card>
    </main>
  );
}

function ResultRow({
  label,
  ltr,
  value,
}: {
  label: string;
  ltr?: boolean;
  value: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-[#737373]">{label}</span>
      <span className="font-medium" dir={ltr ? "ltr" : undefined}>
        {value}
      </span>
    </div>
  );
}
