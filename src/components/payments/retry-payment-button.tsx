"use client";

import { LoaderCircle, RotateCcw } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast-provider";

type RetryResponse = {
  data?: {
    paymentUrl?: string;
    traceId?: string;
  };
  message?: string;
  success?: boolean;
};

export function RetryPaymentButton({
  paymentId,
  restaurantSlug,
}: {
  paymentId: string;
  restaurantSlug: string;
}) {
  const [pending, setPending] = useState(false);
  const toast = useToast();

  async function retryPayment() {
    if (pending) return;
    setPending(true);
    try {
      const response = await fetch("/api/payments/recovery/retry", {
        body: JSON.stringify({ paymentId, restaurantSlug }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json()) as RetryResponse;
      if (!response.ok || !result.success || !result.data?.paymentUrl) {
        throw new Error(result.message || "بازیابی پرداخت انجام نشد.");
      }
      toast.success(result.message || "درخواست پرداخت مجدداً ایجاد شد.");
      window.location.assign(result.data.paymentUrl);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "بازیابی پرداخت انجام نشد.",
      );
      setPending(false);
    }
  }

  return (
    <Button
      disabled={pending}
      onClick={retryPayment}
      size="sm"
      type="button"
      variant="outline"
    >
      {pending ? (
        <LoaderCircle className="size-3.5 animate-spin" />
      ) : (
        <RotateCcw className="size-3.5" />
      )}
      {pending ? "در حال بازیابی..." : "تلاش مجدد"}
    </Button>
  );
}
