"use client";

import { Banknote, Eye, ShoppingCart, WalletCards } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { saveOrderingConfiguration } from "../actions";

import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";

type OrderingMode = "VIEW_ONLY" | "ORDER_ACTIVE";
type PaymentMode = "ONLINE_ONLY" | "CASH_ONLY" | "BOTH";

export function OrderingConfigurationForm({
  initialOrderingMode,
  initialPaymentMode,
  paymentsEnabled,
  restaurantSlug,
}: {
  initialOrderingMode: OrderingMode;
  initialPaymentMode: PaymentMode;
  paymentsEnabled: boolean;
  restaurantSlug: string;
}) {
  const [orderingMode, setOrderingMode] =
    useState<OrderingMode>(initialOrderingMode);
  const [paymentMode, setPaymentMode] =
    useState<PaymentMode>(initialPaymentMode);

  return (
    <ActionForm action={saveOrderingConfiguration} className="space-y-6">
      <input name="restaurantSlug" type="hidden" value={restaurantSlug} />

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">وضعیت سفارش‌گیری</legend>
        <div className="grid gap-3 md:grid-cols-2">
          <ModeOption
            checked={orderingMode === "VIEW_ONLY"}
            description="مشتری فقط منو را می‌بیند؛ سبد خرید و ثبت سفارش کاملاً غیرفعال است."
            icon={Eye}
            name="orderingMode"
            onChange={() => setOrderingMode("VIEW_ONLY")}
            title="فقط نمایش منو"
            value="VIEW_ONLY"
          />
          <ModeOption
            checked={orderingMode === "ORDER_ACTIVE"}
            description="سبد خرید، ثبت سفارش و روش‌های پرداخت انتخاب‌شده فعال هستند."
            icon={ShoppingCart}
            name="orderingMode"
            onChange={() => setOrderingMode("ORDER_ACTIVE")}
            title="فعال‌کردن سفارش‌گیری"
            value="ORDER_ACTIVE"
          />
        </div>
      </fieldset>

      {orderingMode === "ORDER_ACTIVE" && paymentsEnabled ? (
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold">روش پرداخت سفارش</legend>
          <p className="text-xs leading-5 text-muted-foreground">
            این تنظیم فقط برای سفارش مشتری است و روی پرداخت اشتراک رستوران اثری ندارد.
          </p>
          <div className="grid gap-3 md:grid-cols-3">
            <ModeOption
              checked={paymentMode === "ONLINE_ONLY"}
              description="پس از ثبت سفارش، مشتری مستقیماً به درگاه آنلاین منتقل می‌شود."
              icon={WalletCards}
              name="paymentMode"
              onChange={() => setPaymentMode("ONLINE_ONLY")}
              title="فقط پرداخت آنلاین"
              value="ONLINE_ONLY"
            />
            <ModeOption
              checked={paymentMode === "CASH_ONLY"}
              description="سفارش بدون درگاه ثبت می‌شود و مبلغ هنگام تحویل دریافت خواهد شد."
              icon={Banknote}
              name="paymentMode"
              onChange={() => setPaymentMode("CASH_ONLY")}
              title="فقط پرداخت نقدی"
              value="CASH_ONLY"
            />
            <ModeOption
              checked={paymentMode === "BOTH"}
              description="مشتری هنگام checkout بین پرداخت آنلاین و نقدی انتخاب می‌کند."
              icon={WalletCards}
              name="paymentMode"
              onChange={() => setPaymentMode("BOTH")}
              title="آنلاین و نقدی"
              value="BOTH"
            />
          </div>
        </fieldset>
      ) : orderingMode === "ORDER_ACTIVE" ? (
        <div className="rounded-2xl border border-dashed bg-muted/30 p-5">
          <input name="paymentMode" type="hidden" value="CASH_ONLY" />
          <div className="space-y-3">
            <p className="text-sm font-semibold">
              این قابلیت در پلن فعلی شما فعال نیست
            </p>
            <p className="text-sm leading-7 text-muted-foreground">
              پرداخت آنلاین در سیستم وجود دارد، اما در پلن فعلی شما قابل استفاده نیست.
            </p>
            <Button asChild type="button">
              <Link href={`/dashboard/${restaurantSlug}/billing`}>ارتقای پلن</Link>
            </Button>
          </div>
        </div>
      ) : (
        <input name="paymentMode" type="hidden" value={paymentMode} />
      )}

      <Button type="submit">ذخیره تنظیمات سفارش و پرداخت</Button>
    </ActionForm>
  );
}

function ModeOption({
  checked,
  description,
  icon: Icon,
  name,
  onChange,
  title,
  value,
}: {
  checked: boolean;
  description: string;
  icon: typeof Eye;
  name: string;
  onChange: () => void;
  title: string;
  value: string;
}) {
  return (
    <label
      className={`cursor-pointer rounded-xl border p-4 transition ${
        checked
          ? "border-primary bg-primary/5 ring-1 ring-primary/20"
          : "border-border bg-background hover:border-primary/40"
      }`}
    >
      <span className="flex items-start gap-3">
        <input
          checked={checked}
          className="mt-1 size-4 accent-primary"
          name={name}
          onChange={onChange}
          type="radio"
          value={value}
        />
        <span>
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Icon className="size-4 text-primary" />
            {title}
          </span>
          <span className="mt-2 block text-xs leading-5 text-muted-foreground">
            {description}
          </span>
        </span>
      </span>
    </label>
  );
}
