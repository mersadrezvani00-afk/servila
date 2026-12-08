"use client";

import { useEffect, useState } from "react";

const emptyFavorites = new Set<string>();
const maxFavorites = 500;

export function useMenuFavorites(restaurantId: string, customerId: string | undefined, accountReady: boolean) {
  const key = `servila:favorites:${restaurantId}:${customerId ?? "guest"}`;
  const [saved, setSaved] = useState<{ key: string; ids: Set<string> }>();
  const ready = accountReady && saved?.key === key;
  const ids = ready ? saved.ids : emptyFavorites;

  useEffect(() => {
    if (!accountReady) return;
    const restore = () => {
      let values: unknown;
      try { values = JSON.parse(localStorage.getItem(key) ?? "[]"); } catch { values = []; }
      const ids = Array.isArray(values) ? values.filter((value): value is string => typeof value === "string").slice(0, maxFavorites) : [];
      setSaved({ key, ids: new Set(ids) });
    };
    restore();
    const sync = (event: StorageEvent) => { if (event.key === key || event.key === null) restore(); };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [accountReady, key]);

  function toggle(id: string) {
    if (!ready) return;
    const next = new Set(ids);
    if (next.has(id)) next.delete(id);
    else {
      if (next.size >= maxFavorites) next.delete(next.values().next().value!);
      next.add(id);
    }
    setSaved({ key, ids: next });
    try { localStorage.setItem(key, JSON.stringify([...next])); } catch { /* Keep the selection for this visit. */ }
  }

  return { ids, ready, toggle };
}
