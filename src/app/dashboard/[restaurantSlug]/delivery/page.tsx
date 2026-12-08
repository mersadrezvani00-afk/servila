import type { Prisma } from "@prisma/client";
import Link from "next/link";

import { FeatureGate } from "@/components/dashboard/feature-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { prisma } from "@/lib/prisma";
import { requireKitchenAccess, requireAdminCrossTenantAccess } from "@/lib/tenant";
import { assertStaffPermission } from "@/lib/staff-permissions";
import { formatLocalizedDateTime, formatLocalizedNumber, formatOrderMoney } from "@/lib/localization";
import { activeDeliveryStaffWhere, deliveryOrdersWhere, openDeliveriesWhere } from "@/lib/restaurant-followup";
import { assignDelivery } from "../operations/actions";

export const dynamic = "force-dynamic";

const deliveryLabels = {
  WAITING: "منتظر تخصیص",
  ASSIGNED: "تخصیص به مسئول",
  OUT_FOR_DELIVERY: "در مسیر ارسال",
  DELIVERED: "تحویل داده شده",
};
const historyPageSize = 20;
const deliveryOrderSelect = {
  id: true, orderNumber: true, createdAt: true, updatedAt: true, fulfilledAt: true,
  customerName: true, customerPhone: true, deliveryAddress: true,
  deliveryFeeInCents: true, currency: true, courierUserId: true, deliveryStatus: true,
} satisfies Prisma.OrderSelect;
const newestOrdersFirst = [
  { createdAt: "desc" },
  { orderNumber: "desc" },
] satisfies Prisma.OrderOrderByWithRelationInput[];

type DeliveryOrder = Prisma.OrderGetPayload<{ select: typeof deliveryOrderSelect }>;
type Courier = { userId: string; user: { name: string | null; email: string } };

export default async function DeliveryPage({
  params,
  searchParams,
}: {
  params: Promise<{ restaurantSlug: string }>;
  searchParams?: Promise<{ historyPage?: string | string[]; unassigned?: string | string[] }>;
}) {
  const { restaurantSlug } = await params, access = await requireKitchenAccess(restaurantSlug);
  if (access.isSuperAdmin) await requireAdminCrossTenantAccess("View delivery orders", access.restaurant.id);
  await assertStaffPermission(access, "delivery");
  const search = await searchParams;
  const requestedPage = search?.historyPage;
  return (
    <FeatureGate feature="orders" restaurantId={access.restaurant.id} restaurantSlug={restaurantSlug}>
      <Content id={access.restaurant.id} slug={restaurantSlug} canSettle={access.role === "RESTAURANT_OWNER" || access.isSuperAdmin} requestedPage={typeof requestedPage === "string" ? Number(requestedPage) : 1} unassignedOnly={search?.unassigned === "1"} />
    </FeatureGate>
  );
}

async function Content({ id, slug, requestedPage, unassignedOnly, canSettle }: { id: string; slug: string; requestedPage: number; unassignedOnly: boolean; canSettle: boolean }) {
  const historyWhere = { ...deliveryOrdersWhere(id), deliveryStatus: "DELIVERED" };
  const { restaurant, staff, active, history, total, page, pageCount } = await prisma.$transaction(async tx => {
    const [restaurant, staff, total] = await Promise.all([
      tx.restaurant.findUniqueOrThrow({ where: { id }, select: { timezone: true, locale: true } }),
      tx.restaurantUser.findMany({
        where: activeDeliveryStaffWhere(id),
        select: { userId: true, user: { select: { name: true, email: true } } },
      }),
      tx.order.count({ where: historyWhere }),
    ]);
    const pageCount = Math.max(1, Math.ceil(total / historyPageSize));
    const page = Number.isSafeInteger(requestedPage) ? Math.min(pageCount, Math.max(1, requestedPage)) : 1;
    const [active, history] = await Promise.all([
      tx.order.findMany({
        where: openDeliveriesWhere(id, unassignedOnly ? staff.map(member => member.userId) : undefined),
        select: deliveryOrderSelect, orderBy: newestOrdersFirst,
      }),
      tx.order.findMany({
        where: historyWhere, select: deliveryOrderSelect, orderBy: newestOrdersFirst,
        skip: (page - 1) * historyPageSize, take: historyPageSize,
      }),
    ]);
    return { restaurant, staff, active, history, total, page, pageCount };
  }, { isolationLevel: "RepeatableRead" });
  const number = (value: number) => formatLocalizedNumber(value, { locale: restaurant.locale });
  const deliveryHref = `/dashboard/${slug}/delivery`;
  const historyHref = (target: number) => `${deliveryHref}?historyPage=${target}${unassignedOnly ? "&unassigned=1" : ""}#delivery-history`;

  return (
    <div className="space-y-8" dir="rtl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">پیگیری ارسال سفارش</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">خروج سفارش پس از آماده‌شدن ممکن است. وضعیت آشپزخانه و پرداخت از اینجا تغییر نمی‌کند.</p>
        </div>
        {total > 0 ? <Button asChild variant="outline" className="min-h-11"><Link href="#delivery-history">رفتن به سوابق تحویل</Link></Button> : null}
        <Button asChild variant="outline" className="min-h-11"><Link href={`/dashboard/${slug}/delivery/my-trips`}>سفرهای من</Link></Button>
        {canSettle ? <Button asChild variant="outline" className="min-h-11"><Link href={`/dashboard/${slug}/delivery/settlements`}>تسویهٔ پیک‌ها</Link></Button> : null}
      </header>

      <section aria-labelledby="active-deliveries-title" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold" id="active-deliveries-title">{unassignedOnly ? "ارسال‌های بی‌مسئول" : "ارسال‌های باز"} <span className="ms-1 text-sm text-muted-foreground">({number(active.length)})</span></h2>
          <Button asChild variant="outline" className="min-h-11">
            <Link href={unassignedOnly ? deliveryHref : `${deliveryHref}?unassigned=1`}>{unassignedOnly ? "همهٔ ارسال‌های باز" : "فقط ارسال‌های بی‌مسئول"}</Link>
          </Button>
        </div>
        {active.length ? active.map(order => (
          <DeliveryCard key={`${order.id}:${order.updatedAt.toISOString()}`} order={order} timeZone={restaurant.timezone} slug={slug} staff={staff} />
        )) : <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">{unassignedOnly ? "ارسال بی‌مسئولی وجود ندارد." : "ارسالِ بازی برای پیگیری وجود ندارد."}</p>}
      </section>

      <section aria-labelledby="delivery-history-title" className="scroll-mt-6 space-y-3" id="delivery-history">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold" id="delivery-history-title">سوابق تحویل <span className="ms-1 text-sm text-muted-foreground">({number(total)})</span></h2>
          {pageCount > 1 ? (
            <nav aria-label="صفحه‌های سوابق تحویل" className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">صفحهٔ {number(page)} از {number(pageCount)}</span>
              {page > 1 ? <Button asChild variant="outline" className="min-h-11"><Link href={historyHref(page - 1)}>قبلی</Link></Button> : null}
              {page < pageCount ? <Button asChild variant="outline" className="min-h-11"><Link href={historyHref(page + 1)}>بعدی</Link></Button> : null}
            </nav>
          ) : null}
        </div>
        {history.length ? (
          <div className="grid gap-3 xl:grid-cols-2">
            {history.map(order => <DeliveryCard key={order.id} order={order} timeZone={restaurant.timezone} />)}
          </div>
        ) : <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">هنوز تحویلی ثبت نشده است.</p>}
      </section>
    </div>
  );
}

function DeliveryCard({ order, timeZone, slug, staff }: { order: DeliveryOrder; timeZone: string; slug?: string; staff?: Courier[] }) {
  const status = order.deliveryStatus ?? "WAITING";
  const statusLabel = deliveryLabels[status as keyof typeof deliveryLabels] ?? "وضعیت نامشخص";
  const selectClass = "mt-2 min-h-11 w-full rounded-lg border bg-background px-3";
  const activeCourier = staff?.find(member => member.userId === order.courierUserId);
  return (
    <Card>
      <CardHeader>
        <CardTitle>سفارش #{order.orderNumber.toLocaleString("fa-IR")} · {statusLabel}</CardTitle>
        <p className="text-xs text-muted-foreground">ثبت سفارش · {formatLocalizedDateTime(order.createdAt, { timeZone })}</p>
        {status === "DELIVERED" && order.fulfilledAt ? (
          <p className="text-xs text-muted-foreground">تحویل · {formatLocalizedDateTime(order.fulfilledAt, { timeZone })}</p>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        {(order.customerName || order.customerPhone) ? (
          <p className="text-sm">{order.customerName}{order.customerName && order.customerPhone ? " · " : ""}<bdi>{order.customerPhone}</bdi></p>
        ) : null}
        {order.deliveryAddress ? <p className="text-sm leading-7">{order.deliveryAddress}</p> : null}
        <p className="text-sm text-muted-foreground">هزینهٔ ارسال · {formatOrderMoney(order.deliveryFeeInCents, { currency: order.currency })}</p>
        {staff && order.courierUserId && !activeCourier ? <p className="text-xs text-muted-foreground">مسئول قبلی در فهرست افراد فعال نیست. یک مسئول فعال انتخاب کنید.</p> : null}
        {slug && staff ? (
          <ActionForm action={assignDelivery} className="grid items-end gap-3 sm:grid-cols-3">
            <input type="hidden" name="restaurantSlug" value={slug} />
            <input type="hidden" name="orderId" value={order.id} />
            <input type="hidden" name="version" value={order.updatedAt.toISOString()} />
            <div>
              <Label htmlFor={`${order.id}-courier`}>مسئول ارسال</Label>
              <select className={selectClass} id={`${order.id}-courier`} name="courierId" defaultValue={activeCourier?.userId ?? ""}>
                <option value="">تخصیص داده نشده</option>
                {staff.map(member => <option key={member.userId} value={member.userId}>{member.user.name || member.user.email}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor={`${order.id}-delivery-status`}>وضعیت</Label>
              <select className={selectClass} id={`${order.id}-delivery-status`} name="status" defaultValue={status}>
                {Object.entries(deliveryLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </div>
            <Button className="min-h-11" type="submit">ثبت وضعیت ارسال</Button>
          </ActionForm>
        ) : null}
      </CardContent>
    </Card>
  );
}
