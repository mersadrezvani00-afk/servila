import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "../types";
import { api, ApiError } from "./api";
import { addCashEntry, loadCashEntries, offlineScope, updateCashEntry, type CashEntry, type OfflineCashPayload } from "./offline-cash";

type SavedSession = Session & { server: string };
const withCashLock = <T>(scope: string, task: () => Promise<T>) =>
  navigator.locks ? navigator.locks.request(`servila-cash:${scope}`, task) : task();

export function useOfflineCash(session: SavedSession | null, canSync: boolean, onSynced: () => void) {
  const active = useRef(session);
  active.current = session;
  const callback = useRef(onSynced);
  callback.current = onSynced;
  const scope = session ? offlineScope(session) : null;
  const [loaded, setLoaded] = useState<{ scope: string; rows: CashEntry[] }>();
  const [working, setWorking] = useState(false);
  const lock = useRef(false);
  const currentScope = () => active.current ? offlineScope(active.current) : null;

  const reload = useCallback(async (key: string) => {
    const rows = await loadCashEntries(key);
    if (currentScope() === key) setLoaded({ scope: key, rows: rows.sort((a, b) => b.payload.capturedAt.localeCompare(a.payload.capturedAt)) });
    return rows;
  }, []);

  const sync = useCallback(async (retryId?: string) => {
    const operator = active.current;
    if (!operator || !canSync || lock.current) return;
    const key = offlineScope(operator);
    lock.current = true;
    setWorking(true);
    let changed = false;
    try {
      await withCashLock(key, async () => {
        const ready = (await loadCashEntries(key)).filter(row => row.status === "PENDING" || (retryId === row.key && row.status === "REVIEW"))
          .sort((a, b) => a.payload.capturedAt.localeCompare(b.payload.capturedAt));
        for (const row of ready) {
          if (active.current?.accessToken !== operator.accessToken || !navigator.onLine) break;
          try {
            const response = await api<{ data: { orderNumber: number } }>(operator.server, "orders/offline-cash", operator, "POST", row.payload);
            await updateCashEntry({ ...row, status: "SYNCED", orderNumber: response.data.orderNumber, message: undefined });
            changed = true;
          } catch (error) {
            if (!(error instanceof ApiError) || error.status === 0 || error.status === 401 || error.status === 429 || error.status >= 500) break;
            await updateCashEntry({ ...row, status: "REVIEW", message: error.message });
          }
        }
      });
      await reload(key);
      if (changed && currentScope() === key) callback.current();
    } finally {
      lock.current = false;
      setWorking(false);
    }
  }, [canSync, reload]);

  useEffect(() => {
    if (!scope) return;
    void reload(scope).catch(() => undefined);
    if (!canSync) return;
    const run = () => { void sync().catch(() => undefined); };
    run();
    const timer = window.setInterval(run, 30_000);
    return () => window.clearInterval(timer);
  }, [scope, canSync, sync, reload]);

  async function enqueue(payload: OfflineCashPayload, currency: string, names: string[]) {
    if (!scope) throw new Error("حساب صندوق مشخص نیست.");
    await withCashLock(scope, async () => {
      const rows = await loadCashEntries(scope);
      if (rows.filter(row => row.status === "PENDING" || row.status === "REVIEW").length >= 100) throw new Error("صف صندوق پر است. دریافت تازه را پس از همگام‌سازی ثبت کنید.");
      await addCashEntry({ key: `${scope}|${payload.order.idempotencyKey}`, scope, payload, currency, names, status: "PENDING" });
    });
    await reload(scope).catch(() => undefined);
  }

  async function markReturned(row: CashEntry, resolution: string) {
    if (!scope || row.scope !== scope || row.status !== "REVIEW" || !resolution.trim() || lock.current) return;
    await withCashLock(scope, async () => {
      const current = (await loadCashEntries(scope)).find(entry => entry.key === row.key);
      if (current?.status !== "REVIEW") throw new Error("وضعیت دریافت تغییر کرده است.");
      await updateCashEntry({ ...current, status: "RETURNED", resolution: resolution.trim().slice(0, 200) });
    });
    await reload(scope);
  }
  return { rows: loaded?.scope === scope ? loaded.rows : [], enqueue, sync, markReturned, working };
}
