"use client";

import { Copy, RotateCcw, Undo2 } from "lucide-react";

import { useToast } from "@/components/ui/toast-provider";

export function CopyTransactionButton({ value }: { value: string }) {
  const toast = useToast();

  return (
    <button
      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm transition-colors hover:bg-muted/40"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast.success("شناسه تراکنش کپی شد.");
        } catch {
          toast.error("کپی شناسه تراکنش انجام نشد.");
        }
      }}
      type="button"
    >
      <Copy className="size-4" />
      کپی شناسه تراکنش
    </button>
  );
}

export function UnavailablePaymentAction({
  action,
}: {
  action: "retry" | "refund";
}) {
  const toast = useToast();
  const Icon = action === "retry" ? RotateCcw : Undo2;

  return (
    <button
      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted/40"
      onClick={() =>
        toast.info(
          action === "retry"
            ? "Retry مستقیم برای این درگاه به اتصال provider نیاز دارد."
            : "بازپرداخت مستقیم برای این درگاه به اتصال provider نیاز دارد.",
        )
      }
      type="button"
    >
      <Icon className="size-4" />
      {action === "retry" ? "تلاش مجدد" : "بازپرداخت"}
    </button>
  );
}
