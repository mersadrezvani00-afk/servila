import assert from "node:assert/strict";
import test from "node:test";
import type { Table } from "../types";
import { tableLabel, tableState, tableTitle, tableView } from "./tables";

const makeTable = (name: string, data: Partial<Table> = {}): Table => ({ id: name, name, code: `table-${name}`, capacity: 4, status: "ACTIVE", activeOrderCount: 0, readyCount: 0, updatedAt: "2026-10-19T00:00:00Z", ...data });

test("table search recognizes Persian/Arabic/Latin digits, names and codes; excludes inactive tables", () => {
  const tables = [makeTable("۱۲"), makeTable("میز کنار پنجره", { code: "VIP-A" }), makeTable("١٢", { status: "DISABLED" })];
  for (const query of ["12", "۱۲", "١٢"]) assert.deepEqual(tableView(tables, query, "all").visible.map(t => t.id), ["۱۲"]);
  assert.equal(tableView(tables, "كنارپنجره", "all").visible[0].name, "میز کنار پنجره");
  assert.equal(tableView(tables, "vip-a", "all").visible.length, 1);
  assert.equal(tableView(tables, "نام ناموجود", "all").visible.length, 0);
});

test("ready takes priority over cooking; filter counts partition tables and reflect search", () => {
  const tables = [makeTable("1"), makeTable("2", { activeOrderCount: 2 }), makeTable("3", { activeOrderCount: 3, readyCount: 1 })];
  assert.equal(tableState(tables[2]), "ready");
  assert.deepEqual(tableView(tables, "", "all").counts, { all: 3, idle: 1, busy: 1, ready: 1 });
  assert.deepEqual(tableView(tables, "", "busy").visible.map(t => t.id), ["2"]);
  assert.deepEqual(tableView(tables, "3", "ready").counts, { all: 1, idle: 0, busy: 0, ready: 1 });
  assert.equal(tableView(tables, "3", "idle").visible.length, 0);
});

test("tables sort numerically without changing API data; labels preserve named tables", () => {
  const tables = [makeTable("۱۰"), makeTable("۲"), makeTable("۱")];
  assert.deepEqual(tableView(tables, "", "all").visible.map(t => t.name), ["۱", "۲", "۱۰"]);
  assert.deepEqual(tables.map(t => t.name), ["۱۰", "۲", "۱"]);
  assert.equal(tableLabel("میز VIP 12"), "میز VIP ۱۲");
  assert.equal(tableTitle(makeTable("3")), "میز ۳");
  assert.equal(tableTitle(makeTable("میز پنجره")), "میز پنجره");
});
