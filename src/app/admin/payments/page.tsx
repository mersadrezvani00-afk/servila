import { amountByCurrency, paymentPurpose } from "@/lib/payments/purpose";
import Link from "next/link";
import { CreditCard, Eye, Layers3, RotateCcw, Search, ShoppingCart, Undo2 } from "lucide-react";

import { ActionMenu, ActionMenuLink, ActionMenuSection, ActionMenuSubmit } from "@/components/admin/action-menu";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { CopyTransactionButton, UnavailablePaymentAction } from "@/components/admin/copy-transaction-button";
import { FlashBanner } from "@/components/admin/flash-banner";
import { ActionForm } from "@/components/ui/action-form";
import { ActionModal } from "@/components/ui/action-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CurrencySelect } from "@/components/ui/currency-select";
import { Input } from "@/components/ui/input";
import { PersianDatePicker } from "@/components/ui/persian-date-picker";
import { Label } from "@/components/ui/label";
import { formatDisplayLabel, formatLocalizedDateTime, formatLocalizedNumber, formatMoneyFromMinorUnits } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireAdminCrossTenantAccess } from "@/lib/tenant";
import { savePayment } from "../actions";
import { openRestaurantWorkspace } from "../restaurants/workspace-actions";

type SearchParams = Promise<{
  q?: string;
  restaurantId?: string;
  status?: string;
  provider?: string;
  from?: string;
  to?: string;
  amountMin?: string;
  amountMax?: string;
  page?: string;
  flashType?: "success" | "error" | "info";
  flashMessage?: string;
}>;

const pageSize = 10;
export default async function AdminPaymentsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireAdminCrossTenantAccess("View platform-wide payment records");
  const params = await searchParams;
  const restaurantId = params.restaurantId && params.restaurantId !== "all" ? params.restaurantId : undefined;
  const query = params.q?.trim() ?? "";
  const page = Math.max(Number.parseInt(params.page ?? "1", 10) || 1, 1);
  const from = params.from ? new Date(params.from) : null;
  const to = params.to ? new Date(params.to) : null;
  const amountMin = params.amountMin ? Number.parseInt(params.amountMin, 10) : null;
  const amountMax = params.amountMax ? Number.parseInt(params.amountMax, 10) : null;

  const [payments, restaurants, revenueSummary, walletBalances,openDeposits] = await Promise.all([
    prisma.payment.findMany({
      where: {
        restaurantId,
        ...(params.status && params.status !== "all" ? { status: params.status as "PENDING" | "SUCCEEDED" | "FAILED" | "CANCELED" | "EXPIRED" | "REFUNDED" } : {}),
        ...(params.provider && ["CASH","CARD","MANUAL","ZARINPAL","STRIPE","WALLET","DEPOSIT"].includes(params.provider) ? { provider: params.provider as PaymentActionItem["provider"] } : {}),
        ...(query
          ? {
              OR: [
                { id: { equals: query } },
                { providerTransactionId: { contains: query, mode: "insensitive" } },
                { providerPaymentId: { contains: query, mode: "insensitive" } },
                { restaurant: { name: { contains: query, mode: "insensitive" } } },
                { restaurant: { slug: { contains: query, mode: "insensitive" } } },
              ],
            }
          : {}),
        ...(from || to
          ? {
              createdAt: {
                ...(from ? { gte: from } : {}),
                ...(to ? { lte: to } : {}),
              },
            }
          : {}),
        ...(amountMin !== null || amountMax !== null
          ? {
              amountInCents: {
                ...(Number.isFinite(amountMin ?? NaN) ? { gte: amountMin ?? undefined } : {}),
                ...(Number.isFinite(amountMax ?? NaN) ? { lte: amountMax ?? undefined } : {}),
              },
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        restaurant: { select: { id: true, name: true, slug: true } },
        order: { select: { id: true, orderNumber: true, status: true } },
        walletPurchase: {select:{kind:true}},
        subscription: {
          select: {
            id: true,
            status: true,
            plan: { select: { name: true } },
          },
        },
      },
    }),
    prisma.restaurant.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true },
    }),
    prisma.payment.groupBy({
      by:["currency"],
      where: { status: "SUCCEEDED",subscriptionId:{not:null} },
      _sum: { amountInCents: true },
      _count: { _all: true },
    }),
    prisma.customerWallet.groupBy({by:["currency"],where:{restaurantId},_sum:{balance:true}}),
    prisma.payment.groupBy({by:["currency"],where:{restaurantId,status:"SUCCEEDED",reservation:{depositOutcome:null}},_sum:{amountInCents:true}}),
  ]);

  const money = (totals:[string,number][])=>totals.map(([currency,amount])=>formatMoneyFromMinorUnits(amount,{currency})).join(" · ") || "—";
  const sums = (status:string)=>money(amountByCurrency(payments.filter(p=>p.status===status)));
  const total = payments.length;
  const pageCount = Math.max(Math.ceil(total / pageSize), 1);
  const currentPage = Math.min(page, pageCount);
  const paginatedPayments = payments.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="w-full space-y-8">
      <FlashBanner type={params.flashType} message={params.flashMessage} />

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-primary">پرداخت‌ها</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">مدیریت پرداخت‌ها</h1>
            <p className="mt-2 max-w-2xl text-muted-foreground">
              پرداخت‌های دستی، صورتحساب اشتراک و درآمد رستوران‌ها را مدیریت کنید.
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Stat label="اشتراک‌های موفق · همهٔ دوره‌ها" value={money(revenueSummary.map(row=>[row.currency,row._sum.amountInCents??0]))} />
          <Stat label="در انتظار · فیلتر فعلی" value={sums("PENDING")} />
          <Stat label="ناموفق · فیلتر فعلی" value={sums("FAILED")} />
          <Stat label="پرداخت‌های قابل مشاهده" value={total} />
          <Stat label="دریافت سفارش · فیلتر فعلی" value={money(amountByCurrency(payments.filter(p=>p.status==="SUCCEEDED" && !!p.orderId)))}/>
          <Stat label="واریز شارژ و هدیه · فیلتر فعلی" value={money(amountByCurrency(payments.filter(p=>p.status==="SUCCEEDED" && !!p.walletPurchaseId)))}/>
          <Stat label="ماندهٔ کیف پول · اکنون" value={money(walletBalances.map(r=>[r.currency,Number(r._sum.balance??0)]))}/>
          <Stat label="بیعانهٔ باز · اکنون" value={money(openDeposits.map(r=>[r.currency,r._sum.amountInCents??0]))}/>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>ایجاد پرداخت</CardTitle>
            <CardDescription>برای ثبت دستی پرداخت نقدی یا کارتی از این فرم استفاده کنید.</CardDescription>
          </CardHeader>
          <CardContent>
            <PaymentForm restaurants={restaurants} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>فیلتر پرداخت‌ها</CardTitle>
            <CardDescription>بر اساس رستوران، وضعیت، ارائه‌دهنده و مبلغ فیلتر کنید.</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="grid gap-4 md:grid-cols-2 xl:grid-cols-6 md:items-end">
              <div className="space-y-2 xl:col-span-2">
                <Label htmlFor="q">جست‌وجو</Label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 opacity-60" />
                  <Input className="pl-9" defaultValue={query} id="q" name="q" placeholder="رستوران، شناسه تراکنش یا پرداخت" />
                </div>
              </div>
              <SelectField label="رستوران" name="restaurantId" value={params.restaurantId ?? "all"} options={["all", ...restaurants.map((restaurant) => restaurant.id)]} labels={["همه رستوران‌ها", ...restaurants.map((restaurant) => `${restaurant.name} /${restaurant.slug}`)]} />
              <SelectField label="وضعیت" name="status" value={params.status ?? "all"} options={["all", "PENDING", "SUCCEEDED", "FAILED", "CANCELED", "EXPIRED", "REFUNDED"]} />
              <SelectField label="ارائه‌دهنده" name="provider" value={params.provider ?? "all"} options={["all", "MANUAL", "CASH", "CARD","DEPOSIT","ZARINPAL","STRIPE","WALLET"]} />
              <Field label="از تاریخ" name="from" defaultValue={params.from ?? ""} type="date" />
              <Field label="تا تاریخ" name="to" defaultValue={params.to ?? ""} type="date" />
              <Field label="حداقل مبلغ" name="amountMin" defaultValue={params.amountMin ?? ""} type="number" />
              <Field label="حداکثر مبلغ" name="amountMax" defaultValue={params.amountMax ?? ""} type="number" />
              <div className="xl:col-span-6">
              <Button type="submit">اعمال فیلتر</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </section>

      <section className="rounded-xl border border-border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y">
            <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-3">پرداخت</th>
                <th className="px-4 py-3">رستوران</th>
                <th className="px-4 py-3">وضعیت</th>
                <th className="px-4 py-3">ارائه‌دهنده</th>
                <th className="px-4 py-3">ارتباط</th>
                <th className="px-4 py-3">تاریخ ایجاد</th>
                <th className="px-4 py-3 text-left">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {paginatedPayments.length > 0 ? (
                paginatedPayments.map((payment) => (
                  <tr key={payment.id} className="align-top hover:bg-muted/20">
                    <td className="px-4 py-4">
                      <div className="space-y-1">
                        <p className="font-medium">
                          {formatMoneyFromMinorUnits(payment.amountInCents, { currency: payment.currency })}
                        </p>
                        <p className="text-sm text-muted-foreground">{payment.currency}</p>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="space-y-1">
                        <p className="font-medium">{payment.restaurant.name}</p>
                        <p className="text-sm text-muted-foreground">/{payment.restaurant.slug}</p>
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <Badge variant={payment.status === "SUCCEEDED" ? "default" : "outline"}>{formatDisplayLabel(payment.status)}</Badge>
                    </td>
                    <td className="px-4 py-4">
                      <Badge variant="outline">{formatDisplayLabel(payment.provider)}</Badge>
                    </td>
                    <td className="px-4 py-4 text-sm text-muted-foreground">
                      <div className="grid gap-1">
                        {payment.providerPaymentId ? <span>Payment ID: {payment.providerPaymentId}</span> : null}
                        {payment.providerTransactionId ? <span>Txn ID: {payment.providerTransactionId}</span> : null}
                        <span>{paymentPurpose(payment)}</span>
                        {payment.order ? <span>Order #{payment.order.orderNumber}</span> : null}
                        {payment.subscription ? <span>{payment.subscription.plan.name}</span> : null}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-sm text-muted-foreground">{formatLocalizedDateTime(payment.createdAt)}</td>
                    <td className="px-4 py-4 text-left">
                      <ActionMenu label={`عملیات تراکنش ${payment.id}`}>
                        <ActionMenuSection>
                          <ActionModal
                            description={`${payment.restaurant.name} · ${formatMoneyFromMinorUnits(payment.amountInCents, { currency: payment.currency })}`}
                            size="lg"
                            title="جزئیات تراکنش"
                            trigger={
                              <>
                                <Eye className="size-4" />
                                مشاهده جزئیات
                              </>
                            }
                            triggerClassName="w-full justify-start border-0 shadow-none hover:bg-muted/40"
                            triggerSize="sm"
                            triggerVariant="ghost"
                          >
                            <div className="mb-6 grid gap-3 rounded-xl border border-border bg-muted/40 p-4 text-sm sm:grid-cols-2">
                              <Detail label="شناسه داخلی" value={payment.id} />
                              <Detail label="وضعیت" value={formatDisplayLabel(payment.status)} />
                              <Detail label="شناسه پرداخت" value={payment.providerPaymentId ?? "—"} />
                              <Detail label="شناسه تراکنش" value={payment.providerTransactionId ?? "—"} />
                              <Detail label="سفارش مرتبط" value={payment.order ? `#${payment.order.orderNumber}` : "—"} />
                              <Detail label="اشتراک مرتبط" value={payment.subscription?.plan.name ?? "—"} />
                              <Detail label="علت خطا" value={payment.failureReason ?? "—"} />
                              <Detail label="زمان ایجاد" value={formatLocalizedDateTime(payment.createdAt)} />
                            </div>
                            {isLocallyEditableProvider(payment.provider) ? (
                              <PaymentForm payment={payment} restaurants={restaurants} />
                            ) : (
                              <div className="rounded-xl border border-dashed border-border bg-muted/40 p-4 text-sm leading-6 text-muted-foreground">
                                پرداخت‌های درگاهی فقط از طریق callback امن provider به‌روزرسانی می‌شوند و ویرایش دستی آن‌ها غیرفعال است.
                              </div>
                            )}
                          </ActionModal>
                          {payment.providerTransactionId || payment.providerPaymentId ? (
                            <CopyTransactionButton value={payment.providerTransactionId ?? payment.providerPaymentId ?? payment.id} />
                          ) : null}
                          {payment.order ? (
                            <ActionMenuSubmit action={openRestaurantWorkspace.bind(null, payment.restaurant.id, { page: "orders", orderNumber: payment.order.orderNumber })}>
                              <ShoppingCart aria-hidden="true" className="ml-2 size-4" />
                              مشاهده سفارش مرتبط
                            </ActionMenuSubmit>
                          ) : null}
                          {payment.subscription ? (
                            <ActionMenuLink href={`/admin/restaurants/${payment.restaurant.id}#subscription`}>
                              <Layers3 className="ml-2 inline size-4" />
                              مشاهده اشتراک مرتبط
                            </ActionMenuLink>
                          ) : null}
                        </ActionMenuSection>
                        {(payment.status === "FAILED" || payment.status === "SUCCEEDED") ? (
                          <div className="my-2 h-px bg-border" />
                        ) : null}
                        {payment.status === "FAILED" && isLocallyEditableProvider(payment.provider) ? (
                          <PaymentStatusForm payment={payment} status="PENDING">
                            <ConfirmSubmitButton
                              className="w-full justify-start"
                              confirmMessage="این تراکنش برای بررسی و تلاش مجدد به وضعیت در انتظار منتقل شود؟"
                              confirmTitle="تلاش مجدد پرداخت"
                              size="sm"
                              variant="ghost"
                            >
                              <RotateCcw className="size-4" />
                              تلاش مجدد
                            </ConfirmSubmitButton>
                          </PaymentStatusForm>
                        ) : null}
                        {payment.status === "FAILED" && !isLocallyEditableProvider(payment.provider) ? (
                          <UnavailablePaymentAction action="retry" />
                        ) : null}
                        {payment.status === "SUCCEEDED" && isLocallyEditableProvider(payment.provider) ? (
                          <PaymentStatusForm payment={payment} status="REFUNDED">
                            <ConfirmSubmitButton
                              className="w-full justify-start text-destructive hover:bg-destructive-muted hover:text-destructive"
                              confirmMessage="وضعیت این پرداخت به بازپرداخت‌شده تغییر کند؟ این عملیات در سرویلا ثبت و لاگ می‌شود."
                              confirmTitle="ثبت بازپرداخت"
                              size="sm"
                              variant="ghost"
                            >
                              <Undo2 className="size-4" />
                              ثبت بازپرداخت
                            </ConfirmSubmitButton>
                          </PaymentStatusForm>
                        ) : null}
                        {payment.status === "SUCCEEDED" && !isLocallyEditableProvider(payment.provider) ? (
                          <UnavailablePaymentAction action="refund" />
                        ) : null}
                      </ActionMenu>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="px-4 py-10 text-center text-sm text-muted-foreground" colSpan={7}>
                    پرداختی پیدا نشد.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="flex items-center justify-between gap-3">
        <PaginationLink currentPage={currentPage} disabled={currentPage <= 1} direction="prev" searchParams={params} />
        <PaginationLink currentPage={currentPage} disabled={currentPage >= pageCount} direction="next" searchParams={params} />
      </div>

      <section className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>مبالغ موفق به تفکیک نوع تراکنش</CardTitle>
            <CardDescription>فیلتر فعلی · اعتبار، بیعانه، سفارش و اشتراک جداگانه محاسبه می‌شوند.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">{restaurants.map(r=>{
            const rows=payments.filter(p=>p.restaurantId===r.id && p.status==="SUCCEEDED");
            return [...new Set(rows.map(paymentPurpose))].map(kind=><p key={r.id+kind}>{r.name} · {kind} · {money(amountByCurrency(rows.filter(p=>paymentPurpose(p)===kind)))}</p>);
          })}</CardContent>
        </Card>
      </section>
    </div>
  );
}

type PaymentActionItem = {
  id: string;
  restaurantId: string;
  subscriptionId: string | null;
  orderId: string | null;
  amountInCents: number;
  currency: string;
  provider: "CASH" | "CARD" | "MANUAL" | "STRIPE" | "ZARINPAL" | "WALLET" | "DEPOSIT";
  providerPaymentId: string | null;
  providerTransactionId: string | null;
  paidAt: Date | null;
  failureReason: string | null;
};

function PaymentStatusForm({
  children,
  payment,
  status,
}: {
  children: React.ReactNode;
  payment: PaymentActionItem;
  status: "PENDING" | "REFUNDED";
}) {
  return (
    <ActionForm action={savePayment}>
      <input name="id" type="hidden" value={payment.id} />
      <input name="restaurantId" type="hidden" value={payment.restaurantId} />
      <input name="subscriptionId" type="hidden" value={payment.subscriptionId ?? ""} />
      <input name="orderId" type="hidden" value={payment.orderId ?? ""} />
      <input name="amountInCents" type="hidden" value={payment.amountInCents} />
      <input name="currency" type="hidden" value={payment.currency} />
      <input name="status" type="hidden" value={status} />
      <input name="provider" type="hidden" value={payment.provider} />
      <input name="providerPaymentId" type="hidden" value={payment.providerPaymentId ?? ""} />
      <input name="providerTransactionId" type="hidden" value={payment.providerTransactionId ?? ""} />
      <input name="paidAt" type="hidden" value={payment.paidAt ? payment.paidAt.toISOString().slice(0, 10) : ""} />
      <input name="failureReason" type="hidden" value={payment.failureReason ?? ""} />
      <input name="returnTo" type="hidden" value="/admin/payments" />
      {children}
    </ActionForm>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground/70">{label}</p>
      <p className="mt-1 break-all text-foreground">{value}</p>
    </div>
  );
}

function isLocallyEditableProvider(provider: PaymentActionItem["provider"]) {
  return provider === "CASH" || provider === "CARD" || provider === "MANUAL";
}

function PaymentForm({
  payment,
  restaurants,
}: {
  payment?: {
    id: string;
    restaurantId: string;
    subscriptionId: string | null;
    orderId: string | null;
    amountInCents: number;
    currency: string;
    status: "PENDING" | "SUCCEEDED" | "FAILED" | "CANCELED" | "EXPIRED" | "REFUNDED";
    provider: "CASH" | "CARD" | "MANUAL" | "STRIPE" | "ZARINPAL" | "WALLET" | "DEPOSIT";
    providerPaymentId: string | null;
    providerTransactionId: string | null;
    paidAt: Date | null;
    failureReason: string | null;
  };
  restaurants: Array<{ id: string; name: string; slug: string }>;
}) {
  return (
    <ActionForm action={savePayment} className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      <input name="id" type="hidden" value={payment?.id ?? ""} />
      <input name="returnTo" type="hidden" value="/admin/payments" />
      <div className="space-y-2">
        <Label htmlFor={`restaurant-${payment?.id ?? "new"}`}>رستوران</Label>
        <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" defaultValue={payment?.restaurantId ?? restaurants[0]?.id ?? ""} id={`restaurant-${payment?.id ?? "new"}`} name="restaurantId">
          {restaurants.map((restaurant) => (
            <option key={restaurant.id} value={restaurant.id}>
              {restaurant.name}
            </option>
          ))}
        </select>
      </div>
      <Field label="Amount" name="amountInCents" defaultValue={payment?.amountInCents.toString() ?? "0"} type="number" />
      <CurrencySelect
        defaultValue={payment?.currency ?? "TOMAN"}
        id={`currency-${payment?.id ?? "new"}`}
        label="Currency"
      />
      <div className="space-y-2">
        <Label htmlFor={`status-${payment?.id ?? "new"}`}>وضعیت</Label>
        <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" defaultValue={payment?.status ?? "PENDING"} id={`status-${payment?.id ?? "new"}`} name="status">
          <option value="PENDING">در انتظار</option>
          <option value="SUCCEEDED">موفق</option>
          <option value="FAILED">ناموفق</option>
          <option value="CANCELED">لغوشده</option>
          <option value="EXPIRED">منقضی</option>
          <option value="REFUNDED">بازپرداخت‌شده</option>
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`provider-${payment?.id ?? "new"}`}>ارائه‌دهنده</Label>
        <select className="h-9 w-full rounded-md border bg-background px-3 text-sm" defaultValue={payment?.provider ?? "MANUAL"} id={`provider-${payment?.id ?? "new"}`} name="provider">
          <option value="MANUAL">دستی</option>
          <option value="CASH">نقدی</option>
          <option value="CARD">کارت</option>
        </select>
      </div>
      <Field label="شناسه پرداخت ارائه‌دهنده" name="providerPaymentId" defaultValue={payment?.providerPaymentId ?? ""} />
      <Field label="شناسه تراکنش ارائه‌دهنده" name="providerTransactionId" defaultValue={payment?.providerTransactionId ?? ""} />
      <Field label="تاریخ پرداخت" name="paidAt" defaultValue={payment?.paidAt ? new Date(payment.paidAt).toISOString().slice(0, 10) : ""} type="date" />
      <div className="space-y-2">
        <Label htmlFor={`subscription-${payment?.id ?? "new"}`}>شناسه اشتراک</Label>
        <Input defaultValue={payment?.subscriptionId ?? ""} id={`subscription-${payment?.id ?? "new"}`} name="subscriptionId" />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`order-${payment?.id ?? "new"}`}>شناسه سفارش</Label>
        <Input defaultValue={payment?.orderId ?? ""} id={`order-${payment?.id ?? "new"}`} name="orderId" />
      </div>
      <div className="md:col-span-2 xl:col-span-4 space-y-2">
        <Label htmlFor={`failure-${payment?.id ?? "new"}`}>دلیل خطا</Label>
        <textarea className="min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm" defaultValue={payment?.failureReason ?? ""} id={`failure-${payment?.id ?? "new"}`} name="failureReason" />
      </div>
      <div className="md:col-span-2 xl:col-span-4">
        <Button type="submit">
          <CreditCard className="size-4" /> Save payment
        </Button>
      </div>
    </ActionForm>
  );
}

function Field({
  label,
  name,
  defaultValue,
  type = "text",
}: {
  label: string;
  name: string;
  defaultValue?: string;
  type?: "text" | "date" | "number";
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      {type === "date" ? <PersianDatePicker defaultValue={defaultValue} id={name} name={name} aria-label={label} /> : <Input defaultValue={defaultValue} id={name} name={name} type={type} />}
    </div>
  );
}

function SelectField({
  label,
  name,
  value,
  options,
  labels,
}: {
  label: string;
  name: string;
  value: string;
  options: string[];
  labels?: string[];
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <select className="h-9 rounded-md border bg-background px-3 text-sm" defaultValue={value} id={name} name={name}>
        {options.map((option, index) => (
          <option key={option} value={option}>
            {labels?.[index] ?? (option === "all" ? "همه" : formatDisplayLabel(option))}
          </option>
        ))}
      </select>
    </div>
  );
}

function PaginationLink({
  currentPage,
  disabled,
  direction,
  searchParams,
}: {
  currentPage: number;
  disabled: boolean;
  direction: "prev" | "next";
  searchParams: Record<string, string | undefined>;
}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (value) params.set(key, value);
  }
  params.set("page", String(direction === "prev" ? currentPage - 1 : currentPage + 1));
  return (
    <Button asChild variant="outline">
      <Link href={disabled ? "/admin/payments" : `/admin/payments?${params.toString()}`}>{direction === "prev" ? "Previous" : "Next"}</Link>
    </Button>
  );
}

function Stat({ label, value }: { label: string; value: number|string }) {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-2xl font-semibold">{typeof value==="string" ? value : formatLocalizedNumber(value)}</p>
        <p className="text-sm text-muted-foreground">{label}</p>
      </CardContent>
    </Card>
  );
}
