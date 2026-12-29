"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { DeviceSnapshot } from "@/lib/device-status";

export type Connection = "connecting" | "live" | "polling" | "offline" | "denied";
export function useDevices(slug: string, initial?: DeviceSnapshot) {
  const [data, setData] = useState(initial);
  const [state, setState] = useState<Connection>("connecting");
  const router = useRouter();
  const compact = !initial;
  const orderId = initial?.order?.id;
  useEffect(() => {
    let stopped = false,
      live = false,
      outstanding = false,
      again = false;
    let events: EventSource | undefined, controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined, watchdog: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let lastReceipt: string | null | undefined;
    const url = "/api/dashboard/" + encodeURIComponent(slug) + "/devices";
    const query = compact ? "?compact=1" : orderId ? "?order=" + encodeURIComponent(orderId) : "";
    function stop() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(watchdog);
      events?.close();
      controller?.abort();
    }
    function refresh() {
      if (stopped) return;
      clearTimeout(timer);
      if (outstanding) {
        again = true;
        return;
      }
      void read();
    }
    async function read() {
      outstanding = true;
      let delay = 3000;
      const current = new AbortController();
      controller = current;
      const timeout = setTimeout(() => current.abort(), 8000);
      try {
        const response = await fetch(url + query, {
          cache: "no-store",
          credentials: "same-origin",
          signal: current.signal,
        });
        if (stopped) return;
        if ([401, 403, 404].includes(response.status) || response.redirected) {
          stop();
          setData(undefined);
          setState("denied");
          return;
        }
        if (!response.ok) throw Error();
        const next: DeviceSnapshot = await response.json();
        if (stopped) return;
        failures = 0;
        setState(live ? "live" : "polling");
        setData(next);
        if (compact) {
          const received = next.history[0]?.id ?? null;
          if (lastReceipt !== undefined && lastReceipt !== received && received) router.refresh();
          lastReceipt = received;
        }
        const active =
          next.pending.length ||
          next.devices.some((d) => d.latest?.status === "SENT" || d.latest?.status === "WAITING");
        delay = live ? (active ? 3000 : 12000) : 2500;
      } catch {
        if (stopped) return;
        setState("offline");
        delay = Math.min(15000, 1500 * 2 ** failures++);
      } finally {
        clearTimeout(timeout);
        outstanding = false;
        if (!stopped) {
          timer = setTimeout(refresh, again ? 0 : delay);
          again = false;
        }
      }
    }
    function disconnected() {
      live = false;
      clearTimeout(watchdog);
      if (!stopped) refresh();
    }
    function heartbeat() {
      if (stopped) return;
      live = true;
      clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        events?.close();
        disconnected();
        connect();
      }, 30000);
    }
    function connect() {
      if (stopped || typeof EventSource === "undefined" || (events && events.readyState !== EventSource.CLOSED)) return;
      try {
        events = new EventSource(url + "?stream=1");
        events.addEventListener("ready", () => {
          heartbeat();
          refresh();
        });
        events.addEventListener("heartbeat", heartbeat);
        events.addEventListener("changed", () => {
          heartbeat();
          refresh();
        });
        events.onerror = disconnected;
      } catch {
        live = false;
      }
    }
    function resume() {
      if (!document.hidden) {
        connect();
        refresh();
      }
    }
    function offline() {
      live = false;
      clearTimeout(watchdog);
      events?.close();
      controller?.abort();
      if (!stopped) setState("offline");
    }
    connect();
    refresh();
    const reconnect = setInterval(connect, 30000);
    window.addEventListener("online", resume);
    window.addEventListener("offline", offline);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("action-form-success", refresh);
    window.addEventListener("servila-device-update", refresh);
    document.addEventListener("visibilitychange", resume);
    return () => {
      stop();
      clearInterval(reconnect);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", offline);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("action-form-success", refresh);
      window.removeEventListener("servila-device-update", refresh);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [slug, orderId, compact, router]);
  return { data, state };
}
