import type { Order, OrderCounts } from "../types";

export type OrderPage = { orders: Order[]; counts?: OrderCounts; nextCursor: string | null };
type FetchPage = (cursor: string | null) => Promise<OrderPage>;

function isAtOrBefore(order: Order, boundary: Order) {
  const difference = Date.parse(order.createdAt) - Date.parse(boundary.createdAt);
  return difference < 0 || difference === 0 && order.id <= boundary.id;
}

export function appendOrderPage(current: OrderPage, next: OrderPage): OrderPage {
  return {
    orders: [...new Map([...current.orders, ...next.orders].map(order => [order.id, order])).values()],
    counts: next.counts ?? current.counts,
    nextCursor: next.nextCursor === current.nextCursor ? null : next.nextCursor,
  };
}

export async function refreshOrderPages(fetchPage: FetchPage, previous?: OrderPage): Promise<OrderPage> {
  const minimum = previous?.orders.length ?? 0;
  const boundary = previous?.orders.at(-1);
  const rows = new Map<string, Order>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  let counts: OrderCounts | undefined;
  let boundaryIndex = -1;
  do {
    const page = await fetchPage(cursor);
    counts = page.counts ?? counts;
    for (const order of page.orders) {
      if (boundary && boundaryIndex < 0 && !rows.has(order.id) && isAtOrBefore(order, boundary)) boundaryIndex = rows.size;
      rows.set(order.id, order);
    }
    cursor = page.nextCursor && !cursors.has(page.nextCursor) ? page.nextCursor : null;
    if (cursor) cursors.add(cursor);
  } while (cursor && (rows.size < minimum || boundary && boundaryIndex < 0));

  const orders = [...rows.values()];
  const length = previous && boundaryIndex >= 0 ? Math.max(minimum, boundaryIndex + 1) : orders.length;
  return { counts, orders: orders.slice(0, length), nextCursor: length < orders.length ? orders[length - 1].id : cursor };
}
