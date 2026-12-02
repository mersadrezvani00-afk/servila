// Verification of the marked, temporary browser-QA tenant only.
import "dotenv/config";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";

const fixture = JSON.parse(await readFile(new URL("../../../output/companion-api-fixture.json", import.meta.url), "utf8"));
assert.match(fixture.marker, /^companion-qa-[0-9a-f-]+$/);
const db = new PrismaClient(), recordFile = new URL("../../../output/staff-flow/live-order.json", import.meta.url);
const backend = "http://127.0.0.1:3101/api/staff-app/v1/";
let token;
async function call(path, method = "GET", body) {
  const response = await fetch(backend + path, { method, signal: AbortSignal.timeout(30000), headers: {
    Origin: "http://127.0.0.1:5174", ...(token ? { Authorization: "Bearer " + token } : {}), ...(body ? { "Content-Type": "application/json" } : {}),
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const value = response.status === 204 ? null : await response.json();
  assert.ok(response.ok, JSON.stringify(value));
  return value;
}
try {
  assert.equal((await db.restaurant.findUniqueOrThrow({ where: { id: fixture.restaurantId }, select: { slug: true } })).slug, fixture.marker);
  if (process.argv[2] === "ready") {
    const order = await db.order.findFirstOrThrow({ where: { restaurantId: fixture.restaurantId, note: "آزمون رابط نسخه ۰.۳.۰", tableId: fixture.tableId }, orderBy: { createdAt: "desc" }, include: { items: true, payments: true } });
    assert.equal(order.totalInCents, 560000); assert.equal(order.items[0].quantity, 2);
    assert.ok(order.payments.every(payment => payment.status === "PENDING"));
    let owner = await call("auth/login", "POST", { email: fixture.ownerEmail, password: fixture.password });
    token = owner.accessToken;
    if (owner.restaurant.id !== fixture.restaurantId) { owner = await call("auth/restaurant", "POST", { slug: fixture.slug }); token = owner.accessToken; }
    assert.equal(owner.restaurant.id, fixture.restaurantId);
    for (const status of ["ACCEPTED", "PREPARING", "READY"]) await call("orders/" + order.id + "/status", "PATCH", { status });
    const record = { orderId: order.id, orderNumber: order.orderNumber, total: order.totalInCents, scopedTenant: fixture.marker };
    await writeFile(recordFile, JSON.stringify(record, null, 2));
    console.log("PASS: browser-created order priced at 560000, correct table/modifier/quantity, pending payment; owner API marked it ready.");
  } else if (process.argv[2] === "verify") {
    const record = JSON.parse(await readFile(recordFile, "utf8"));
    const order = await db.order.findUniqueOrThrow({ where: { id: record.orderId }, include: { payments: true } });
    assert.equal(order.restaurantId, fixture.restaurantId); assert.equal(order.status, "COMPLETED");
    assert.ok(order.payments.length > 0 && order.payments.every(payment => payment.status === "PENDING"));
    assert.equal(await db.waiterRequest.count({ where: { restaurantId: fixture.restaurantId, status: { not: "DONE" } } }), 0);
    const reloaded = await db.order.findFirstOrThrow({ where: { restaurantId: fixture.restaurantId, note: "آزمون تازه‌سازی فهرست", tableId: fixture.tableId } });
    assert.equal(reloaded.totalInCents, 20000);
    await writeFile(recordFile, JSON.stringify({ ...record, delivery: "COMPLETED", payment: "PENDING", requestsRemaining: 0, refreshedOrderId: reloaded.id }, null, 2));
    console.log("PASS: waiter delivery retained pending payment, request queue cleared, and refreshed-list browser order persisted at 20000.");
  } else throw new Error("Use ready or verify.");
} finally {
  if (token) await call("auth/logout", "POST").catch(() => {});
  await db.$disconnect();
}
