"use client";

import { useCallback, useEffect, useRef } from "react";

type Signal = { checkout?: boolean; items?: string[] };

export function useMenuAnalytics(restaurantId: string, slug: string, qr: boolean, tableToken: string | undefined) {
  const scope = `${slug}:${qr}:${tableToken ?? ""}`;
  const recorded = useRef<{ scope: string; visitId: string } | null>(null);
  const fallback = useRef<string | null>(null);
  const emit = useCallback(async (signal: Signal = {}) => {
    if (navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl || !crypto.randomUUID) return;
    const storageKey = `servila:menu-visits:${restaurantId}`;
    let browserKey: string;
    try {
      const saved = localStorage.getItem(storageKey);
      browserKey = saved && /^[a-f0-9-]{36}$/i.test(saved) ? saved : crypto.randomUUID();
      if (browserKey !== saved) localStorage.setItem(storageKey, browserKey);
    } catch {
      browserKey = fallback.current ??= crypto.randomUUID();
    }
    try {
      const response = await fetch(`/api/public/${encodeURIComponent(slug)}/menu-analytics`, {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", keepalive: true,
        body: JSON.stringify({ browserKey, qr, tableToken, ...signal }),
      });
      if (!response.ok) return;
      const { visitId } = await response.json();
      if (typeof visitId === "string") recorded.current = { scope, visitId };
      return visitId as string;
    } catch {
      // Analytics never interrupts browsing or ordering.
    }
  }, [restaurantId, slug, qr, tableToken, scope]);

  useEffect(() => {
    const view = () => { if (!document.hidden) void emit(); };
    view();
    document.addEventListener("visibilitychange", view);
    return () => document.removeEventListener("visibilitychange", view);
  }, [emit]);

  const getVisitId = useCallback(() => recorded.current?.scope === scope ? recorded.current.visitId : undefined, [scope]);
  return { emit, getVisitId };
}
