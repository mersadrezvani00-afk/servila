import Link from "next/link";

import { ActionForm } from "@/components/ui/action-form";
import { FeatureGate } from "@/components/dashboard/feature-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatLocalizedDateTime, formatMoneyFromMinorUnits } from "@/lib/localization";
import { getPosShiftTotals } from "@/lib/pos-shifts";
import { prisma } from "@/lib/prisma";
import { requireRestaurantAccess } from "@/lib/tenant";
import { assertStaffPermission } from "@/lib/staff-permissions";
import { closePosShift, openPosShift, recordCashMovement } from "./actions";

export default async function PosShiftPage({ params }: { params: Promise<{ restaurantSlug: string }> }) {
  const { restaurantSlug } = await params;
  const access = await requireRestaurantAccess(restaurantSlug, ["RESTAURANT_OWNER", "STAFF"]);
  await assertStaffPermission(access, "shifts");
  return (
    <FeatureGate feature="orders" restaurantId={access.restaurant.id} restaurantSlug={restaurantSlug}>
      <ShiftContent restaurantId={access.restaurant.id} restaurantSlug={restaurantSlug} />
    </FeatureGate>
  );
}

async function ShiftContent({ restaurantId, restaurantSlug }: { restaurantId: string; restaurantSlug: string }) {
  const [restaurant, shifts] = await Promise.all([
    prisma.restaurant.findUniqueOrThrow({
      where: { id: restaurantId },
      select: { currency: true, locale: true, timezone: true, name: true },
    }),
    prisma.posShift.findMany({
      where: { restaurantId },
      orderBy: { openedAt: "desc" },
      take: 21,
      include: { movements: { orderBy: { createdAt: "desc" }, take: 30 } },
    }),
  ]);
  const openShift = shifts.find((shift) => shift.status === "OPEN");
  const closedShifts = shifts.filter((shift) => shift.status === "CLOSED").slice(0, 20);
  const totals = openShift ? await getPosShiftTotals(prisma, openShift, new Date()) : null;
  const pendingCount = openShift ? await prisma.payment.count({
    where: {
      restaurantId,
      orderId: { not: null },
      status: "PENDING",
      createdAt: { gte: openShift.openedAt },
    },
  }) : 0;
  const money = (amount: number, currency = restaurant.currency) =>
    formatMoneyFromMinorUnits(amount, { currency, locale: restaurant.locale });
  const date = (value: Date) =>
    formatLocalizedDateTime(value, { locale: restaurant.locale, timeZone: restaurant.timezone });

  return (
    <div className="space-y-6" dir="rtl">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">شیفت و تطبیق صندوق</h1>
          <p className="mt-1 text-sm text-muted-foreground">{restaurant.name} · موجودی نقدی، فروش ثبت‌شده و اختلاف شمارش را در پایان هر شیفت ثبت کنید.</p>
        </div>
        <Button asChild variant="outline"><Link href={`/dashboard/${restaurantSlug}/pos`}>بازگشت به صندوق فروش</Link></Button>
      </header>

      {!openShift ? (
        <Card>
          <CardHeader><CardTitle>افتتاح شیفت</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">موجودی نقدی واقعی ابتدای شیفت را وارد کنید. دریافت وجه سفارش‌های QR به شیفت باز نیاز دارد.</p>
            <ActionForm action={openPosShift} className="flex flex-wrap items-end gap-3">
              <input name="restaurantSlug" type="hidden" value={restaurantSlug} />
              <div className="min-w-56 space-y-2">
                <Label htmlFor="openingCash">موجودی نقدی ابتدا ({restaurant.currency})</Label>
                <Input defaultValue="0" id="openingCash" inputMode="decimal" name="openingCash" required />
              </div>
              <Button type="submit">باز کردن شیفت</Button>
            </ActionForm>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle>شیفت باز</CardTitle>
              <Badge variant="secondary">از {date(openShift.openedAt)}</Badge>
            </CardHeader>
            <CardContent className="space-y-4">
              {restaurant.currency !== openShift.currency ? (
                <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">واحد پول رستوران پس از افتتاح شیفت تغییر کرده است. فقط پرداخت‌های ثبت‌شده با واحد پول {openShift.currency} در محاسبات این شیفت منظور می‌شوند.</p>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Metric label="نقد مورد انتظار" value={money(totals?.expectedCash ?? 0, openShift.currency)} />
                <Metric label="کارتخوان ثبت‌شده" value={money(totals?.cardSales ?? 0, openShift.currency)} />
                <Metric label="پرداخت آنلاین موفق" value={money(totals?.onlineSales ?? 0, openShift.currency)} />
                <Metric label="سایر پرداخت‌ها" value={money(totals?.otherSales ?? 0, openShift.currency)} />
              </div>
              <div className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-3">
                <p>موجودی ابتدا: {money(openShift.openingCashInCents, openShift.currency)}</p>
                <p>فروش نقدی: {money(totals?.cashSales ?? 0, openShift.currency)}</p>
                <p>ورود/خروج نقدی: {money(totals?.cashMovements ?? 0, openShift.currency)}</p>
              </div>
              <p className="text-xs text-muted-foreground">فقط پرداخت‌های موفق سفارش‌ها از زمان افتتاح شیفت محاسبه می‌شوند. پرداخت آنلاین، مبلغ وصول‌شدهٔ درگاه است و به‌معنای تسویهٔ بانکی نیست. کارتخوان نیز بر پایهٔ ثبت دستی پرداخت در POS است.</p>
              {pendingCount > 0 ? <p className="rounded-lg border bg-muted/40 p-3 text-sm">{pendingCount} پرداخت سفارش هنوز در انتظار تأیید یا تسویه است و در جمع مبالغ بالا نیست.</p> : null}
            </CardContent>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>ورود یا خروج نقدی</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <ActionForm action={recordCashMovement} className="space-y-3">
                  <input name="restaurantSlug" type="hidden" value={restaurantSlug} />
                  <input name="shiftId" type="hidden" value={openShift.id} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-2"><Label htmlFor="movementDirection">نوع گردش</Label><select className="h-10 w-full rounded-md border bg-background px-3" id="movementDirection" name="direction"><option value="IN">ورود نقدی</option><option value="OUT">خروج نقدی</option></select></div>
                    <div className="space-y-2"><Label htmlFor="movementAmount">مبلغ ({openShift.currency})</Label><Input id="movementAmount" inputMode="decimal" name="amount" required /></div>
                  </div>
                  <div className="space-y-2"><Label htmlFor="movementReason">دلیل</Label><Input id="movementReason" maxLength={200} minLength={3} name="reason" placeholder="مثلاً برداشت تنخواه" required /></div>
                  <Button type="submit">ثبت گردش نقدی</Button>
                </ActionForm>
                {openShift.movements.length ? <div className="space-y-2 border-t pt-3 text-sm">{openShift.movements.map((movement) => <div className="flex justify-between gap-3" key={movement.id}><span>{movement.reason} <small className="text-muted-foreground">· {date(movement.createdAt)}</small></span><strong>{money(movement.amountInCents, openShift.currency)}</strong></div>)}</div> : <p className="text-sm text-muted-foreground">هنوز گردش نقدی ثبت نشده است.</p>}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>بستن و تطبیق صندوق</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">موجودی نقدی را واقعاً بشمارید و مبلغ کارتخوان را با گزارش دستگاه مقایسه کنید. اختلاف هر دو ذخیره می‌شود؛ پس از بستن امکان ویرایش این شیفت وجود ندارد.</p>
                <ActionForm action={closePosShift} className="space-y-3">
                  <input name="restaurantSlug" type="hidden" value={restaurantSlug} />
                  <input name="shiftId" type="hidden" value={openShift.id} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-2"><Label htmlFor="countedCash">نقد شمارش‌شده ({openShift.currency})</Label><Input id="countedCash" inputMode="decimal" name="countedCash" placeholder="0" required /></div>
                    <div className="space-y-2"><Label htmlFor="countedCard">جمع گزارش کارتخوان ({openShift.currency})</Label><Input id="countedCard" inputMode="decimal" name="countedCard" placeholder="0" required /></div>
                  </div>
                  <div className="space-y-2"><Label htmlFor="closingNote">یادداشت پایان شیفت (اختیاری)</Label><Input id="closingNote" maxLength={500} name="closingNote" placeholder="دلیل اختلاف یا توضیحات" /></div>
                  <label className="flex items-center gap-2 text-sm"><input name="confirmClose" required type="checkbox" /> مبالغ را بررسی کردم و بستن شیفت را تأیید می‌کنم.</label>
                  <Button type="submit">بستن شیفت و ثبت اختلاف</Button>
                </ActionForm>
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <Card>
        <CardHeader><CardTitle>شیفت‌های بسته‌شده</CardTitle></CardHeader>
        <CardContent>
          {closedShifts.length ? (
            <div className="overflow-x-auto"><table className="w-full min-w-[820px] text-sm"><thead className="border-b text-muted-foreground"><tr><th className="p-3 text-right">زمان</th><th className="p-3 text-right">نقد مورد انتظار / شمارش</th><th className="p-3 text-right">اختلاف نقدی</th><th className="p-3 text-right">کارت مورد انتظار / شمارش</th><th className="p-3 text-right">اختلاف کارت</th><th className="p-3 text-right">آنلاین</th></tr></thead><tbody className="divide-y">{closedShifts.map((shift) => <tr key={shift.id}><td className="p-3">{date(shift.openedAt)}<br /><span className="text-muted-foreground">تا {shift.closedAt ? date(shift.closedAt) : "-"}</span>{shift.closingNote ? <p className="mt-1 text-muted-foreground">{shift.closingNote}</p> : null}</td><td className="p-3">{money(shift.expectedCashInCents ?? 0, shift.currency)} / {money(shift.countedCashInCents ?? 0, shift.currency)}</td><td className="p-3 font-semibold">{money(shift.cashVarianceInCents ?? 0, shift.currency)}</td><td className="p-3">{money(shift.expectedCardInCents ?? 0, shift.currency)} / {money(shift.countedCardInCents ?? 0, shift.currency)}</td><td className="p-3 font-semibold">{money(shift.cardVarianceInCents ?? 0, shift.currency)}</td><td className="p-3">{money(shift.expectedOnlineInCents ?? 0, shift.currency)}</td></tr>)}</tbody></table></div>
          ) : <p className="text-sm text-muted-foreground">هنوز شیفت بسته‌شده‌ای وجود ندارد.</p>}
        </CardContent>
      </Card>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border bg-muted/20 p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-2 text-lg font-bold">{value}</p></div>;
}
