"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast-provider";
import { customerPaymentMessages, customerPaymentStatusMessage, displayCustomerPaymentMessage } from "@/lib/payments/customer-messages";

export function ReconcilePaymentButton({
  accessToken,
  paymentId,
}: {
  accessToken: string;
  paymentId: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, setPending] = useState(false);

  async function reconcile() {
    if (pending) return;
    setPending(true);
    try {
      const response = await fetch("/api/payments/reconcile", {
        body: JSON.stringify({ accessToken, paymentId }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const result = (await response.json()) as {
        message?: string;
        success?: boolean;
        data?: { status?: string };
      };
      const status = result.data?.status ?? (result.success ? "SUCCEEDED" : response.status === 202 ? "PENDING" : "FAILED");
      const message = displayCustomerPaymentMessage(result.message, customerPaymentStatusMessage(status));
      if (result.success) toast.success(message);
      else if (status === "PENDING" || status === "REFUNDED") toast.info(message);
      else toast.error(message);
      router.refresh();
    } catch {
      toast.error(customerPaymentMessages.connection);
    } finally {
      setPending(false);
    }
  }

  return (
    <Button
      className="w-full"
      disabled={pending}
      onClick={reconcile}
      type="button"
      variant="outline"
    >
      {pending ? (
        <LoaderCircle className="size-4 animate-spin" />
      ) : (
        <RefreshCw className="size-4" />
      )}
      {pending ? "در حال بررسی..." : "بررسی دوباره پرداخت"}
    </Button>
  );
}
