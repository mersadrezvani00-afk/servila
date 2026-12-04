"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { BellRing, Check, Clock3, Eye, Loader2, Play, RefreshCw, Volume2, VolumeX, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast-provider";
import { formatLocalizedDateTime, formatLocalizedNumber } from "@/lib/localization";
import type { RealtimeEvent } from "@/lib/realtime";
import { useRealtimeSound } from "@/lib/use-realtime-sound";
import {
  formatWaiterRequestStatus,
  formatWaiterRequestType,
  waiterRequestPriority,
} from "@/lib/waiter-requests";

type WaiterRequestStatus = "NEW" | "SEEN" | "IN_PROGRESS" | "DONE";

type WaiterRequestItem = {
  id: string;
  restaurantId: string;
  tableId: string;
  type: "CALL_WAITER" | "ADD_ORDER_HELP" | "ISSUE" | "PAYMENT_REQUEST";
  message: string | null;
  status: WaiterRequestStatus;
  createdAt: string;
  updatedAt: string;
  table: {
    id: string;
    name: string;
    code: string;
  };
};

type ToastState = {
  type: "success" | "error" | "info";
  message: string;
} | null;

const statusPriority: Record<WaiterRequestStatus, number> = {
  NEW: 0,
  SEEN: 1,
  IN_PROGRESS: 2,
  DONE: 3,
};

function orderRequests(requests: WaiterRequestItem[]) {
  return [...requests].sort((left, right) => {
    const statusDelta = statusPriority[left.status] - statusPriority[right.status];
    if (statusDelta !== 0) return statusDelta;
    const typeDelta = waiterRequestPriority(left.type) - waiterRequestPriority(right.type);
    if (typeDelta !== 0) return typeDelta;
    return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
  });
}

export function WaiterRequestsInbox({
  initialRequests,
  restaurantId,
  restaurantSlug,
}: {
  initialRequests: WaiterRequestItem[];
  restaurantId: string;
  restaurantSlug: string;
}) {
  const [requests, setRequests] = useState(() => orderRequests(initialRequests));
  const [toast, setToast] = useState<ToastState>(null);
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(new Set());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isPending, startTransition] = useTransition();
  const knownRequestIds = useRef(new Set(initialRequests.map((request) => request.id)));
  const globalToast = useToast();
  const {
    soundEnabled,
    soundUnlocked,
    toggleSound,
    testSound,
    playEventSound,
  } = useRealtimeSound();

  const newCount = useMemo(
    () => requests.filter((request) => request.status === "NEW").length,
    [requests],
  );

  const activeRequests = useMemo(
    () => requests.filter((request) => request.status !== "DONE"),
    [requests],
  );

  const doneRequests = useMemo(
    () => requests.filter((request) => request.status === "DONE").slice(0, 12),
    [requests],
  );

  const mergeRequests = useCallback((incomingRequests: WaiterRequestItem[], notify: boolean) => {
    if (incomingRequests.length === 0) return;

    const unseenNewRequests = incomingRequests.filter(
      (request) => request.status === "NEW" && !knownRequestIds.current.has(request.id),
    );

    setRequests((current) => {
      const nextMap = new Map(current.map((request) => [request.id, request]));
      for (const request of incomingRequests) {
        nextMap.set(request.id, request);
        knownRequestIds.current.add(request.id);
      }
      return orderRequests([...nextMap.values()]);
    });

    if (notify && unseenNewRequests.length > 0) {
      setToast({
        type: "info",
        message: `${formatLocalizedNumber(unseenNewRequests.length)} درخواست جدید میز دریافت شد.`,
      });
      setHighlightedIds(new Set(unseenNewRequests.map((request) => request.id)));
      window.setTimeout(() => setHighlightedIds(new Set()), 7000);
    }
  }, []);

  const refreshRequests = useCallback(
    async (notify = false) => {
      setIsRefreshing(true);
      try {
        const response = await fetch(`/api/dashboard/${restaurantSlug}/waiter-requests`, {
          cache: "no-store",
          headers: { Accept: "application/json" },
        });

        if (!response.ok) throw new Error("دریافت درخواست‌ها انجام نشد.");
        const payload = (await response.json()) as { requests: WaiterRequestItem[] };
        mergeRequests(payload.requests, notify);
      } catch (error) {
        const message = error instanceof Error ? error.message : "دریافت درخواست‌ها انجام نشد.";
        setToast({ type: "error", message });
        globalToast.error(message);
      } finally {
        setIsRefreshing(false);
      }
    },
    [globalToast, mergeRequests, restaurantSlug],
  );

  useEffect(() => {
    const eventSource = new EventSource(`/api/dashboard/${restaurantSlug}/waiter-requests/stream`);
    eventSource.onopen = () => {
      void refreshRequests(false);
    };
    const createdHandler = (event: Event) => {
      const realtimeEvent = JSON.parse((event as MessageEvent<string>).data) as RealtimeEvent<{
        request: WaiterRequestItem;
      }>;
      if (
        realtimeEvent.restaurantId !== restaurantId ||
        realtimeEvent.payload.request.restaurantId !== restaurantId ||
        realtimeEvent.payload.request.id !== realtimeEvent.entityId
      ) return;
      void playEventSound(realtimeEvent.eventId);
      mergeRequests([realtimeEvent.payload.request], true);
    };
    const updatedHandler = (event: Event) => {
      const realtimeEvent = JSON.parse((event as MessageEvent<string>).data) as RealtimeEvent<{
        request: WaiterRequestItem;
      }>;
      if (
        realtimeEvent.restaurantId !== restaurantId ||
        realtimeEvent.payload.request.restaurantId !== restaurantId ||
        realtimeEvent.payload.request.id !== realtimeEvent.entityId
      ) return;
      mergeRequests([realtimeEvent.payload.request], false);
    };
    eventSource.addEventListener("waiter.request.created", createdHandler);
    eventSource.addEventListener("waiter.request.updated", updatedHandler);
    eventSource.onerror = () => {
      setToast({ type: "error", message: "اتصال زنده قطع شد؛ مرورگر دوباره تلاش می‌کند." });
    };

    return () => {
      eventSource.removeEventListener("waiter.request.created", createdHandler);
      eventSource.removeEventListener("waiter.request.updated", updatedHandler);
      eventSource.close();
    };
  }, [mergeRequests, playEventSound, refreshRequests, restaurantId, restaurantSlug]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  function updateStatus(id: string, status: Exclude<WaiterRequestStatus, "NEW">) {
    startTransition(async () => {
      try {
        const response = await fetch(`/api/dashboard/${restaurantSlug}/waiter-requests`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, status }),
        });

        if (!response.ok) throw new Error("به‌روزرسانی وضعیت انجام نشد.");
        const payload = (await response.json()) as { waiterRequest: WaiterRequestItem };
        mergeRequests([payload.waiterRequest], false);
        setToast({ type: "success", message: "وضعیت درخواست به‌روزرسانی شد." });
        globalToast.success("وضعیت درخواست به‌روزرسانی شد.");
      } catch (error) {
        const message = error instanceof Error ? error.message : "به‌روزرسانی وضعیت انجام نشد.";
        setToast({ type: "error", message });
        globalToast.error(message);
      }
    });
  }

  return (
    <div className="space-y-6">
      {toast ? <ToastMessage toast={toast} /> : null}

      <section className="grid gap-4 md:grid-cols-3">
        <StatCard icon={<BellRing className="size-4" />} label="جدید" value={newCount} />
        <StatCard icon={<Clock3 className="size-4" />} label="فعال" value={activeRequests.length} />
        <StatCard icon={<Check className="size-4" />} label="انجام‌شده" value={doneRequests.length} />
      </section>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle>درخواست‌های فعال</CardTitle>
            <p className="mt-2 text-sm text-muted-foreground">
              درخواست‌های میزها به‌صورت زنده دریافت و به‌روزرسانی می‌شوند.
            </p>
          </div>
          <Button disabled={isRefreshing} onClick={() => void refreshRequests(false)} type="button" variant="outline">
            {isRefreshing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            به‌روزرسانی
          </Button>
          <Button onClick={toggleSound} type="button" variant="outline">
            {soundEnabled ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
            {soundEnabled ? "صدا روشن" : "صدا خاموش"}
          </Button>
          <Button
            disabled={!soundEnabled}
            onClick={() => void testSound()}
            type="button"
            variant="outline"
          >
            تست صدا
          </Button>
        </CardHeader>
        <CardContent>
          {soundEnabled && !soundUnlocked ? (
            <p className="mb-4 text-xs text-warning">
              برای فعال‌شدن صدای درخواست جدید، یک‌بار روی صفحه کلیک کنید.
            </p>
          ) : null}
          {activeRequests.length > 0 ? (
            <div className="overflow-hidden rounded-3xl bg-background/60">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-sm">
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      <th className="px-4 py-3 text-right">میز</th>
                      <th className="px-4 py-3 text-right">نوع درخواست</th>
                      <th className="px-4 py-3 text-right">پیام</th>
                      <th className="px-4 py-3 text-right">زمان</th>
                      <th className="px-4 py-3 text-right">وضعیت</th>
                      <th className="px-4 py-3 text-right">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {activeRequests.map((request) => (
                      <tr
                        className={highlightedIds.has(request.id) ? "bg-primary/10" : ""}
                        key={request.id}
                      >
                        <td className="px-4 py-4">
                          <p className="font-medium">{request.table.name}</p>
                          <p className="text-xs text-muted-foreground">/{request.table.code}</p>
                        </td>
                        <td className="px-4 py-4">
                          <Badge variant={request.type === "PAYMENT_REQUEST" ? "default" : "outline"}>
                            {formatWaiterRequestType(request.type)}
                          </Badge>
                        </td>
                        <td className="max-w-xs px-4 py-4 text-muted-foreground">
                          {request.message || "بدون پیام"}
                        </td>
                        <td className="px-4 py-4 text-muted-foreground">
                          {formatLocalizedDateTime(request.createdAt)}
                        </td>
                        <td className="px-4 py-4">
                          <StatusBadge status={request.status} />
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-wrap gap-2">
                            {request.status === "NEW" ? (
                              <Button
                                disabled={isPending}
                                onClick={() => updateStatus(request.id, "SEEN")}
                                size="sm"
                                type="button"
                                variant="outline"
                              >
                                <Eye className="size-4" />
                                دیده شد
                              </Button>
                            ) : null}
                            {request.status !== "IN_PROGRESS" ? (
                              <Button
                                disabled={isPending}
                                onClick={() => updateStatus(request.id, "IN_PROGRESS")}
                                size="sm"
                                type="button"
                                variant="secondary"
                              >
                                <Play className="size-4" />
                                پیگیری
                              </Button>
                            ) : null}
                            <Button
                              disabled={isPending}
                              onClick={() => updateStatus(request.id, "DONE")}
                              size="sm"
                              type="button"
                            >
                              <Check className="size-4" />
                              انجام شد
                            </Button>
                            <Button
                              disabled={isPending}
                              onClick={() => updateStatus(request.id, "DONE")}
                              size="sm"
                              type="button"
                              variant="ghost"
                            >
                              <X className="size-4" />
                              بستن
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="rounded-3xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              درخواست فعالی وجود ندارد.
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>آخرین درخواست‌های انجام‌شده</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {doneRequests.length > 0 ? (
            doneRequests.map((request) => (
              <div className="rounded-3xl bg-background/60 p-4" key={request.id}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{request.table.name}</p>
                    <p className="text-sm text-muted-foreground">{formatWaiterRequestType(request.type)}</p>
                  </div>
                  <StatusBadge status={request.status} />
                </div>
                <p className="mt-3 text-xs text-muted-foreground">{formatLocalizedDateTime(request.updatedAt)}</p>
              </div>
            ))
          ) : (
            <div className="rounded-3xl border border-dashed p-8 text-center text-sm text-muted-foreground md:col-span-2 xl:col-span-3">
              هنوز درخواستی تکمیل نشده است.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StatusBadge({ status }: { status: WaiterRequestStatus }) {
  return (
    <Badge variant={status === "NEW" || status === "IN_PROGRESS" ? "default" : "outline"}>
      {formatWaiterRequestStatus(status)}
    </Badge>
  );
}

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-4 p-5">
        <span className="grid size-11 place-items-center rounded-2xl bg-primary/10 text-primary">{icon}</span>
        <div>
          <p className="text-2xl font-bold">{formatLocalizedNumber(value)}</p>
          <p className="text-sm text-muted-foreground">{label}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function ToastMessage({ toast }: { toast: NonNullable<ToastState> }) {
  return (
    <div
      className={`fixed left-4 top-4 z-[60] rounded-2xl border px-4 py-3 text-sm shadow-lg ${
        toast.type === "error"
          ? "border-destructive-border bg-destructive-muted text-destructive"
          : "border-primary/20 bg-primary/10 text-primary"
      }`}
    >
      {toast.message}
    </div>
  );
}
