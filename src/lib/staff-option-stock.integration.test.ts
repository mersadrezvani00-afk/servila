import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import * as React from "react";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import type { ModifierGroup } from "./menu-modifiers";
import { inventoryDay } from "./inventory-options";
import { prisma } from "./prisma";
import { issueStaffToken } from "./staff-app/tokens";

test("staff catalog projects real modifier stock and order posting rechecks it", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);
  const origin = "http://127.0.0.1:3101";
  const env = { AUTH_URL: origin, STAFF_APP_TOKEN_SECRET: "staff-option-stock-fixture-secret", REDIS_URL: "", OBSERVABILITY_STORAGE: "memory" };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const runtime = globalThis as typeof globalThis & { React?: typeof React };
  const previousReact = runtime.React;
  runtime.React = React;
  let restaurantId = "", userId = "", planId = "";
  try {
    await import("next/dist/server/node-environment");
    const [web, requestRuntime, workUnit, work, { AfterContext }, staff, publicPage, { PublicMenuClient }] = await Promise.all([
      import("next/server"), import("next/dist/server/async-storage/request-store"), import("next/dist/server/app-render/work-unit-async-storage.external"),
      import("next/dist/server/app-render/work-async-storage.external"), import("next/dist/server/after/after-context"),
      import("./staff-app/router"), import("@/app/m/[restaurantSlug]/[menuSlug]/page"), import("@/components/public-menu/public-menu-client"),
    ]);
    const marker = `staff-stock-${randomUUID()}`, currency = "TOMAN", timezone = "Asia/Tehran";
    const restaurant = await prisma.restaurant.create({ data: { name: "رستوران آزمایشی", slug: marker, status: "ACTIVE", orderingMode: "ORDER_ACTIVE", orderMode: "OPEN", currency, timezone } });
    restaurantId = restaurant.id;
    const plan = await prisma.subscriptionPlan.create({ data: { name: marker, slug: marker, currency, interval: "MONTHLY", priceInCents: 1 } });
    planId = plan.id;
    await prisma.subscription.create({ data: { restaurantId, planId, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 3600_000), currentPeriodEnd: new Date(Date.now() + 3600_000) } });
    const waiter = await prisma.user.create({ data: { email: `${marker}@example.invalid`, passwordHash: "fixture-password-hash" } });
    userId = waiter.id;
    await prisma.restaurantUser.create({ data: { restaurantId, userId, role: "STAFF" } });
    const { accessToken } = issueStaffToken(userId, restaurantId, waiter.passwordHash!);
    const category = await prisma.category.create({ data: { restaurantId, name: "پیتزا", slug: "pizza" } });
    const table = await prisma.table.create({ data: { restaurantId, name: "میز آزمایشی", code: "7" } });
    const [base, olives, quota] = await Promise.all([
      prisma.inventoryResource.create({ data: { restaurantId, name: "قارچ و بخش پایه", currency, quantityMilli: 600 } }),
      prisma.inventoryResource.create({ data: { restaurantId, name: "زیتون", currency, quantityMilli: 800 } }),
      prisma.inventoryResource.create({ data: { restaurantId, name: "سهمیهٔ پیتزای بزرگ", currency, quantityMilli: 1000, daily: true, dayKey: "2020-01-01" } }),
    ]);
    const extra = randomUUID(), sizes = randomUUID(), mushroom = randomUUID(), olive = randomUUID(), family = randomUUID();
    const modifierGroups: ModifierGroup[] = [
      { id: extra, name: "افزودنی", minSelections: 0, maxSelections: 2, options: [
        { id: mushroom, name: "قارچ اضافه", isAvailable: true, priceInCents: 30_000 },
        { id: olive, name: "زیتون", isAvailable: true, priceInCents: 15_000 },
      ] },
      { id: sizes, name: "اندازه", minSelections: 0, maxSelections: 1, options: [{ id: family, name: "بزرگ", isAvailable: true, priceInCents: 60_000 }] },
    ];
    const item = await prisma.menuItem.create({ data: { restaurantId, categoryId: category.id, name: "پیتزای ساده", slug: "plain-pizza", priceInCents: 180_000, modifierGroups, inventoryRecipe: {
      base: [{ resourceId: base.id, quantityMilli: 400 }], options: [
        { optionId: mushroom, entries: [{ resourceId: base.id, quantityMilli: 300 }] },
        { optionId: olive, entries: [{ resourceId: olives.id, quantityMilli: 100 }] },
        { optionId: family, entries: [{ resourceId: quota.id, quantityMilli: 1000 }] },
      ],
    } } });

    async function request<T>(path: string, run: (req: InstanceType<typeof web.NextRequest>) => T | Promise<T>, body?: unknown) {
      const req = new web.NextRequest(`${origin}${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const requestStore = requestRuntime.createRequestStoreForAPI(req, { pathname: req.nextUrl.pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      const callbacks: (() => void)[] = [], background: Promise<unknown>[] = [];
      const afterContext = new AfterContext({ waitUntil: pending => { background.push(pending); }, onClose: callback => { callbacks.push(callback); }, onTaskError: undefined });
      const workStore = { isStaticGeneration: false, page: path, route: path, incrementalCache: {}, afterContext } as WorkStore;
      const result = await work.workAsyncStorage.run(workStore, () => workUnit.workUnitAsyncStorage.run(requestStore, () => run(req)));
      callbacks.forEach(callback => callback());
      await Promise.all(background);
      return result;
    }
    const api = (endpoint: string, body?: unknown) => request(`/api/staff-app/v1/${endpoint}`, req => staff.handleStaffApi(req, [endpoint]), body);
    const place = (selections: { groupId: string; optionId: string }[]) => api("orders", { idempotencyKey: randomUUID(), tableId: table.id, cart: [{ id: item.id, quantity: 1, selections }] });
    const flags = (groups: ModifierGroup[]) => groups.flatMap(group => group.options.map(option => option.isAvailable));
    async function readStaff() {
      const response = await api("catalog");
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.doesNotMatch(JSON.stringify(result), /inventoryRecipe|quantityMilli|unitCostInCents/);
      return result.categories[0].menuItems[0] as { isOrderable: boolean; modifierGroups: ModifierGroup[] };
    }
    async function assertConflict(selections: { groupId: string; optionId: string }[]) {
      const response = await place(selections);
      assert.equal(response.status, 409);
      assert.equal((await response.json()).error.code, "ORD_220");
    }

    await t.test("staff and guest agree on base-plus-option stock and expired daily quota", async () => {
      const menu = await readStaff();
      assert.equal(menu.isOrderable, true);
      assert.deepEqual(flags(menu.modifierGroups), [false, true, false]);
      const page = await request(`/m/${marker}/main?skipTable=1`, () => publicPage.default({ params: Promise.resolve({ restaurantSlug: marker, menuSlug: "main" }), searchParams: Promise.resolve({ skipTable: "1" }) }));
      const node = React.Children.toArray(page.props.children).find(value => React.isValidElement(value) && value.type === PublicMenuClient);
      assert.ok(React.isValidElement<React.ComponentProps<typeof PublicMenuClient>>(node));
      const publicItem = node.props.restaurant.categories[0].menuItems[0];
      assert.equal(publicItem.isAvailable, true);
      assert.ok(publicItem.modifierGroups);
      assert.deepEqual(flags(publicItem.modifierGroups), [false, true, false]);
      await assertConflict([{ groupId: extra, optionId: mushroom }]);
      await assertConflict([{ groupId: sizes, optionId: family }]);
      assert.equal(await prisma.order.count({ where: { restaurantId } }), 0);
    });

    await t.test("stale choices are rejected, while available addons and plain pizza can be reserved", async () => {
      await prisma.inventoryResource.update({ where: { id: base.id }, data: { quantityMilli: 700 } });
      assert.deepEqual(flags((await readStaff()).modifierGroups), [true, true, false]);
      await prisma.inventoryResource.update({ where: { id: base.id }, data: { quantityMilli: 600 } });
      await assertConflict([{ groupId: extra, optionId: mushroom }]);
      const plain = await place([]);
      assert.equal(plain.status, 201, await plain.clone().text());

      await prisma.inventoryResource.update({ where: { id: base.id }, data: { quantityMilli: 800 } });
      await prisma.inventoryResource.update({ where: { id: quota.id }, data: { dayKey: inventoryDay(new Date(), timezone) } });
      assert.deepEqual(flags((await readStaff()).modifierGroups), [true, true, true]);
      const available = await place([{ groupId: extra, optionId: olive }, { groupId: sizes, optionId: family }]);
      assert.equal(available.status, 201, await available.clone().text());
      assert.deepEqual(flags((await readStaff()).modifierGroups), [false, true, false]);
      assert.equal(await prisma.order.count({ where: { restaurantId } }), 2);
    });
  } finally {
    if (restaurantId) await prisma.restaurant.deleteMany({ where: { id: restaurantId } });
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    runtime.React = previousReact;
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
