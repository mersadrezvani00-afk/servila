"use client";
import Link from "next/link";
import { Printer, CreditCard, Radio, WifiOff } from "lucide-react";
import type { DeviceSnapshot } from "@/lib/device-status";
import { deviceStates } from "@/lib/device-options";
import { useDevices, type Connection } from "./use-devices";

const messages = {
  connecting: "در حال اتصال",
  live: "به‌روزرسانی زنده",
  polling: "بررسی خودکار",
  offline: "ارتباط با صندوق قطع شده است. در حال اتصال دوباره…",
  denied: "دسترسی به وضعیت تجهیزات در دسترس نیست.",
};
export function LiveIndicator({ state }: { state: Connection }) {
  const interrupted = state === "offline" || state === "denied";
  const Icon = interrupted ? WifiOff : Radio;
  return (
    <span
      role="status"
      className={
        "inline-flex items-center gap-1.5 text-xs leading-6 " +
        (interrupted ? "text-destructive" : "text-muted-foreground")
      }
    >
      <Icon className="size-4" aria-hidden />
      {messages[state]}
    </span>
  );
}
export function DeviceConnection({ device, offline }: { device: DeviceSnapshot["devices"][number]; offline: boolean }) {
  const wired = ["KITCHEN", "RECEIPT", "TERMINAL"].includes(device.kind);
  if (!wired) return null;
  const status = offline ? "unknown" : device.connection;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <span
        className={
          "size-2 rounded-full " +
          (status === "online" ? "bg-emerald-500" : status === "offline" ? "bg-rose-500" : "bg-muted-foreground")
        }
      />
      {status === "unknown"
        ? "وضعیت نامشخص"
        : status === "online"
          ? "رابط متصل"
          : status === "waiting"
            ? "در انتظار اتصال"
            : "رابط قطع است"}
    </span>
  );
}
export function DeviceOverview({ slug }: { slug: string }) {
  const { data, state } = useDevices(slug);
  const base = "/dashboard/" + slug + "/pos/devices";
  const offline = state === "offline";
  if (!data || (!data.devices.length && !data.pending.length))
    return state === "offline" || state === "denied" ? <LiveIndicator state={state} /> : null;
  return (
    <section
      dir="rtl"
      aria-label="وضعیت تجهیزات صندوق"
      className="mb-4 space-y-2 rounded-xl border bg-card p-3 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link className="font-semibold hover:underline" href={base}>
          وضعیت چاپگر و کارت‌خوان
        </Link>
        <LiveIndicator state={state} />
      </div>
      <div className="flex flex-wrap gap-2" aria-live="polite">
        {data.devices.map((d) => {
          const Icon = ["KITCHEN", "RECEIPT"].includes(d.kind) ? Printer : CreditCard;
          const job = data.pending.find((j) => j.deviceId === d.id);
          const current = job
            ? { status: job.status, orderNumber: job.order.orderNumber, orderId: job.orderId }
            : d.latest;
          return (
            <Link
              key={d.id}
              href={current ? base + "?order=" + current.orderId : base}
              className="flex min-h-11 max-w-full flex-wrap items-center gap-x-2 rounded-lg border px-3 py-2 hover:bg-muted"
            >
              <Icon aria-hidden className="size-4" />
              <span className="break-all">{d.label}</span>
              {d.kind === "MANUAL" ? (
                <span className="text-xs">مستقل</span>
              ) : (
                <DeviceConnection device={d} offline={offline} />
              )}
              {current && (
                <span className="text-xs leading-6 text-muted-foreground">
                  {offline ? "آخرین وضعیت · " : ""}سفارش {current.orderNumber.toLocaleString("fa-IR")} ·{" "}
                  {deviceStates[current.status]}
                </span>
              )}
            </Link>
          );
        })}
      </div>
      {data.pending.length > 0 && (
        <Link className="block text-xs font-semibold text-primary underline" href={base}>
          {data.pending.length.toLocaleString("fa-IR")} درخواست باز کارت‌خوان
        </Link>
      )}
    </section>
  );
}
