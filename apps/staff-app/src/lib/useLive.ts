import { useEffect, useRef, useState } from "react";
import { ApiError, consumeEvents } from "./api";

export function useLive(server: string, token: string | undefined, refresh: () => void, expired: (token: string) => void) {
  const [connected, setConnected] = useState(false);
  const refreshRef = useRef(refresh), expiredRef = useRef(expired);
  refreshRef.current = refresh; expiredRef.current = expired;
  useEffect(() => {
    if (!token) { setConnected(false); return; }
    let closed = false, linked = false, failures = 0, lastSignal = 0;
    setConnected(false);
    let controller: AbortController | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined, debounce: ReturnType<typeof setTimeout> | undefined;
    const queueRefresh = () => { if (debounce) clearTimeout(debounce); debounce = setTimeout(() => refreshRef.current(), 400); };
    const connect = async () => {
      if (closed || controller || document.visibilityState === "hidden" || !navigator.onLine) return;
      const current = new AbortController(); controller = current;
      try {
        await consumeEvents(server, token, current.signal, event => {
          if (event === "connected" || event === "heartbeat") { failures = 0; linked = true; lastSignal = Date.now(); setConnected(true); }
          if (event === "change" || event === "connected") queueRefresh();
        });
      } catch (error) {
        if (!closed && error instanceof ApiError && error.status === 401) { expiredRef.current(token); closed = true; }
      } finally {
        if (controller === current) controller = null;
        linked = false;
        if (!closed) setConnected(false);
        if (!closed && document.visibilityState === "visible") retry = setTimeout(() => void connect(), Math.min(20_000, 1500 * 2 ** Math.min(failures++, 4)));
      }
    };
    const foreground = () => {
      if (document.visibilityState === "hidden") { controller?.abort(); return; }
      queueRefresh(); if (retry) clearTimeout(retry); void connect();
    };
    const fallback = setInterval(() => {
      if (closed || document.visibilityState !== "visible" || !navigator.onLine || linked && Date.now() - lastSignal < 45_000) return;
      if (linked) { linked = false; setConnected(false); controller?.abort(); }
      queueRefresh();
    }, 30_000);
    document.addEventListener("visibilitychange", foreground); window.addEventListener("online", foreground);
    void connect();
    return () => { closed = true; controller?.abort(); if (retry) clearTimeout(retry); if (debounce) clearTimeout(debounce); clearInterval(fallback); document.removeEventListener("visibilitychange", foreground); window.removeEventListener("online", foreground); };
  }, [server, token]);
  return connected;
}
