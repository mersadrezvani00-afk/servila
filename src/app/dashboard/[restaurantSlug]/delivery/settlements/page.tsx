import { randomUUID } from "node:crypto";
import Link from "next/link";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatLocalizedDateTime, formatOrderMoney } from "@/lib/localization";
import { prisma } from "@/lib/prisma";
import { requireRestaurantOwner } from "@/lib/tenant";
import { saveCourierLedger } from "./actions";

export default async function CourierSettlementsPage({ params, searchParams }: { params: Promise<{ restaurantSlug: string }>; searchParams: Promise<{ page?: string; view?: string }> }) {
  const [{ restaurantSlug }, query] = await Promise.all([params, searchParams]);
  const { restaurant } = await requireRestaurantOwner(restaurantSlug);
  const page = Math.max(1, Math.min(500, Math.floor(Number(query.page)) || 1));
  return <FeatureGate feature="orders" restaurantId={restaurant.id} restaurantSlug={restaurant.slug}>
    <Settlements restaurant={restaurant} page={page} settled={query.view === "settled"} />
  </FeatureGate>;
}

async function Settlements({ restaurant, page, settled }: { restaurant: { id: string; slug: string }; page: number; settled: boolean }) {
  const base = `/dashboard/${restaurant.slug}/delivery/settlements`;
  const [orders, shifts, pendingTotals, config] = await Promise.all([
    prisma.order.findMany({
      where: { restaurantId: restaurant.id, fulfillmentType: "DELIVERY", deliveryStatus: "DELIVERED", courierUserId: { not: null },
        status: { notIn: ["REJECTED", "CANCELLED"] },
        ...(settled ? { courierSettlement: { is: { settledAt: { not: null } } } } : { OR: [{ courierSettlement: null }, { courierSettlement: { is: { settledAt: null } } }] }),
      },
      select: { id: true, orderNumber: true, courierUserId: true, currency: true, courierSettlement: { include: { adjustments: { orderBy: { createdAt: "desc" }, take: 50 } } } },
      orderBy: [{ fulfilledAt: "desc" }, { id: "asc" }], take: 16, skip: (page - 1) * 15,
    }),
    prisma.posShift.findMany({ where: { restaurantId: restaurant.id, status: "OPEN" }, select: { id: true, currency: true, openedAt: true } }),
    prisma.courierSettlement.groupBy({ by: ["courierUserId", "currency"], where: { restaurantId: restaurant.id, settledAt: null },
      _sum: { cashInCents: true, wageInCents: true }, orderBy: { courierUserId: "asc" }, take: 100,
    }),
    prisma.restaurant.findUniqueOrThrow({ where: { id: restaurant.id }, select: { timezone: true } }),
  ]);
  const ids = [...new Set([...orders.flatMap(order => order.courierUserId ? [order.courierUserId] : []), ...pendingTotals.map(total => total.courierUserId)])];
  const persons = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } });
  const person = (id: string | null) => {
    const record = persons.find(row => row.id === id);
    return record?.name || record?.email || "پیک";
  };
  const date = (value: Date) => formatLocalizedDateTime(value, { timeZone: config.timezone });
  return <div className="max-w-4xl space-y-5">
    <h1 className="text-2xl font-bold">تسویهٔ پیک‌ها</h1>
    <nav className="flex gap-2" aria-label="وضعیت تسویه">
      <Button size="sm" variant={settled ? "outline" : "default"} asChild><Link href={base}>ماندهٔ باز</Link></Button>
      <Button size="sm" variant={settled ? "default" : "outline"} asChild><Link href={`${base}?view=settled`}>سوابق تسویه</Link></Button>
    </nav>
    {!settled && pendingTotals.length ? <section className="space-y-2 rounded-xl border bg-card p-4">
      <h2 className="font-bold">مانده از سفرهای ثبت‌شده</h2>
      {pendingTotals.map(total => {
        const net = (total._sum.cashInCents ?? 0) - (total._sum.wageInCents ?? 0);
        const money = (value: number) => formatOrderMoney(value, { currency: total.currency });
        return <p className="text-sm leading-6" key={`${total.courierUserId}:${total.currency}`}>{person(total.courierUserId)} · وجه نزد پیک {money(total._sum.cashInCents ?? 0)} · دستمزد پرداختنی {money(total._sum.wageInCents ?? 0)} · {net >= 0 ? "مانده به نفع صندوق" : "مانده به نفع پیک"} {money(Math.abs(net))}</p>;
      })}
    </section> : null}
    {orders.length ? orders.slice(0, 15).map(order => {
      const row = order.courierSettlement;
      const action = saveCourierLedger.bind(null, restaurant.slug, order.id);
      const matching = shifts.filter(shift => shift.currency === order.currency);
      const money = (value: number) => formatOrderMoney(value, { currency: order.currency });
      const typedAmount = (value: number) => order.currency === "USD" ? (value / 100).toFixed(2) : String(value);
      const shiftFields = <label className="grid gap-1 text-sm">شیفت صندوق
        <select name="shiftId" required className="min-h-11 rounded-lg border bg-background px-3">
          {matching.map(shift => <option value={shift.id} key={shift.id}>شیفت {date(shift.openedAt)}</option>)}
        </select>
      </label>;
      return <section className="space-y-4 rounded-xl border bg-card p-5" key={order.id}>
        <h2 className="text-lg font-semibold">سفارش {order.orderNumber.toLocaleString("fa-IR")} · {person(order.courierUserId)}</h2>
        {!order.currency ? <p className="text-sm">واحد پول سفارش نیاز به بررسی دارد.</p> :
          row?.settledAt ? <>
            <p className="text-sm">وجه دریافت‌شده {money(row.cashInCents)} · دستمزد {money(row.wageInCents)}</p>
            <p className="text-xs text-muted-foreground">تسویه {date(row.settledAt)} · شناسه <bdi dir="ltr">{row.id}</bdi></p>
            <p className="text-xs text-muted-foreground">شیفت <bdi dir="ltr">{row.shiftId}</bdi>{row.cashReceiptId ? <> · رسید <bdi dir="ltr">{row.cashReceiptId}</bdi></> : null}</p>
            {row.adjustments.map(entry => <p key={entry.id} className="text-sm">{date(entry.createdAt)} · اصلاح وجه {money(entry.cashDelta)} · اصلاح دستمزد {money(entry.wageDelta)} · {entry.reason}</p>)}
            {matching.length ? <details>
              <summary className="min-h-11 cursor-pointer text-sm font-semibold">سند اصلاحی نقدی</summary>
              <ActionForm action={action} className="space-y-3">
                <input type="hidden" name="operation" value="adjust" /><input type="hidden" name="requestId" value={randomUUID()} />
                <p className="text-sm text-muted-foreground">تغییر را با علامت مبلغ وارد کنید. اصلاح نقدی در همان شیفت ثبت می‌شود.</p>
                <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm">اصلاح وجه دریافتی<Input name="cash" inputMode="decimal" required defaultValue="0" /></label>
                  <label className="grid gap-1 text-sm">اصلاح دستمزد<Input name="wage" inputMode="decimal" required defaultValue="0" /></label></div>
                {shiftFields}
                <label className="grid gap-1 text-sm">دلیل اصلاح<Input name="reason" required minLength={3} maxLength={200} /></label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirmed" required />جابه‌جایی واقعی وجه را تأیید می‌کنم.</label>
                <Button type="submit">ثبت سند اصلاحی</Button>
              </ActionForm>
            </details> : null}
          </> : <>
            <ActionForm action={action} className="space-y-3">
              <input type="hidden" name="operation" value="record" />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm">وجه نقدی که پیک از مشتری گرفته<Input name="cash" required inputMode="decimal" defaultValue={typedAmount(row?.cashInCents ?? 0)} /></label>
                <label className="grid gap-1 text-sm">دستمزد نقدی پیک<Input name="wage" required inputMode="decimal" defaultValue={typedAmount(row?.wageInCents ?? 0)} /></label>
              </div>
              <Button variant="outline" type="submit">ذخیرهٔ مبالغ سفر</Button>
            </ActionForm>
            {row && matching.length ? <ActionForm action={action} className="space-y-3 border-t pt-3">
              <input type="hidden" name="operation" value="settle" /><input type="hidden" name="version" value={row.updatedAt.toISOString()} />
              <p className="text-sm">دریافت از پیک {money(row.cashInCents)} · پرداخت به پیک {money(row.wageInCents)}</p>
              {shiftFields}
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirmed" required />مبالغ بالا در صندوق دریافت و پرداخت شدند.</label>
              <Button type="submit">ثبت تسویه در صندوق</Button>
            </ActionForm> : row ? <p className="text-sm text-muted-foreground">برای ثبت تسویه، شیفتی با واحد پول این سفارش باز کنید.</p> : null}
          </>}
      </section>;
    }) : <p className="text-sm text-muted-foreground">سفری در این بخش وجود ندارد.</p>}
    <nav className="flex gap-3 text-sm" aria-label="صفحه‌های تسویه">
      {page > 1 ? <Link className="text-primary underline" href={`${base}?view=${settled ? "settled" : "open"}&page=${page - 1}`}>صفحهٔ قبل</Link> : null}
      {orders.length > 15 && page < 500 ? <Link className="text-primary underline" href={`${base}?view=${settled ? "settled" : "open"}&page=${page + 1}`}>صفحهٔ بعد</Link> : null}
    </nav>
  </div>;
}
