"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";

export function ErrorState({
  description = "بارگذاری این بخش انجام نشد. اطلاعات شما تغییری نکرده است.",
  reset,
  title = "مشکلی در نمایش صفحه رخ داد",
}: {
  description?: string;
  reset: () => void;
  title?: string;
}) {
  return (
    <div className="mx-auto grid min-h-[50vh] max-w-xl place-items-center px-5 py-12 text-center">
      <div className="w-full rounded-xl border bg-card p-8 shadow-sm">
        <span className="mx-auto grid size-12 place-items-center rounded-xl bg-destructive/10 text-destructive">
          <AlertTriangle className="size-5" />
        </span>
        <h1 className="mt-5 text-xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {description}
        </p>
        <Button className="mt-6" onClick={reset} type="button">
          <RotateCcw className="size-4" />
          تلاش دوباره
        </Button>
      </div>
    </div>
  );
}
