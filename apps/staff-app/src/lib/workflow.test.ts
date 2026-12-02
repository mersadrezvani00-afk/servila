import assert from "node:assert/strict";
import test from "node:test";
import type { CartLine, RequestItem } from "../types";
import { elapsedTime, itemQuantity, requestView, simpleLineKey } from "./workflow";

test("elapsed labels cross minute/hour/day boundaries without future negative ages", () => {
  const now = Date.parse("2026-10-19T12:00:00Z");
  const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();
  assert.equal(elapsedTime(ago(59), now), "همین حالا");
  assert.equal(elapsedTime(ago(60), now), "۱ دقیقه پیش");
  assert.equal(elapsedTime(ago(3599), now), "۵۹ دقیقه پیش");
  assert.equal(elapsedTime(ago(3600), now), "۱ ساعت پیش");
  assert.equal(elapsedTime(ago(86400), now), "۱ روز پیش");
  assert.equal(elapsedTime(ago(-300), now), "همین حالا");
  assert.equal(elapsedTime("invalid", now), "زمان نامشخص");
});

test("row quantities aggregate variants but only an unambiguous plain line can be decremented", () => {
  const plain: CartLine = { id: "coffee", key: "plain", name: "قهوه", quantity: 2, selections: [], summary: "", expectedUnitPriceInCents: 100 };
  const variant: CartLine = { ...plain, key: "large", quantity: 3, selections: [{ groupId: "size", optionId: "large" }], expectedUnitPriceInCents: 150 };
  assert.equal(itemQuantity([plain, variant], "coffee"), 5);
  assert.equal(simpleLineKey([plain, variant], "coffee"), null);
  assert.equal(simpleLineKey([variant], "coffee"), null);
  assert.equal(simpleLineKey([plain], "coffee"), "plain");
  assert.equal(simpleLineKey([plain], "missing"), null);
  assert.equal(itemQuantity([plain], "missing"), 0);
});

test("request queue excludes done, keeps seen requests actionable, and prioritizes oldest pending requests without mutating data", () => {
  const make = (id: string, status: RequestItem["status"], minutes: number): RequestItem => ({
    id, status, type: "CALL_WAITER", message: null, createdAt: new Date(minutes * 60_000).toISOString(), updatedAt: new Date(0).toISOString(),
    table: { id: "t", name: "۱", code: "T1" },
  });
  const requests = [make("progress", "IN_PROGRESS", 0), make("new", "NEW", 3), make("done", "DONE", 1), make("seen", "SEEN", 2)];
  assert.deepEqual(requestView(requests, "all").counts, { all: 3, new: 2, progress: 1 });
  assert.deepEqual(requestView(requests, "all").visible.map(request => request.id), ["seen", "new", "progress"]);
  assert.deepEqual(requestView(requests, "progress").visible.map(request => request.id), ["progress"]);
  assert.deepEqual(requestView(requests, "new").visible.map(request => request.id), ["seen", "new"]);
  assert.deepEqual(requests.map(request => request.id), ["progress", "new", "done", "seen"]);
});
