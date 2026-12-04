import { BellRing } from "lucide-react";
import Link from "next/link";

export function AdminAlertIndicator({
  criticalCount,
  openCount,
}: {
  criticalCount: number;
  openCount: number;
}) {
  return (
    <Link
      aria-label={`${openCount} هشدار عملیاتی فعال`}
      className="relative grid size-9 place-items-center rounded-xl border border-border bg-card text-foreground/80 transition-colors hover:bg-primary/5 hover:text-primary"
      href="/admin/alerts"
      title="هشدارهای عملیاتی"
    >
      <BellRing className="size-4" />
      {openCount > 0 ? (
        <span
          className={
            criticalCount > 0
              ? "absolute -left-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-5 text-destructive-foreground"
              : "absolute -left-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-5 text-primary-foreground"
          }
        >
          {openCount > 99 ? "99+" : openCount}
        </span>
      ) : null}
    </Link>
  );
}
