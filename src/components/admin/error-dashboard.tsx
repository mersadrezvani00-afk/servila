"use client";

import {
  AlertTriangle,
  Bug,
  Clipboard,
  Filter,
  HeartPulse,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast-provider";
import type {
  ErrorIntelligenceSnapshot,
  GroupedErrorLog,
  RootCauseTag,
} from "@/lib/errors";
import { formatLocalizedDateTime } from "@/lib/localization";
import { cn } from "@/lib/utils";
import { ObservationStatus } from "./observation-status";

type ErrorGroup = ErrorIntelligenceSnapshot["errorGroups"][number];

const modules = [
  "all",
  "payment",
  "order",
  "restaurant",
  "subscription",
  "system",
  "auth",
  "upload",
  "waiter",
] as const;
const severities = ["all", "LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

export function ErrorDashboard({
  initialErrors,
  initialIntelligence,
}: {
  initialErrors: GroupedErrorLog[];
  initialIntelligence: ErrorIntelligenceSnapshot;
}) {
  const [errors, setErrors] = useState(initialErrors);
  const [intelligence, setIntelligence] = useState(initialIntelligence);
  const [moduleFilter, setModuleFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [restaurantQuery, setRestaurantQuery] = useState("");
  const [traceQuery, setTraceQuery] = useState("");
  const [selected, setSelected] = useState<ErrorGroup | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const toast = useToast();

  const filteredGroups = useMemo(() => {
    const restaurantId = restaurantQuery.trim().toLowerCase();
    const traceId = traceQuery.trim().toLowerCase();
    return intelligence.errorGroups.filter(
      (entry) =>
        (moduleFilter === "all" || entry.module === moduleFilter) &&
        (severityFilter === "all" || entry.severity === severityFilter) &&
        (!restaurantId ||
          entry.affectedRestaurantIds.some((id) =>
            id.toLowerCase().includes(restaurantId),
          )) &&
        (!traceId ||
          entry.traceIds.some((id) => id.toLowerCase().includes(traceId))),
    );
  }, [
    intelligence.errorGroups,
    moduleFilter,
    restaurantQuery,
    severityFilter,
    traceQuery,
  ]);

  async function refreshErrors() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const response = await fetch("/api/admin/errors", { cache: "no-store" });
      const payload = (await response.json()) as Partial<
        ErrorIntelligenceSnapshot & { errors: GroupedErrorLog[] }
      > & { message?: string };
      if (
        !response.ok ||
        !payload.errors ||
        !payload.errorGroups ||
        !payload.moduleHealth ||
        !payload.providerHealth ||
        !payload.generatedAt ||
        payload.windowMinutes === undefined
      ) {
        throw new Error(payload.message || "Unable to load error intelligence.");
      }
      setErrors(payload.errors);
      setIntelligence({
        observationSource: payload.observationSource,
        errorGroups: payload.errorGroups,
        generatedAt: payload.generatedAt,
        moduleHealth: payload.moduleHealth,
        providerHealth: payload.providerHealth,
        windowMinutes: payload.windowMinutes,
      });
      toast.success("گزارش هوشمند خطاها به‌روزرسانی شد.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "به‌روزرسانی گزارش خطاها انجام نشد.",
      );
    } finally {
      setRefreshing(false);
    }
  }

  async function copyTraceId(traceId: string) {
    try {
      await navigator.clipboard.writeText(traceId);
      toast.success("Trace ID کپی شد.");
    } catch {
      toast.error("کپی Trace ID انجام نشد.");
    }
  }

  return (
    <div className="w-full space-y-8">
      {intelligence.observationSource ? <ObservationStatus source={intelligence.observationSource} /> : null}
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-primary">
            Error Intelligence
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            سلامت و خطاهای سیستم
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            خطاهای sanitize‌شده بر اساس code، provider و signature گروه‌بندی
            می‌شوند. پنجره سلامت فعلی {intelligence.windowMinutes} دقیقه است.
          </p>
        </div>
        <Button
          disabled={refreshing}
          onClick={refreshErrors}
          type="button"
          variant="outline"
        >
          <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
          به‌روزرسانی
        </Button>
      </section>

      <section>
        <div className="mb-3 flex items-center gap-2">
          <HeartPulse className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">سلامت ماژول‌ها</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {Object.entries(intelligence.moduleHealth).map(([module, health]) => (
            <div
              className="rounded-xl border border-border bg-card p-4 shadow-sm"
              key={module}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{module}</span>
                <HealthBadge status={health.status} />
              </div>
              <p className="mt-4 text-2xl font-semibold">
                {health.errorRate.toFixed(2)}%
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Top: {health.topError}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center gap-2">
          <Server className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">سلامت درگاه‌ها</h2>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {intelligence.providerHealth.map((health) => (
            <div
              className="rounded-xl border border-border bg-card p-4 shadow-sm"
              key={health.provider}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{health.provider}</span>
                <HealthBadge status={health.status} />
              </div>
              <div className="mt-4 flex items-end justify-between gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">Failure rate</p>
                  <p className="mt-1 text-xl font-semibold">
                    {health.failureRate.toFixed(2)}%
                  </p>
                </div>
                <Badge variant="outline">{health.lastErrorCode}</Badge>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <Filter className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">فیلتر گروه‌های خطا</h2>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <FilterSelect
            label="ماژول"
            onChange={setModuleFilter}
            options={modules}
            value={moduleFilter}
          />
          <FilterSelect
            label="شدت"
            onChange={setSeverityFilter}
            options={severities}
            value={severityFilter}
          />
          <FilterInput
            label="Restaurant ID"
            onChange={setRestaurantQuery}
            placeholder="شناسه رستوران"
            value={restaurantQuery}
          />
          <FilterInput
            label="Trace ID"
            onChange={setTraceQuery}
            placeholder="Trace ID"
            value={traceQuery}
          />
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 className="font-semibold">گروه‌های علت خطا</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {filteredGroups.length} گروه · {errors.length} گروه Trace-level
            </p>
          </div>
          <Bug className="size-5 text-primary" />
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-border text-right">
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                {[
                  "شدت",
                  "گروه / کد",
                  "پیام",
                  "Root cause",
                  "Provider",
                  "رستوران‌ها",
                  "تعداد",
                  "آخرین رخداد",
                ].map((label) => (
                  <th className="px-4 py-3 font-medium" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredGroups.length ? (
                filteredGroups.map((entry) => (
                  <tr
                    className="cursor-pointer transition-colors hover:bg-primary/5"
                    key={entry.errorGroupId}
                    onClick={() => setSelected(entry)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelected(entry);
                      }
                    }}
                    tabIndex={0}
                  >
                    <td className="px-4 py-4">
                      <SeverityBadge severity={entry.severity} />
                    </td>
                    <td className="px-4 py-4">
                      <p className="font-mono text-xs font-semibold">
                        {entry.errorGroupId}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                        {entry.code}
                      </p>
                    </td>
                    <td className="max-w-xs px-4 py-4">
                      <p className="line-clamp-2 text-sm">{entry.message}</p>
                    </td>
                    <td className="px-4 py-4">
                      <RootCauseBadge tag={entry.rootCauseTag} />
                    </td>
                    <td className="px-4 py-4 text-sm">
                      {entry.provider ?? "internal"}
                    </td>
                    <td className="px-4 py-4 text-sm">
                      {entry.affectedRestaurantIds.length}
                    </td>
                    <td className="px-4 py-4 text-sm font-medium">
                      {entry.count}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-xs text-muted-foreground">
                      {formatLocalizedDateTime(entry.lastOccurrence)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td className="px-6 py-16 text-center" colSpan={8}>
                    <Bug className="mx-auto size-8 text-muted-foreground/40" />
                    <p className="mt-3 text-sm font-medium">
                      گروه خطایی در این فیلتر وجود ندارد
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selected ? (
        <ErrorDetailDrawer
          entry={selected}
          onClose={() => setSelected(null)}
          onCopy={(traceId) => copyTraceId(traceId)}
          onFilter={(traceId) => {
            setTraceQuery(traceId);
            setSelected(null);
          }}
          onRetry={() =>
            toast.info("Retry فقط placeholder است و عملیاتی اجرا نمی‌کند.")
          }
        />
      ) : null}
    </div>
  );
}

function ErrorDetailDrawer({
  entry,
  onClose,
  onCopy,
  onFilter,
  onRetry,
}: {
  entry: ErrorGroup;
  onClose: () => void;
  onCopy: (traceId: string) => void;
  onFilter: (traceId: string) => void;
  onRetry: () => void;
}) {
  // Shared snapshots list the most recently observed trace first.
  const latestTraceId = entry.traceIds[0] ?? "—";
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      element?.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);
  return (
    <dialog
      aria-labelledby={titleId}
      aria-modal="true"
      className="fixed inset-0 z-[80] m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-black/35 p-0 text-foreground backdrop:bg-transparent backdrop-blur-[2px]"
      ref={dialog}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        )).filter((control) => control.tabIndex >= 0 && control.getClientRects().length > 0);
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first && last) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && document.activeElement === last && first) {
          event.preventDefault(); first.focus();
        }
      }}
      onClick={onClose}
      role="dialog"
    >
      <aside
        className="admin-drawer-enter absolute inset-y-0 right-0 flex w-full max-w-[520px] flex-col border-l border-border bg-card shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold" id={titleId}>تحلیل گروه خطا</h2>
              <SeverityBadge severity={entry.severity} />
            </div>
            <p className="mt-1.5 font-mono text-xs text-muted-foreground">
              {entry.errorGroupId}
            </p>
          </div>
          <Button
            aria-label="بستن"
            autoFocus
            onClick={onClose}
            size="icon"
            type="button"
            variant="ghost"
          >
            <X className="size-4" />
          </Button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
          <dl className="grid gap-5 text-sm">
            <Detail label="پیام امن" value={entry.message} />
            <Detail label="Internal code" mono value={entry.code} />
            <Detail label="Root cause" value={entry.rootCauseTag} />
            <Detail label="Provider" value={entry.provider ?? "internal"} />
            <Detail label="Module" value={entry.module} />
            <Detail label="Signature" mono value={entry.errorSignature} />
            <Detail label="آخرین Trace ID" mono value={latestTraceId} />
            <Detail
              label="Affected restaurants"
              mono
              value={entry.affectedRestaurantIds.join(", ") || "—"}
            />
            <Detail label="تعداد رخداد" value={String(entry.count)} />
            <Detail
              label="اولین مشاهده"
              value={formatLocalizedDateTime(entry.firstSeenAt)}
            />
            <Detail
              label="آخرین مشاهده"
              value={formatLocalizedDateTime(entry.lastOccurrence)}
            />
          </dl>

          <div className="mt-8">
            <h3 className="text-sm font-semibold">Trace IDها</h3>
            <div className="mt-3 divide-y divide-border rounded-xl border border-border">
              {entry.traceIds.map((traceId) => (
                <button
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left font-mono text-xs hover:bg-muted/40"
                  key={traceId}
                  onClick={() => onCopy(traceId)}
                  type="button"
                >
                  <span className="truncate" dir="ltr">
                    {traceId}
                  </span>
                  <Clipboard className="size-3.5 shrink-0" />
                </button>
              ))}
            </div>
          </div>

          <div className="mt-8">
            <h3 className="text-sm font-semibold">تاریخچه رخداد</h3>
            <div className="mt-3 divide-y divide-border rounded-xl border border-border">
              {entry.history.map((timestamp, index) => (
                <div
                  className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                  key={`${timestamp}:${index}`}
                >
                  <span className="text-muted-foreground">
                    رخداد {entry.history.length - index}
                  </span>
                  <span dir="ltr">
                    {formatLocalizedDateTime(timestamp)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <footer className="grid gap-2 border-t border-border bg-card px-6 py-4 sm:grid-cols-2">
          <Button
            disabled={latestTraceId === "—"}
            onClick={() => onCopy(latestTraceId)}
            type="button"
            variant="outline"
          >
            <Clipboard className="size-4" />
            کپی Trace ID
          </Button>
          <Button
            disabled={latestTraceId === "—"}
            onClick={() => onFilter(latestTraceId)}
            type="button"
            variant="outline"
          >
            <Search className="size-4" />
            فیلتر با Trace ID
          </Button>
          <Button
            className="sm:col-span-2"
            onClick={onRetry}
            type="button"
            variant="outline"
          >
            <RotateCcw className="size-4" />
            Retry placeholder
          </Button>
        </footer>
      </aside>
    </dialog>
  );
}

function HealthBadge({
  status,
}: {
  status: "OK" | "DEGRADED" | "DOWN";
}) {
  return (
    <span
      className={cn(
        "rounded-full border px-2.5 py-1 text-[10px] font-semibold",
        status === "OK" && "border-success-border bg-success-muted text-success",
        status === "DEGRADED" &&
          "border-warning-border bg-warning-muted text-warning",
        status === "DOWN" && "border-destructive-border bg-destructive-muted text-destructive",
      )}
    >
      {status}
    </span>
  );
}

function RootCauseBadge({ tag }: { tag: RootCauseTag }) {
  return (
    <span className="inline-flex rounded-full border border-border bg-muted/40 px-2.5 py-1 text-[10px] font-semibold text-foreground/80">
      {tag}
    </span>
  );
}

function SeverityBadge({ severity }: { severity: ErrorGroup["severity"] }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold",
        severity === "LOW" && "border-border bg-muted text-muted-foreground",
        severity === "MEDIUM" &&
          "border-warning-border bg-warning-muted text-warning",
        severity === "HIGH" &&
          "border-primary/35 bg-accent text-accent-foreground",
        severity === "CRITICAL" && "border-destructive-border bg-destructive-muted text-destructive",
      )}
    >
      <AlertTriangle className="size-3" />
      {severity}
    </span>
  );
}

function FilterSelect({
  label,
  onChange,
  options,
  value,
}: {
  label: string;
  onChange: (value: string) => void;
  options: readonly string[];
  value: string;
}) {
  return (
    <label className="grid gap-2 text-xs font-medium text-foreground/80">
      {label}
      <select
        className="h-10 rounded-xl border border-border bg-card px-3 text-sm outline-none focus:border-primary"
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option === "all" ? "همه" : option}
          </option>
        ))}
      </select>
    </label>
  );
}

function FilterInput({
  label,
  onChange,
  placeholder,
  value,
}: {
  label: string;
  onChange: (value: string) => void;
  placeholder: string;
  value: string;
}) {
  return (
    <label className="grid gap-2 text-xs font-medium text-foreground/80">
      {label}
      <Input
        dir="ltr"
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        value={value}
      />
    </label>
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
      <dd
        className={cn(
          "mt-1.5 break-words text-foreground",
          mono && "font-mono text-xs leading-6",
        )}
        dir={mono ? "ltr" : undefined}
      >
        {value}
      </dd>
    </div>
  );
}
