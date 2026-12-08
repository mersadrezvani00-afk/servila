import Link from "next/link";
import { CreditCard, ReceiptText, RefreshCw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  formatDisplayLabel,
  formatLocalizedDateTime,
  formatMoneyFromMinorUnits,
} from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import {
  getRemainingDays,
  getSubscriptionDisplayStatus,
  isSubscriptionActive,
} from "@/lib/subscriptions";
import {
  RESTAURANT_OWNER_ROLES,
  requireRestaurantAccess,
} from "@/lib/tenant";

export default async function RestaurantBillingPage({
  params,
}: {
  params: Promise<{ restaurantSlug: string }>;
}) {
  const { restaurantSlug } = await params;
  const access = await requireRestaurantAccess(
    restaurantSlug,
    RESTAURANT_OWNER_ROLES,
  );
  const [subscriptions, payments] = await Promise.all([
    prisma.subscription.findMany({
      where: { restaurantId: access.restaurant.id },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: {
        plan: true,
        payments: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { status: true },
        },
      },
    }),
    prisma.payment.findMany({
      where: { restaurantId: access.restaurant.id },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        order: { select: { orderNumber: true } },
        subscription: {
          select: { plan: { select: { name: true } } },
        },
      },
    }),
  ]);

  const active = subscriptions.find(isSubscriptionActive) ?? null;
  const pending =
    subscriptions.find((item) => item.payments[0]?.status === "PENDING") ??
    null;
  const current = pending ?? active ?? subscriptions[0] ?? null;
  const status = current
    ? getSubscriptionDisplayStatus({
        currentPeriodEnd: current.currentPeriodEnd,
        paymentStatus: current.payments[0]?.status,
        status: current.status,
      })
    : "expired";

  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-primary">صورتحساب</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            اشتراک و تراکنش‌ها
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            وضعیت اشتراک و تاریخچه پرداخت‌های سفارش و پلن را مشاهده کنید.
          </p>
        </div>
        <Button asChild>
          <Link href={`/dashboard/${restaurantSlug}/settings`}>
            <RefreshCw className="size-4" />
            تمدید یا ارتقای پلن
          </Link>
        </Button>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <SummaryCard
          label="پلن فعلی"
          value={current?.plan.name ?? "بدون اشتراک"}
        />
        <SummaryCard label="وضعیت" value={subscriptionStatusLabel(status)} />
        <SummaryCard
          label="روزهای باقی‌مانده"
          value={
            current ? String(getRemainingDays(current.currentPeriodEnd)) : "۰"
          }
        />
      </section>

      {active?.status === "TRIALING" && active.trialEndsAt ? (
        <p className="rounded-xl border bg-card px-4 py-3 text-sm" role="status">
          پایان دورهٔ آزمایشی · {formatLocalizedDateTime(active.trialEndsAt, { locale: "fa-IR", timeZone: "Asia/Tehran" })}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ReceiptText className="size-5 text-primary" />
            تاریخچه تراکنش‌ها
          </CardTitle>
          <CardDescription>
            آخرین ۱۰۰ پرداخت ثبت‌شده برای این رستوران
          </CardDescription>
        </CardHeader>
        <CardContent>
          {payments.length ? (
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 text-right font-medium">نوع</th>
                    <th className="px-4 py-3 text-right font-medium">شرح</th>
                    <th className="px-4 py-3 text-right font-medium">مبلغ</th>
                    <th className="px-4 py-3 text-right font-medium">وضعیت</th>
                    <th className="px-4 py-3 text-right font-medium">تاریخ</th>
                    <th className="px-4 py-3 text-right font-medium">
                      شماره پیگیری
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {payments.map((payment) => {
                    const subscription = Boolean(payment.subscriptionId);
                    return (
                      <tr className="bg-card" key={payment.id}>
                        <td className="px-4 py-4">
                          <span className="inline-flex items-center gap-2 font-medium">
                            {subscription ? (
                              <CreditCard className="size-4 text-primary" />
                            ) : (
                              <ReceiptText className="size-4 text-primary" />
                            )}
                            {subscription ? "اشتراک" : "سفارش"}
                          </span>
                        </td>
                        <td className="px-4 py-4 text-muted-foreground">
                          {subscription
                            ? payment.subscription?.plan.name ?? "پلن اشتراک"
                            : payment.order
                              ? `سفارش #${payment.order.orderNumber}`
                              : "پرداخت سفارش"}
                        </td>
                        <td className="px-4 py-4 font-medium">
                          {formatMoneyFromMinorUnits(payment.amountInCents, {
                            currency: payment.currency,
                          })}
                        </td>
                        <td className="px-4 py-4">
                          <PaymentStatusBadge status={payment.status} />
                        </td>
                        <td className="px-4 py-4 text-muted-foreground">
                          {formatLocalizedDateTime(payment.createdAt)}
                        </td>
                        <td className="px-4 py-4" dir="ltr">
                          {payment.providerTransactionId ?? "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed p-10 text-center">
              <ReceiptText className="mx-auto size-8 text-muted-foreground" />
              <p className="mt-3 font-medium">تراکنشی ثبت نشده است</p>
              <p className="mt-1 text-sm text-muted-foreground">
                پرداخت‌های سفارش و اشتراک در این بخش نمایش داده می‌شوند.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-2 text-xl font-semibold">{value}</p>
      </CardContent>
    </Card>
  );
}

function PaymentStatusBadge({
  status,
}: {
  status:
    | "PENDING"
    | "SUCCEEDED"
    | "FAILED"
    | "CANCELED"
    | "EXPIRED"
    | "REFUNDED";
}) {
  const className =
    status === "SUCCEEDED"
      ? "border-success-border bg-success-muted text-success"
      : status === "PENDING"
        ? "border-warning-border bg-warning-muted text-warning"
        : "border-destructive-border bg-destructive-muted text-destructive";
  return (
    <Badge className={className} variant="outline">
      {formatDisplayLabel(status)}
    </Badge>
  );
}

function subscriptionStatusLabel(
  status: "active" | "expired" | "pending" | "failed",
) {
  return {
    active: "فعال",
    expired: "منقضی",
    failed: "پرداخت ناموفق",
    pending: "در انتظار تأیید پرداخت",
  }[status];
}
