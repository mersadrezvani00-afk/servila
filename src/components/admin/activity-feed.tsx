"use client";

import Link from "next/link";
import { AlertTriangle, ChevronLeft, Info, RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";

import { ActionDrawer } from "@/components/ui/action-drawer";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ActivityItem = {
  action: string;
  actor: string;
  createdAt: string;
  entityType: string;
  id: string;
  metadata: string | null;
  restaurant: string | null;
  restaurantHref: string | null;
  severity: "info" | "warning" | "critical";
  type: "user" | "restaurant" | "payment" | "system";
};

const filters = [
  { id: "all", label: "همه" },
  { id: "user", label: "کاربر" },
  { id: "restaurant", label: "رستوران" },
  { id: "payment", label: "پرداخت" },
  { id: "system", label: "سیستم" },
] as const;

export function ActivityFeed({ items }: { items: ActivityItem[] }) {
  const [filter, setFilter] = useState<(typeof filters)[number]["id"]>("all");
  const filtered = useMemo(
    () => (filter === "all" ? items : items.filter((item) => item.type === filter)),
    [filter, items],
  );

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {filters.map((item) => (
          <button
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
              filter === item.id ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:bg-muted/80",
            )}
            key={item.id}
            onClick={() => setFilter(item.id)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="mt-5 divide-y divide-border">
        {filtered.length ? (
          filtered.map((item) => (
            <ActionDrawer
              description={item.createdAt}
              key={item.id}
              status={<SeverityDot severity={item.severity} />}
              title="جزئیات فعالیت"
              trigger={
                <>
                  <SeverityDot severity={item.severity} />
                  <span className="min-w-0 flex-1 text-right">
                    <span className="block truncate text-sm font-medium text-foreground">{item.action}</span>
                    <span className="mt-1 block truncate text-xs text-muted-foreground">
                      {item.restaurant ?? item.entityType} · {item.actor}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] text-muted-foreground/70">{item.createdAt}</span>
                  <ChevronLeft className="mt-0.5 size-4 shrink-0 text-muted-foreground/70" />
                </>
              }
              triggerClassName="h-auto w-full justify-start rounded-none px-0 py-4 font-normal shadow-none hover:bg-muted/40"
              triggerVariant="ghost"
            >
              <dl className="grid gap-5 text-sm">
                <Detail label="عملیات" value={item.action} />
                <Detail label="عامل" value={item.actor} />
                <Detail label="نوع موجودیت" value={item.entityType} />
                <Detail label="رستوران" value={item.restaurant ?? "—"} />
                <Detail label="سطح" value={item.severity} />
                <Detail label="Metadata" value={item.metadata ?? "—"} mono />
              </dl>
              <div className="mt-8 grid gap-2">
                {item.restaurantHref ? (
                  <Button asChild className="bg-primary text-primary-foreground hover:opacity-90">
                    <Link href={item.restaurantHref}>باز کردن رستوران</Link>
                  </Button>
                ) : null}
                {item.type === "payment" ? (
                  <Button asChild variant="outline">
                    <Link href="/admin/payments">
                      <RotateCcw className="size-4" />
                      بررسی و تلاش مجدد
                    </Link>
                  </Button>
                ) : null}
              </div>
            </ActionDrawer>
          ))
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">فعالیتی در این فیلتر وجود ندارد.</p>
        )}
      </div>
    </>
  );
}

function SeverityDot({ severity }: { severity: ActivityItem["severity"] }) {
  return (
    <span
      className={cn(
        "mt-1 grid size-7 shrink-0 place-items-center rounded-lg",
        severity === "critical" && "bg-destructive-muted text-destructive",
        severity === "warning" && "bg-warning-muted text-warning",
        severity === "info" && "bg-muted text-muted-foreground",
      )}
    >
      {severity === "info" ? <Info className="size-3.5" /> : <AlertTriangle className="size-3.5" />}
    </span>
  );
}

function Detail({
  label,
  mono,
  value,
}: {
  label: string;
  mono?: boolean;
  value: string;
}) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted-foreground/70">{label}</dt>
      <dd className={cn("mt-1.5 break-words text-foreground", mono && "font-mono text-xs leading-6")} dir={mono ? "ltr" : undefined}>
        {value}
      </dd>
    </div>
  );
}
