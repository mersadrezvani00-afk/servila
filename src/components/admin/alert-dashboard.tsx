"use client";
import { ObservationStatus } from "./observation-status";

import {
  AlertTriangle,
  CheckCircle2,
  Clipboard,
  RefreshCw,
  Search,
  ShieldAlert,
} from "lucide-react";
import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast-provider";
import type {
  AlertResolutionStatus,
  AlertSeverity,
  AlertSnapshot,
  SystemAlert,
} from "@/lib/alerting";
import {
  formatLocalizedDateTime,
  formatLocalizedNumber,
} from "@/lib/localization";
import { cn } from "@/lib/utils";

const modules = ["all", "payment", "order", "system"] as const;
const statuses = ["all", "OPEN", "RESOLVED"] as const;

export function AlertDashboard({
  initialSnapshot,
}: {
  initialSnapshot: AlertSnapshot;
}) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [moduleFilter, setModuleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [traceQuery, setTraceQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const toast = useToast();

  const filteredAlerts = useMemo(() => {
    const trace = traceQuery.trim().toLowerCase();
    return snapshot.alerts.filter(
      (alert) =>
        (moduleFilter === "all" || alert.module === moduleFilter) &&
        (statusFilter === "all" ||
          alert.resolutionStatus === statusFilter) &&
        (!trace || alert.traceId?.toLowerCase().includes(trace)),
    );
  }, [moduleFilter, snapshot.alerts, statusFilter, traceQuery]);

  async function refreshAlerts() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const response = await fetch("/api/admin/alerts", {
        cache: "no-store",
      });
      const payload = (await response.json()) as AlertSnapshot & {
        message?: string;
      };
      if (!response.ok || !Array.isArray(payload.alerts)) {
        throw new Error(payload.message || "دریافت هشدارها ناموفق بود.");
      }
      setSnapshot(payload);
      toast.success("هشدارها به‌روزرسانی شدند.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "دریافت هشدارها ناموفق بود.",
      );
    } finally {
      setRefreshing(false);
    }
  }

  async function markResolved(alertId: string) {
    if (resolvingId) return;
    setResolvingId(alertId);
    try {
      const response = await fetch("/api/admin/alerts", {
        body: JSON.stringify({ alertId }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const payload = (await response.json()) as AlertSnapshot & {
        message?: string;
        success?: boolean;
      };
      if (!response.ok || !payload.success || !Array.isArray(payload.alerts)) {
        throw new Error(payload.message || "ثبت وضعیت هشدار ناموفق بود.");
      }
      setSnapshot(payload);
      toast.success("هشدار به‌عنوان بررسی‌شده ثبت شد.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "ثبت وضعیت هشدار ناموفق بود.",
      );
    } finally {
      setResolvingId(null);
    }
  }

  return (
    <div className="w-full space-y-8">
      {snapshot.observationSource ? <ObservationStatus source={snapshot.observationSource} /> : null}
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-primary">
            Monitoring & alerts
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            هشدارهای عملیاتی
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            تشخیص خودکار افزایش خطاهای پرداخت، سفارش، دیتابیس و ناپایداری API
            در پنجره {snapshot.windowMinutes} دقیقه‌ای.
          </p>
        </div>
        <Button
          disabled={refreshing}
          onClick={refreshAlerts}
          type="button"
          variant="outline"
        >
          <RefreshCw
            className={cn("size-4", refreshing && "animate-spin")}
          />
          به‌روزرسانی
        </Button>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <SummaryCard
          label="هشدارهای فعال"
          tone="warning"
          value={snapshot.openCount}
        />
        <SummaryCard
          label="بحرانی فعال"
          tone="critical"
          value={snapshot.openCriticalCount}
        />
        <SummaryCard
          label="کل تشخیص‌های جاری"
          tone="neutral"
          value={snapshot.alerts.length}
        />
      </section>

      <Card>
        <CardHeader>
          <CardTitle>فیلتر هشدارها</CardTitle>
          <CardDescription>
            نتایج را بر اساس ماژول، وضعیت یا Trace ID محدود کنید.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-3">
          <select
            aria-label="ماژول هشدار"
            className="h-10 rounded-xl border bg-card px-3 text-sm"
            onChange={(event) => setModuleFilter(event.target.value)}
            value={moduleFilter}
          >
            {modules.map((module) => (
              <option key={module} value={module}>
                {module === "all" ? "همه ماژول‌ها" : module}
              </option>
            ))}
          </select>
          <select
            aria-label="وضعیت هشدار"
            className="h-10 rounded-xl border bg-card px-3 text-sm"
            onChange={(event) => setStatusFilter(event.target.value)}
            value={statusFilter}
          >
            {statuses.map((status) => (
              <option key={status} value={status}>
                {status === "all"
                  ? "همه وضعیت‌ها"
                  : resolutionLabel(status)}
              </option>
            ))}
          </select>
          <div className="relative">
            <Search className="absolute right-3 top-3 size-4 text-muted-foreground/70" />
            <Input
              aria-label="جست‌وجوی Trace ID هشدار"
              className="pr-9"
              dir="ltr"
              onChange={(event) => setTraceQuery(event.target.value)}
              placeholder="Search traceId"
              value={traceQuery}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>لیست هشدارها</CardTitle>
          <CardDescription>
            آخرین تحلیل: {formatLocalizedDateTime(snapshot.generatedAt)}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {filteredAlerts.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[980px] text-sm">
                <thead className="bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 text-right font-medium">شدت</th>
                    <th className="px-4 py-3 text-right font-medium">هشدار</th>
                    <th className="px-4 py-3 text-right font-medium">ماژول</th>
                    <th className="px-4 py-3 text-right font-medium">Trace ID</th>
                    <th className="px-4 py-3 text-right font-medium">تعداد</th>
                    <th className="px-4 py-3 text-right font-medium">آخرین رخداد</th>
                    <th className="px-4 py-3 text-right font-medium">وضعیت</th>
                    <th className="px-4 py-3 text-right font-medium">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredAlerts.map((alert) => (
                    <AlertRow
                      alert={alert}
                      key={alert.id}
                      onResolve={markResolved}
                      resolving={resolvingId === alert.id}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed p-12 text-center">
              <CheckCircle2 className="mx-auto size-9 text-success" />
              <p className="mt-3 font-medium">هشدار منطبق وجود ندارد</p>
              <p className="mt-1 text-sm text-muted-foreground">
                در پنجره فعلی هیچ مشکل عبورکرده از آستانه شناسایی نشده است.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function AlertRow({
  alert,
  onResolve,
  resolving,
}: {
  alert: SystemAlert;
  onResolve: (alertId: string) => void;
  resolving: boolean;
}) {
  const toast = useToast();

  return (
    <tr className="bg-card align-top">
      <td className="px-4 py-4">
        <SeverityBadge severity={alert.severity} />
      </td>
      <td className="max-w-md px-4 py-4">
        <p className="font-semibold">{alert.title}</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {alert.description}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Badge variant="outline">{alert.code}</Badge>
          {alert.provider ? (
            <Badge variant="secondary">{alert.provider}</Badge>
          ) : null}
          {alert.rootCauseTag ? (
            <Badge variant="secondary">{alert.rootCauseTag}</Badge>
          ) : null}
        </div>
      </td>
      <td className="px-4 py-4">{alert.module}</td>
      <td className="px-4 py-4">
        {alert.traceId ? (
          <button
            className="inline-flex max-w-40 items-center gap-2 text-xs text-primary hover:underline"
            dir="ltr"
            onClick={async () => {
              await navigator.clipboard.writeText(alert.traceId ?? "");
              toast.success("Trace ID کپی شد.");
            }}
            type="button"
          >
            <Clipboard className="size-3.5 shrink-0" />
            <span className="truncate">{alert.traceId}</span>
          </button>
        ) : (
          "—"
        )}
      </td>
      <td className="px-4 py-4 font-semibold">
        {formatLocalizedNumber(alert.count)}
      </td>
      <td className="whitespace-nowrap px-4 py-4 text-muted-foreground">
        {formatLocalizedDateTime(alert.lastSeenAt)}
      </td>
      <td className="px-4 py-4">
        <ResolutionBadge status={alert.resolutionStatus} />
      </td>
      <td className="px-4 py-4">
        <Button
          disabled={alert.resolutionStatus === "RESOLVED" || resolving}
          onClick={() => onResolve(alert.id)}
          size="sm"
          type="button"
          variant="outline"
        >
          {resolving ? (
            <RefreshCw className="size-3.5 animate-spin" />
          ) : (
            <CheckCircle2 className="size-3.5" />
          )}
          بررسی شد
        </Button>
      </td>
    </tr>
  );
}

function SummaryCard({
  label,
  tone,
  value,
}: {
  label: string;
  tone: "critical" | "warning" | "neutral";
  value: number;
}) {
  return (
    <Card>
      <CardContent className="flex items-center justify-between p-5">
        <div>
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="mt-2 text-3xl font-semibold">
            {formatLocalizedNumber(value)}
          </p>
        </div>
        <span
          className={cn(
            "grid size-11 place-items-center rounded-xl",
            tone === "critical" && "bg-destructive-muted text-destructive",
            tone === "warning" && "bg-warning-muted text-warning",
            tone === "neutral" && "bg-primary/10 text-primary",
          )}
        >
          {tone === "neutral" ? (
            <ShieldAlert className="size-5" />
          ) : (
            <AlertTriangle className="size-5" />
          )}
        </span>
      </CardContent>
    </Card>
  );
}

function SeverityBadge({ severity }: { severity: AlertSeverity }) {
  return (
    <Badge
      className={cn(
        severity === "CRITICAL" &&
          "border-destructive-border bg-destructive-muted text-destructive",
        severity === "WARNING" &&
          "border-warning-border bg-warning-muted text-warning",
        severity === "INFO" &&
          "border-border bg-muted text-muted-foreground",
      )}
      variant="outline"
    >
      {severity}
    </Badge>
  );
}

function ResolutionBadge({ status }: { status: AlertResolutionStatus }) {
  return (
    <Badge
      className={cn(
        status === "OPEN"
          ? "border-warning-border bg-warning-muted text-warning"
          : "border-success-border bg-success-muted text-success",
      )}
      variant="outline"
    >
      {resolutionLabel(status)}
    </Badge>
  );
}

function resolutionLabel(status: AlertResolutionStatus) {
  return status === "OPEN" ? "باز" : "حل‌شده";
}
