// Runs against a local running backend and its existing database. Only uniquely
// marked temporary tenants are written; no schema changes or database resets.
import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile, unlink, mkdir } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

const backend = process.env.STAFF_APP_TEST_URL || "http://127.0.0.1:3101";
const url = new URL(backend), database = new URL(process.env.DATABASE_URL || "");
assert.ok(["localhost", "127.0.0.1"].includes(url.hostname), "API integration tests require a localhost server");
assert.ok(["localhost", "127.0.0.1"].includes(database.hostname), "API integration tests require a local database");
assert.equal(process.env.STAFF_APP_INTEGRATION_TESTS, "1", "Set STAFF_APP_INTEGRATION_TESTS=1 to create/clean temporary test records");
const db = new PrismaClient(), fixtureFile = new URL("../output/companion-api-fixture.json", import.meta.url);
let fixture, succeeded = false;
async function cleanup(data) {
  assert.match(data.marker, /^companion-qa-[0-9a-f-]+$/);
  for (const id of data.restaurantIds) {
    const restaurant = await db.restaurant.findUnique({ where: { id }, select: { slug: true } });
    if (restaurant) assert.ok(restaurant.slug === data.marker || restaurant.slug === `${data.marker}-b`);
  }
  await db.$transaction(async tx => {
    await tx.payment.deleteMany({ where: { restaurantId: { in: data.restaurantIds } } });
    await tx.restaurant.deleteMany({ where: { id: { in: data.restaurantIds }, slug: { startsWith: data.marker } } });
    await tx.user.deleteMany({ where: { email: { endsWith: `-${data.marker}@example.invalid` } } });
    await tx.subscriptionPlan.deleteMany({ where: { id: data.planId, slug: data.marker } });
  });
  await unlink(fixtureFile).catch(() => {});
  console.log("PASS: temporary tenants/accounts/orders cleaned; original restaurant retained");
}
async function call(path, { token, method = "GET", body, expected = 200, origin = "http://127.0.0.1:5174" } = {}) {
  const response = await fetch(`${backend}/api/staff-app/v1/${path}`, { method, signal: AbortSignal.timeout(30_000), headers: {
    Origin: origin, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const value = response.status === 204 ? null : await response.json();
  assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(value)}`);
  assert.equal(response.headers.get("cache-control"), "no-store");
  if (expected !== 403 || origin === "http://127.0.0.1:5174") assert.equal(response.headers.get("access-control-allow-origin"), origin);
  return value;
}
async function login(email, password = fixture.password) { return call("auth/login", { method: "POST", body: { email, password } }); }
try {
  if (process.argv.includes("--cleanup")) { await cleanup(JSON.parse(await readFile(fixtureFile, "utf8"))); process.exitCode = 0; }
  else {
    try { await readFile(fixtureFile); throw new Error("A retained fixture exists; run with --cleanup first"); } catch (error) { if (error.code !== "ENOENT") throw error; }
    const marker = `companion-qa-${randomUUID()}`, password = "Mizino-QA-Only-2026!";
    const rights = Object.fromEntries(["pos", "payments", "discounts", "cancelOrders", "editOrders", "refunds", "shifts", "reports", "exports", "menu", "tables", "delivery"].map(key => [key, key === "pos"]));
    const modifierId = randomUUID(), optionId = randomUUID();
    fixture = await db.$transaction(async tx => {
      const plan = await tx.subscriptionPlan.create({ data: { name: marker, slug: marker, priceInCents: 0, currency: "TOMAN", interval: "MONTHLY", allowOrdering: true, allowStaffAccounts: true, allowAnalytics: true, allowMenuManagement: true, allowTableManagement: true } });
      const a = await tx.restaurant.create({ data: { name: "رستوران آزمایشی همراه", slug: marker, currency: "TOMAN", locale: "fa-IR", timezone: "Asia/Tehran" } });
      const b = await tx.restaurant.create({ data: { name: "رستوران آزمون جداسازی", slug: `${marker}-b` } });
      for (const restaurant of [a, b]) await tx.subscription.create({ data: { planId: plan.id, restaurantId: restaurant.id, status: "ACTIVE", currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400_000) } });
      const category = await tx.category.create({ data: { restaurantId: a.id, name: "غذاها", slug: "food" } });
      const item = await tx.menuItem.create({ data: { restaurantId: a.id, categoryId: category.id, name: "چلوکباب آزمایشی", slug: "food", priceInCents: 250000,
        modifierGroups: [{ id: modifierId, name: "سایز", minSelections: 1, maxSelections: 1, options: [{ id: optionId, name: "بزرگ", priceInCents: 20000, isAvailable: true }] }] } });
      const table = await tx.table.create({ data: { restaurantId: a.id, name: "میز ۱", code: "T1", capacity: 4 } });
      const foreignTable = await tx.table.create({ data: { restaurantId: b.id, name: "میز رستوران دیگر", code: "X" } });
      const passwordHash = await hash(password, 12);
      const owner = await tx.user.create({ data: { name: "مدیر آزمایشی", email: `owner-${marker}@example.invalid`, passwordHash,
        restaurantUsers: { create: [{ restaurantId: a.id, role: "RESTAURANT_OWNER" }, { restaurantId: b.id, role: "RESTAURANT_OWNER" }] } } });
      const waiter = await tx.user.create({ data: { name: "گارسون آزمایشی", email: `waiter-${marker}@example.invalid`, passwordHash,
        restaurantUsers: { create: { restaurantId: a.id, role: "STAFF", permissions: rights } } } });
      const request = await tx.waiterRequest.create({ data: { restaurantId: a.id, tableId: table.id, type: "CALL_WAITER" } });
      return { marker, password, planId: plan.id, restaurantIds: [a.id, b.id], restaurantId: a.id, slug: a.slug,
        categoryId: category.id, itemId: item.id, tableId: table.id, foreignTableId: foreignTable.id,
        ownerId: owner.id, ownerEmail: owner.email, waiterId: waiter.id, waiterEmail: waiter.email, requestId: request.id, modifierId, optionId, rights };
    });
    await mkdir(new URL("../output", import.meta.url), { recursive: true });
    await writeFile(fixtureFile, JSON.stringify(fixture, null, 2));
    await call("health"); await call("me", { expected: 401 }); await call("me?token=fake", { expected: 401 });
    await call("health", { origin: "https://untrusted.example", expected: 403 });
    await call("orders", { method: "OPTIONS", expected: 204 });
    await call("auth/login", { method: "POST", body: { email: fixture.waiterEmail, password: "wrong-password" }, expected: 401 });
    const owner = await login(fixture.ownerEmail), waiter = await login(fixture.waiterEmail);
    const managerToken = owner.accessToken, waiterToken = waiter.accessToken;
    assert.equal(owner.role, "RESTAURANT_OWNER"); assert.equal(waiter.role, "STAFF");
    assert.equal(waiter.permissions.pos, true); assert.equal(waiter.permissions.payments, false);
    const catalog = await call("catalog", { token: waiterToken });
    assert.equal(catalog.categories[0].menuItems[0].priceInCents, 250000);
    assert.equal(catalog.categories[0].menuItems[0].modifierGroups[0].options[0].priceInCents, 20000);
    assert.equal("inventoryRecipe" in catalog.categories[0].menuItems[0], false);
    assert.equal((await call("tables", { token: waiterToken })).tables.length, 1);
    assert.equal("revenue" in await call("summary", { token: waiterToken }), false);
    assert.equal("revenue" in await call("summary", { token: managerToken }), true);
    await call("staff", { token: waiterToken, expected: 403 });
    console.log("PASS: JSON login, role selection, CORS, scoped catalog and private manager reports");

    const payload = { idempotencyKey: randomUUID(), tableId: fixture.tableId, note: "بدون پیاز", customerName: "مشتری آزمایشی", cart: [{ id: fixture.itemId, quantity: 2,
      selections: [{ groupId: modifierId, optionId }], expectedUnitPriceInCents: 270000 }] };
    await call("orders", { token: waiterToken, method: "POST", body: { ...payload, restaurantId: fixture.restaurantIds[1] }, expected: 400 });
    await call("orders", { token: waiterToken, method: "POST", body: { ...payload, tableId: "" }, expected: 400 });
    await call("orders", { token: waiterToken, method: "POST", body: { ...payload, tableId: fixture.foreignTableId }, expected: 409 });
    await call("orders", { token: waiterToken, method: "POST", body: { ...payload, cart: [{ ...payload.cart[0], expectedUnitPriceInCents: 1 }] }, expected: 409 });
    await call("orders", { token: waiterToken, method: "POST", body: { ...payload, cart: [{ ...payload.cart[0], selections: [] }] }, expected: 409 });
    const placed = await call("orders", { token: waiterToken, method: "POST", body: payload, expected: 201 });
    const orderId = placed.data.orderId || placed.data.id;
    assert.ok(orderId, JSON.stringify(placed));
    await Promise.all([1, 2].map(() => call("orders", { token: waiterToken, method: "POST", body: payload, expected: 201 })));
    assert.equal(await db.order.count({ where: { restaurantId: fixture.restaurantId } }), 1);
    const saved = await db.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, payments: true } });
    assert.equal(saved.tableId, fixture.tableId); assert.equal(saved.fulfillmentType, "DINE_IN"); assert.equal(saved.totalInCents, 540000);
    assert.equal(saved.items[0].unitPriceInCents, 270000); assert.equal(saved.items[0].quantity, 2);
    assert.equal(saved.payments[0].status, "PENDING");
    assert.equal((await call("orders", { token: managerToken })).orders[0].id, orderId);
    const emptyReady = await call("orders?status=READY", { token: waiterToken });
    assert.equal(emptyReady.orders.length, 0);
    assert.deepEqual(emptyReady.counts, { all: 1, active: 1, READY: 0, PREPARING: 0 });
    const counterOrder = await call("orders", { token: managerToken, method: "POST", body: { ...payload, idempotencyKey: randomUUID(), tableId: "" }, expected: 201 });
    const counterId = counterOrder.data.orderId || counterOrder.data.id;
    for (const status of ["ACCEPTED", "PREPARING"]) await call(`orders/${counterId}/status`, { token: managerToken, method: "PATCH", body: { status } });
    assert.deepEqual((await call("orders", { token: waiterToken })).counts, { all: 1, active: 1, READY: 0, PREPARING: 0 });
    assert.deepEqual((await call("orders?status=READY", { token: managerToken })).counts, { all: 2, active: 2, READY: 0, PREPARING: 1 });
    await call(`orders/${orderId}/status`, { token: waiterToken, method: "PATCH", body: { status: "PREPARING" }, expected: 403 });
    await call(`orders/${orderId}/status`, { token: waiterToken, method: "PATCH", body: { status: "COMPLETED" }, expected: 409 });
    for (const status of ["ACCEPTED", "PREPARING", "READY"]) await call(`orders/${orderId}/status`, { token: managerToken, method: "PATCH", body: { status } });
    assert.deepEqual((await call("orders?status=READY", { token: waiterToken })).counts, { all: 1, active: 1, READY: 1, PREPARING: 0 });
    await call(`orders/${orderId}/status`, { token: waiterToken, method: "PATCH", body: { status: "COMPLETED" } });
    assert.equal((await db.payment.findFirstOrThrow({ where: { orderId } })).status, "PENDING");
    console.log("PASS: server pricing/modifiers, table isolation, one order after retries, kitchen transitions and unpaid waiter handoff");

    const payment = { idempotencyKey: randomUUID(), method: "CASH", amountInCents: 100000 };
    await call(`orders/${orderId}/payments`, { token: waiterToken, method: "POST", body: payment, expected: 403 });
    await call(`orders/${orderId}/payments`, { token: managerToken, method: "POST", body: payment });
    await call(`orders/${orderId}/payments`, { token: managerToken, method: "POST", body: payment });
    await call(`orders/${orderId}/payments`, { token: managerToken, method: "POST", body: { ...payment, idempotencyKey: randomUUID(), method: "CARD", amountInCents: 440000 } });
    const received = await db.payment.findMany({ where: { orderId, status: "SUCCEEDED" } });
    assert.equal(received.length, 2); assert.equal(received.reduce((sum, p) => sum + p.amountInCents, 0), 540000);
    await call(`requests/${fixture.requestId}`, { token: waiterToken, method: "PATCH", body: { status: "IN_PROGRESS" } });
    await call(`requests/${fixture.requestId}`, { token: waiterToken, method: "PATCH", body: { status: "DONE" } });
    assert.equal((await call("requests", { token: waiterToken })).requests.length, 0);
    console.log("PASS: cash/card receipts reconcile once, staff payment denied and customer calls synchronized");

    await call("categories", { token: managerToken, method: "POST", body: { name: "نوشیدنی" }, expected: 201 });
    await call("menu", { token: managerToken, method: "POST", body: { categoryId: fixture.categoryId, name: "چای آزمایشی", description: "تست", priceInCents: 20000, isAvailable: true }, expected: 201 });
    const item = (await call("catalog", { token: managerToken })).categories.flatMap(c => c.menuItems).find(i => i.id === fixture.itemId);
    const itemEdit = { name: item.name, description: "آزمون تغییر منو", priceInCents: 260000, isAvailable: true, version: item.updatedAt };
    await call(`menu/${item.id}`, { token: waiterToken, method: "PATCH", body: itemEdit, expected: 403 });
    await call(`menu/${item.id}`, { token: managerToken, method: "PATCH", body: itemEdit });
    await call(`menu/${item.id}`, { token: managerToken, method: "PATCH", body: itemEdit, expected: 409 });
    await call("tables", { token: managerToken, method: "POST", body: { name: "میز ۲", code: "T2", capacity: 2, status: "ACTIVE" }, expected: 201 });
    const member = (await call("staff", { token: managerToken })).staff.find(m => m.userId === fixture.waiterId);
    await call(`staff/${member.id}`, { token: managerToken, method: "PATCH", body: { permissions: { ...fixture.rights, pos: false }, isActive: true, version: member.updatedAt } });
    const revoked = await call("orders", { token: waiterToken, method: "POST", body: { ...payload, idempotencyKey: randomUUID() }, expected: 401 });
    assert.equal(revoked.error.code, "ACCESS_REVOKED");
    const restrictedToken = (await login(fixture.waiterEmail)).accessToken;
    await call("orders", { token: restrictedToken, method: "POST", body: { ...payload, idempotencyKey: randomUUID() }, expected: 403 });
    assert.equal((await call("me", { token: restrictedToken })).permissions.pos, false);
    const disabled = (await call("staff", { token: managerToken })).staff.find(m => m.id === member.id);
    await call(`staff/${member.id}`, { token: managerToken, method: "PATCH", body: { permissions: fixture.rights, isActive: false, version: disabled.updatedAt } });
    await call("me", { token: restrictedToken, expected: 401 });
    await db.restaurantUser.update({ where: { id: member.id }, data: { permissions: fixture.rights, isActive: true } });
    await call("staff", { token: managerToken, method: "POST", body: { name: "گارسون جدید", email: `new-${fixture.marker}@example.invalid`, password: fixture.password }, expected: 201 });
    const created = await login(`new-${fixture.marker}@example.invalid`); assert.deepEqual(created.permissions, { ...fixture.rights, exportCustomerContact: false });
    const switched = await call("auth/restaurant", { token: managerToken, method: "POST", body: { slug: `${fixture.marker}-b` } });
    await call("me", { token: managerToken, expected: 401 });
    assert.equal((await call("orders?status=all", { token: switched.accessToken })).orders.length, 0);
    assert.deepEqual((await call("orders?status=all", { token: switched.accessToken })).counts, { all: 0, active: 0, READY: 0, PREPARING: 0 });
    await call(`orders/${orderId}/status`, { token: switched.accessToken, method: "PATCH", body: { status: "CANCELLED" }, expected: 409 });
    await call("auth/logout", { token: switched.accessToken, method: "POST", expected: 204 });
    await call("me", { token: switched.accessToken, expected: 401 });
    await call("auth/logout", { token: created.accessToken, method: "POST", expected: 204 });
    console.log("PASS: menu/staff/table management, stale edits, immediate permission/activation changes, tenant switch and server-side logout");
    // Retain only marked test records for optional real-browser workflow QA.
    if (process.argv.includes("--keep")) {
      fixture.orderId = orderId;
      await db.waiterRequest.create({ data: { restaurantId: fixture.restaurantId, tableId: fixture.tableId, type: "PAYMENT_REQUEST", message: "صورتحساب لطفاً" } });
      await writeFile(fixtureFile, JSON.stringify(fixture, null, 2));
      console.log("Retained marked fixture for browser QA; run this script with --cleanup when finished.");
    }
    succeeded = true;
  }
} finally {
  if (fixture && (!process.argv.includes("--keep") || !succeeded)) await cleanup(fixture);
  await db.$disconnect();
}
