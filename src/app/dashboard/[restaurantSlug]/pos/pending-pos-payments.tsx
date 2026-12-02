"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Banknote, CreditCard, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast-provider";
import { formatLocalizedDateTime, formatLocalizedNumber, formatOrderMoney } from "@/lib/localization";
import { settlePosPayment } from "./actions";

type PendingPayment = {
  id: string;
  orderId: string;
  orderNumber: number;
  amountInCents: number;
  currency: string | null;
  createdAt: string;
  tableName: string | null;
  hasPartialPayment?: boolean;
  isQrCashBill?: boolean;
};

export function PendingPosPayments({
  locale,
  payments,
  restaurantSlug,
  timeZone,
}: {
  locale: string;
  payments: PendingPayment[];
  restaurantSlug: string;
  timeZone: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [isPending, startTransition] = useTransition();
  const [settledIds, setSettledIds] = useState<string[]>([]);
  const [confirmation, setConfirmation] = useState<{ id: string; method: "CASH" | "CARD" } | null>(null);
  const outstanding = payments.filter((payment) => !settledIds.includes(payment.id));

  if (outstanding.length === 0) return null;

  function settle(payment: PendingPayment, method: "CASH" | "CARD") {
    const formData = new FormData();
    formData.set("restaurantSlug", restaurantSlug);
    formData.set("orderId", payment.orderId);
    formData.set("paymentMethod", method);
    startTransition(async () => {
      const result = await settlePosPayment(formData);
      if (!result.success) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      setSettledIds((current) => [...current, payment.id]);
      setConfirmation(null);
      router.refresh();
    });
  }

  return (
    <Card className="mb-5 overflow-hidden border-border/70">
      <details>
        <summary className="flex min-h-14 cursor-pointer touch-manipulation items-center justify-between gap-3 px-4 py-3 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span>سفارش‌های در انتظار تسویه</span>
          <span className="rounded-full bg-primary/10 px-2.5 py-1 text-sm text-primary">
            {formatLocalizedNumber(outstanding.length, { locale })}
          </span>
        </summary>
        <div className="space-y-3 border-t p-4">
          <p className="text-xs text-muted-foreground">آخرین ۳۰ سفارش پرداخت‌نشده نمایش داده می‌شود. ثبت نقدی یا کارتخوان فقط پس از دریافت واقعی وجه انجام شود.</p>
          {outstanding.map((payment) => (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-background p-3" key={payment.id}>
              <div className="min-w-0">
                <p className="font-semibold">سفارش #{formatLocalizedNumber(payment.orderNumber, { locale })}</p>
                <p className="text-xs text-muted-foreground">
                  {payment.isQrCashBill ? "سفارش QR · پرداخت در محل · " : ""}
                  {payment.tableName ? `${payment.tableName} · ` : ""}
                  {formatLocalizedDateTime(payment.createdAt, { locale, timeZone })}
                </p>
                <p className="mt-1 text-sm font-semibold">{formatOrderMoney(payment.amountInCents, { currency: payment.currency, locale })}</p>
              </div>
              {!payment.currency || payment.isQrCashBill || payment.hasPartialPayment ? <Button asChild className="min-h-11" variant="outline"><Link href={`/dashboard/${restaurantSlug}/pos/bills?order=${payment.orderId}`}>{!payment.currency ? "بررسی واحد پول" : payment.isQrCashBill ? "دریافت وجه سفارش QR" : "ادامهٔ تسویهٔ مرحله‌ای"}</Link></Button> : confirmation?.id === payment.id ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs">دریافت {confirmation.method === "CASH" ? "نقدی" : "کارتخوان"} تأیید شود؟</span>
                  <Button className="min-h-11 touch-manipulation" disabled={isPending} onClick={() => settle(payment, confirmation.method)} size="sm" type="button">
                    {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                    تأیید تسویه
                  </Button>
                  <Button className="min-h-11 touch-manipulation" disabled={isPending} onClick={() => setConfirmation(null)} size="sm" type="button" variant="outline">انصراف</Button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Button className="min-h-11 touch-manipulation" disabled={isPending} onClick={() => setConfirmation({ id: payment.id, method: "CASH" })} size="sm" type="button" variant="outline"><Banknote className="size-4" /> نقدی</Button>
                  <Button className="min-h-11 touch-manipulation" disabled={isPending} onClick={() => setConfirmation({ id: payment.id, method: "CARD" })} size="sm" type="button" variant="outline"><CreditCard className="size-4" /> کارتخوان</Button>
                </div>
              )}
            </div>
          ))}
        </div>
      </details>
    </Card>
  );
}
