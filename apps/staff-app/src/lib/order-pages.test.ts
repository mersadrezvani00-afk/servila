import assert from "node:assert/strict";
import test from "node:test";
import type { Order } from "../types";
import { appendOrderPage, refreshOrderPages, type OrderPage } from "./order-pages";

const order = (number: number, status = "NEW"): Order => ({
  id: String(number).padStart(3, "0"), orderNumber: number, status, note: null, customerName: null, fulfillmentType: "DINE_IN",
  totalInCents: 1000, createdAt: new Date(1_790_000_000_000 + number * 60_000).toISOString(), updatedAt: "2026-11-21T00:00:00Z", table: null, items: [],
});
const page = (orders: Order[], nextCursor: string | null = null): OrderPage => ({ orders, nextCursor });

test("refresh keeps the previous oldest loaded order while admitting new and updated records", async () => {
  const previous = page([order(6), order(5), order(4), order(3)], "003");
  const responses = [page([order(7), order(6)], "006"), page([order(5, "READY"), order(4)], "004"), page([order(3), order(2)], "002")];
  const requests: (string | null)[] = [];
  const fresh = await refreshOrderPages(async cursor => { requests.push(cursor); return responses.shift()!; }, previous);
  assert.deepEqual(requests, [null, "006", "004"]);
  assert.deepEqual(fresh.orders.map(row => row.orderNumber), [7, 6, 5, 4, 3]);
  assert.equal(fresh.orders[2].status, "READY");
  assert.equal(fresh.nextCursor, "003");
});

test("orders that leave the filter are dropped and overlapping pages keep the newest value once", async () => {
  const previous = page([order(6), order(5), order(4), order(3)], "003");
  const responses = [page([order(6), order(4)], "004"), page([order(4, "READY"), order(2)], "002"), page([order(1)])];
  const fresh = await refreshOrderPages(async () => responses.shift()!, previous);
  assert.deepEqual(fresh.orders.map(row => row.orderNumber), [6, 4, 2, 1]);
  assert.equal(fresh.orders[1].status, "READY");
  assert.equal(fresh.nextCursor, null);
});

test("cursor loops terminate and page append updates duplicate IDs without moving them", async () => {
  const first = page([order(6), order(5)], "005");
  const next = page([order(5, "READY"), order(4)], "005");
  assert.deepEqual(appendOrderPage(first, next).orders.map(row => [row.orderNumber, row.status]), [[6, "NEW"], [5, "READY"], [4, "NEW"]]);
  assert.equal(appendOrderPage(first, next).nextCursor, null);
  const responses = [first, next];
  const fresh = await refreshOrderPages(async () => responses.shift()!, page([order(6), order(5), order(4), order(3)], "003"));
  assert.equal(fresh.nextCursor, null);
  assert.deepEqual(fresh.orders.map(row => row.orderNumber), [6, 5, 4]);
});
