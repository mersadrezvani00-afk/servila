"use client";

import { ErrorState } from "@/components/ui/error-state";

export default function AdminError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorState
      description="دریافت اطلاعات مدیریتی انجام نشد. عملیات قبلی شما دست‌نخورده باقی مانده است."
      reset={reset}
      title="پنل مدیریت بارگذاری نشد"
    />
  );
}
