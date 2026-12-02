import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Session } from "../types";
import { api, ApiError } from "./api";
import { appendOrderPage, refreshOrderPages, type OrderPage } from "./order-pages";

type Scope = { token: string; server: string; filter: string };
type State = { scope: Scope; page: OrderPage };
type Lane = { scope: Scope; tail: Promise<void>; refreshing: boolean; refreshAgain: boolean; loadingMore: boolean };
type ScrollPoint = { id: string; offset: number };

function orderScrollPoints(): ScrollPoint[] {
  const headerBottom = document.querySelector(".work-header")?.getBoundingClientRect().bottom ?? 0;
  return [...document.querySelectorAll<HTMLElement>("[data-order-card]")].flatMap(card => {
    const bounds = card.getBoundingClientRect();
    return bounds.bottom > headerBottom && bounds.top < window.innerHeight ? [{ id: card.id, offset: bounds.top }] : [];
  });
}

export function useStaffOrders(session: (Session & { server: string }) | null, filter: string, onOrdersTab: boolean, expire: (token: string) => void) {
  const token = session?.accessToken, server = session?.server;
  const scope = useMemo<Scope | null>(() => token && server ? { token, server, filter } : null, [token, server, filter]);
  const active = useRef({ scope, onOrdersTab, expire });
  active.current = { scope, onOrdersTab, expire };
  const current = useRef<State | null>(null), laneRef = useRef<Lane | null>(null);
  const scroll = useRef<{ state: State; points: ScrollPoint[] } | null>(null);
  const [state, setState] = useState<State | null>(null);
  const [loadingMore, setLoadingMore] = useState<Scope | null>(null);
  const [error, setError] = useState<{ scope: Scope; message: string } | null>(null);

  const enqueue = useCallback((kind: "refresh" | "more"): Promise<void> => {
    const initial = active.current.scope;
    if (!initial) return Promise.resolve();
    if (laneRef.current?.scope !== initial) laneRef.current = { scope: initial, tail: Promise.resolve(), refreshing: false, refreshAgain: false, loadingMore: false };
    const lane = laneRef.current;
    if (kind === "refresh" && lane.refreshing) {
      lane.refreshAgain = true;
      return lane.tail;
    }
    if (kind === "more" && lane.loadingMore) return lane.tail;
    if (kind === "more") { lane.loadingMore = true; setLoadingMore(initial); }
    else lane.refreshing = true;

    const fetchPage = (cursor: string | null) => {
      if (active.current.scope !== initial) throw new Error("Order filter superseded");
      const query = new URLSearchParams({ status: initial.filter });
      if (cursor) query.set("cursor", cursor);
      return api<OrderPage>(initial.server, `orders?${query}`, { accessToken: initial.token });
    };
    const publish = (page: OrderPage) => {
      if (active.current.scope !== initial) return;
      const updated = { scope: initial, page };
      if (current.current?.scope === initial && active.current.onOrdersTab) scroll.current = { state: updated, points: orderScrollPoints() };
      current.current = updated;
      setState(updated);
      setError(null);
    };
    lane.tail = lane.tail.then(async () => {
      try {
        if (active.current.scope !== initial) return;
        if (kind === "more") {
          const previous = current.current?.scope === initial ? current.current.page : null;
          if (previous?.nextCursor) publish(appendOrderPage(previous, await fetchPage(previous.nextCursor)));
          return;
        }
        do {
          lane.refreshAgain = false;
          const previous = current.current?.scope === initial ? current.current.page : undefined;
          publish(await refreshOrderPages(fetchPage, previous));
        } while (lane.refreshAgain && active.current.scope === initial);
      } catch (cause) {
        if (active.current.scope !== initial) return;
        if (cause instanceof ApiError && (cause.status === 401 || cause.code === "ROLE_NOT_SUPPORTED")) active.current.expire(initial.token);
        else setError({ scope: initial, message: (cause as Error).message });
      } finally {
        if (kind === "more") {
          lane.loadingMore = false;
          setLoadingMore(previous => previous === initial ? null : previous);
        } else lane.refreshing = false;
      }
    });
    return lane.tail;
  }, []);

  const refresh = useCallback(() => enqueue("refresh"), [enqueue]);
  const more = useCallback(() => enqueue("more"), [enqueue]);
  useEffect(() => { if (scope) void refresh(); }, [scope, refresh]);
  useLayoutEffect(() => {
    const saved = scroll.current;
    if (!saved || saved.state !== state || scope !== state.scope || !onOrdersTab) return;
    scroll.current = null;
    for (const { id, offset } of saved.points) {
      const card = document.getElementById(id);
      if (!card) continue;
      window.scrollBy(0, card.getBoundingClientRect().top - offset);
      break;
    }
  }, [state, scope, onOrdersTab]);

  const page = state?.scope === scope ? state.page : null;
  return { page, loading: !!scope && !page && error?.scope !== scope, busyMore: loadingMore === scope && !!scope, error: error?.scope === scope ? error.message : "", refresh, more };
}
