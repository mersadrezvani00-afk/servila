import type { PaymentStatus, Prisma } from "@prisma/client";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  CreditCard,
  ReceiptText,
  XCircle,
} from "lucide-react";
import Link from "next/link";

import { FeatureGate } from "@/components/dashboard/feature-gate";
import { RetryPaymentButton } from "@/components/payments/retry-payment-button";
import { ActionForm } from "@/components/ui/action-form";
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
  formatLocalizedDateTime,
  formatLocalizedNumber,
  formatMoneyFromMinorUnits,
} from "@/lib/localization";
import {
  ensurePaymentTraceIds,
  isPaymentRetryable,
  runPaymentRecoveryScan,
} from "@/lib/payments/recovery";
import { prisma } from "@/lib/prisma";
import { unverifiedOrderPaymentWhere } from "@/lib/restaurant-followup";
import {
  RESTAURANT_OWNER_ROLES,
  requireRestaurantAccess,
} from "@/lib/tenant";
import { cn } from "@/lib/utils";
import { verifyRestaurantOrderPayment } from "./actions";

const filters = ["all", "pending", "verification", "success", "failed", "expired"] as const;
type PaymentFilter = (typeof filters)[number];

const filterLabels: Record<PaymentFilter, string> = {
  all: "همه",
  expired: "منقضی",
  failed: "ناموفق",
  pending: "در انتظار",
  success: "موفق",
  verification: "بلاتکلیف درگاه",
};

function statusForFilter(filter: PaymentFilter): PaymentStatus | undefined {
  return {
    all: undefined,
    expired: "EXPIRED" as const,
    failed: "FAILED" as const,
    pending: "PENDING" as const,
    success: "SUCCEEDED" as const,
    verification: undefined,
  }[filter];
}

export default async function RestaurantPaymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const filter = filters.includes(query.status as PaymentFilter)
    ? (query.status as PaymentFilter)
    : "all";
  const access = await requireRestaurantAccess(
    restaurantSlug,
    RESTAURANT_OWNER_ROLES,
  );

  return (
    <FeatureGate
      feature="payments"
      restaurantId={access.restaurant.id}
      restaurantSlug={restaurantSlug}
    >
      <RestaurantPaymentsContent
        filter={filter}
        requestedPage={Number(query.page)}
        restaurantId={access.restaurant.id}
        restaurantSlug={restaurantSlug}
      />
    </FeatureGate>
  );
}

async function RestaurantPaymentsContent({
  filter,
  requestedPage,
  restaurantId,
  restaurantSlug,
}: {
  filter: PaymentFilter;
  requestedPage: number;
  restaurantId: string;
  restaurantSlug: string;
}) {
  const verification = filter === "verification";
  if (!verification) await runPaymentRecoveryScan({ restaurantId });

  const where: Prisma.PaymentWhereInput = verification ? unverifiedOrderPaymentWhere(restaurantId) : {
    restaurantId,
    status: statusForFilter(filter),
  };
  const pageSize = 100;
  const total = verification ? await prisma.payment.count({ where }) : 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Number.isSafeInteger(requestedPage) ? Math.min(totalPages, Math.max(1, requestedPage)) : 1;
  const paymentQuery = {
    where,
    orderBy: verification ? [{ createdAt: "asc" }, { id: "asc" }] : [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    include: {
      order: { select: { orderNumber: true } },
      subscription: {
        select: { plan: { select: { name: true } } },
      },
    },
  } satisfies Prisma.PaymentFindManyArgs;
  let payments = await prisma.payment.findMany(paymentQuery);
  const missingTraceIds = payments
    .filter(({ traceId }) => !traceId)
    .map(({ id }) => id);
  if (missingTraceIds.length > 0) {
    await ensurePaymentTraceIds(restaurantId, missingTraceIds);
    payments = await prisma.payment.findMany(paymentQuery);
  }

  const counts = await prisma.payment.groupBy({
    by: ["status"],
    where: { restaurantId },
    _count: { _all: true },
  });
  const countByStatus = new Map(
    counts.map((entry) => [entry.status, entry._count._all]),
  );

  return (
    <div className="space-y-8">
      <section>
        <p className="text-sm font-medium text-primary">Payment recovery</p>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">
          پرداخت‌ها و بازیابی
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
          مشاهده پرداخت‌های موفق، در انتظار، ناموفق و منقضی‌شده و شروع مجدد
          موارد قابل بازیابی.
        </p>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          icon={Clock3}
          label="در انتظار"
          value={countByStatus.get("PENDING") ?? 0}
        />
        <SummaryCard
          icon={CheckCircle2}
          label="موفق"
          value={countByStatus.get("SUCCEEDED") ?? 0}
        />
        <SummaryCard
          icon={XCircle}
          label="ناموفق"
          value={countByStatus.get("FAILED") ?? 0}
        />
        <SummaryCard
          icon={AlertTriangle}
          label="منقضی"
          value={countByStatus.get("EXPIRED") ?? 0}
        />
      </section>

      <div className="flex flex-wrap gap-2">
        {filters.map((item) => (
          <Link
            className={cn(
              "rounded-xl border px-4 py-2 text-sm font-medium transition-colors",
              filter === item
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
            href={`/dashboard/${restaurantSlug}/payments?status=${item}`}
            key={item}
          >
            {filterLabels[item]}
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{verification ? "پرداخت‌های بلاتکلیف سفارش" : "آخرین پرداخت‌ها"}</CardTitle>
          <CardDescription>
            {verification ? `${formatLocalizedNumber(total)} تراکنش در انتظار بررسی درگاه · قدیمی‌ترین اول` : "حداکثر ۱۰۰ پرداخت اخیر این رستوران"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {payments.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[1040px] text-sm">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 text-right font-medium">نوع</th>
                    <th className="px-4 py-3 text-right font-medium">شرح</th>
                    <th className="px-4 py-3 text-right font-medium">مبلغ</th>
                    <th className="px-4 py-3 text-right font-medium">وضعیت</th>
                    <th className="px-4 py-3 text-right font-medium">تاریخ</th>
                    <th className="px-4 py-3 text-right font-medium">Trace ID</th>
                    <th className="px-4 py-3 text-right font-medium">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {payments.map((payment) => {
                    const retryable = isPaymentRetryable(payment);
                    const stuck =
                      payment.status === "PENDING" &&
                      payment.createdAt.getTime() <= Date.now() - 10 * 60_000;
                    return (
                      <tr className="bg-card align-middle" key={payment.id}>
                        <td className="px-4 py-4">
                          <span className="inline-flex items-center gap-2 font-medium">
                            {payment.orderId ? (
                              <ReceiptText className="size-4 text-primary" />
                            ) : (
                              <CreditCard className="size-4 text-primary" />
                            )}
                            {payment.orderId ? "سفارش" : "اشتراک"}
                          </span>
                        </td>
                        <td className="px-4 py-4 text-muted-foreground">
                          {payment.order
                            ? `سفارش #${payment.order.orderNumber}`
                            : payment.subscription?.plan.name ??
                              "پرداخت اشتراک"}
                        </td>
                        <td className="px-4 py-4 font-medium">
                          {formatMoneyFromMinorUnits(payment.amountInCents, {
                            currency: payment.currency,
                          })}
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-wrap gap-2">
                            <PaymentStatusBadge status={payment.status} />
                            {stuck ? (
                              <Badge
                                className="border-warning-border bg-warning-muted text-warning"
                                variant="outline"
                              >
                                گیرکرده
                              </Badge>
                            ) : null}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-4 text-muted-foreground">
                          {formatLocalizedDateTime(payment.createdAt)}
                        </td>
                        <td
                          className="max-w-48 truncate px-4 py-4 font-mono text-xs"
                          dir="ltr"
                          title={payment.traceId ?? undefined}
                        >
                          {payment.traceId ?? "—"}
                        </td>
                        <td className="px-4 py-4">
                          {verification ? (
                            <ActionForm action={verifyRestaurantOrderPayment}>
                              <input name="paymentId" type="hidden" value={payment.id} />
                              <input name="restaurantSlug" type="hidden" value={restaurantSlug} />
                              <Button size="sm" type="submit" variant="outline">بررسی نتیجهٔ درگاه</Button>
                            </ActionForm>
                          ) : retryable ? (
                            <RetryPaymentButton
                              paymentId={payment.id}
                              restaurantSlug={restaurantSlug}
                            />
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              غیرقابل بازیابی
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed p-12 text-center">
              <CreditCard className="mx-auto size-8 text-muted-foreground" />
              <p className="mt-3 font-medium">پرداختی یافت نشد</p>
              <p className="mt-1 text-sm text-muted-foreground">
                پرداختی مطابق فیلتر انتخاب‌شده وجود ندارد.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
      {verification && totalPages > 1 ? (
        <nav aria-label="صفحه‌های پرداخت بلاتکلیف" className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-muted-foreground">صفحهٔ {formatLocalizedNumber(page)} از {formatLocalizedNumber(totalPages)}</span>
          <div className="flex gap-2">
            {page > 1 ? <Button asChild variant="outline"><Link href={`/dashboard/${restaurantSlug}/payments?status=verification&page=${page - 1}`}>قبلی</Link></Button> : null}
            {page < totalPages ? <Button asChild variant="outline"><Link href={`/dashboard/${restaurantSlug}/payments?status=verification&page=${page + 1}`}>بعدی</Link></Button> : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}

function SummaryCard({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Clock3;
  label: string;
  value: number;
}) {
  return (
    <Card>
      <CardContent className="flex items-center justify-between p-5">
        <div>
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="mt-2 text-2xl font-semibold">
            {formatLocalizedNumber(value)}
          </p>
        </div>
        <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
          <Icon className="size-5" />
        </span>
      </CardContent>
    </Card>
  );
}

function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const label: Record<PaymentStatus, string> = {
    CANCELED: "لغوشده",
    EXPIRED: "منقضی",
    FAILED: "ناموفق",
    PENDING: "در انتظار",
    REFUNDED: "برگشت‌خورده",
    SUCCEEDED: "موفق",
  };
  return (
    <Badge
      className={cn(
        status === "SUCCEEDED" &&
          "border-success-border bg-success-muted text-success",
        status === "PENDING" &&
          "border-warning-border bg-warning-muted text-warning",
        status === "EXPIRED" &&
          "border-border bg-muted text-muted-foreground",
        (status === "FAILED" || status === "CANCELED") &&
          "border-destructive-border bg-destructive-muted text-destructive",
      )}
      variant="outline"
    >
      {label[status]}
    </Badge>
  );
}
