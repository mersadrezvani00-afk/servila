"use client";

import { CreditCard, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast-provider";
import { customerPaymentErrorMessage, customerPaymentMessages, displayCustomerPaymentMessage } from "@/lib/payments/customer-messages";

type PaymentStartResponse = {
  success: boolean;
  message?: string;
  errorCode?: string;
  data?: { paymentUrl?: string };
};

export function StartOrderPaymentButton({
  appearance,
  autoStart = false,
  orderId,
  label = "پرداخت آنلاین با زرین‌پال",
  restaurantSlug,
  tableSessionId,
}: {
  appearance?: {
    backgroundColor: string;
    color: string;
    radius: string;
  };
  autoStart?: boolean;
  orderId: string;
  label?: string;
  restaurantSlug: string;
  tableSessionId?: string;
}) {
  return (
    <StartPaymentButton
      appearance={appearance}
      autoStart={autoStart}
      body={{
        orderId,
        restaurantSlug,
        ...(tableSessionId ? { tableSessionId } : {}),
      }}
      endpoint="/api/payments/order/start"
      label={label}
    />
  );
}

export function RetryOrderPaymentButton({ paymentId, accessToken }: { paymentId: string; accessToken: string }) {
  return <StartPaymentButton body={{ paymentId, accessToken }} endpoint="/api/payments/order/start" label="پرداخت دوبارهٔ همین سفارش" />;
}

export function StartSubscriptionPaymentButton({
  label = "پرداخت و فعال‌سازی",
  planId,
  restaurantSlug,
}: {
  label?: string;
  planId: string;
  restaurantSlug: string;
}) {
  return (
    <StartPaymentButton
      body={{ planId, restaurantSlug }}
      endpoint="/api/payments/subscription/start"
      label={label}
      variant="outline"
    />
  );
}

function StartPaymentButton({
  appearance,
  autoStart = false,
  body,
  endpoint,
  label,
  variant = "default",
}: {
  appearance?: {
    backgroundColor: string;
    color: string;
    radius: string;
  };
  autoStart?: boolean;
  body: Record<string, string>;
  endpoint: string;
  label: string;
  variant?: "default" | "outline";
}) {
  const [pending, setPending] = useState(false);
  const autoStarted = useRef(false);
  const toast = useToast();

  const startPayment = useCallback(async () => {
    if (pending) return;
    setPending(true);
    try {
      const response = await fetch(endpoint, {
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json()) as PaymentStartResponse;
      if (!response.ok || !result.success || !result.data?.paymentUrl) {
        const message = displayCustomerPaymentMessage(result.message, customerPaymentErrorMessage(result.errorCode));
        if (result.errorCode === "SUBSCRIPTION_PAYMENT_ALREADY_PENDING" || result.errorCode === "PAYMENT_INITIALIZATION_IN_PROGRESS") toast.info(message);
        else toast.error(message);
        return;
      }
      toast.success(displayCustomerPaymentMessage(result.message, customerPaymentMessages.redirecting));
      window.location.assign(result.data.paymentUrl);
    } catch {
      toast.error(customerPaymentMessages.connection);
    } finally {
      setPending(false);
    }
  }, [body, endpoint, pending, toast]);

  useEffect(() => {
    if (!autoStart || autoStarted.current) return;
    autoStarted.current = true;
    void startPayment();
  }, [autoStart, startPayment]);

  return (
    <Button
      className={
        variant === "default"
          ? "bg-primary text-primary-foreground hover:opacity-90"
          : ""
      }
      disabled={pending}
      onClick={startPayment}
      style={
        appearance
          ? {
              backgroundColor: appearance.backgroundColor,
              borderRadius: appearance.radius,
              color: appearance.color,
            }
          : undefined
      }
      type="button"
      variant={variant}
    >
      {pending ? (
        <LoaderCircle className="size-4 animate-spin" />
      ) : (
        <CreditCard className="size-4" />
      )}
      {pending ? "در حال اتصال به درگاه..." : label}
    </Button>
  );
}
