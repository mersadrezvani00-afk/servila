"use client";

import { ErrorState } from "@/components/ui/error-state";

export default function DashboardError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorState
      description="دریافت اطلاعات رستوران انجام نشد. چند لحظه بعد دوباره تلاش کنید."
      reset={reset}
      title="داشبورد بارگذاری نشد"
    />
  );
}
