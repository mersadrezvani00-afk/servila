import type { Catalog, OrderPayload, Session, Table } from "../types";

export type OfflineCashPayload = { order: OrderPayload; grant: string; capturedAt: string; amountInCents: number };
export type CashEntry = {
  key: string; scope: string; payload: OfflineCashPayload; currency: string; names: string[];
  status: "PENDING" | "REVIEW" | "SYNCED" | "RETURNED"; message?: string; orderNumber?: number; resolution?: string;
};
export type OfflineCatalog = { scope: string; catalog: Catalog; tables: Table[]; createdAt: string };
export const offlineScope = (session: Session & { server: string }) => `${session.server}|${session.restaurant.id}|${session.user.id}`;

async function access<T>(store: "catalog" | "cash", mode: IDBTransactionMode, operation: (table: IDBObjectStore) => IDBRequest<T>) {
  const open = indexedDB.open("servila-companion-cash", 1);
  open.onupgradeneeded = () => {
    open.result.createObjectStore("catalog", { keyPath: "scope" });
    open.result.createObjectStore("cash", { keyPath: "key" }).createIndex("scope", "scope");
  };
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const request = operation(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? new Error("Offline storage aborted"));
      transaction.onerror = () => reject(transaction.error ?? request.error);
    });
  } finally { db.close(); }
}

export const cacheOfflineCatalog = (record: OfflineCatalog) => access("catalog", "readwrite", table => table.put(record));
export const loadOfflineCatalog = (scope: string) => access<OfflineCatalog | undefined>("catalog", "readonly", table => table.get(scope));
export const loadCashEntries = (scope: string) => access<CashEntry[]>("cash", "readonly", table => table.index("scope").getAll(scope));
export const addCashEntry = (entry: CashEntry) => access("cash", "readwrite", table => table.add(entry));
export const updateCashEntry = (entry: CashEntry) => access("cash", "readwrite", table => table.put(entry));
