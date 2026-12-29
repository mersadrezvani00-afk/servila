import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import * as React from "react";
import { prisma } from "./prisma";
import { readModifierGroups } from "./menu-modifiers";

test("owner food declarations survive saving and are delivered independently for the item and each modifier", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);
  const origin = "http://127.0.0.1:3101", secret = "menu-food-info-fixture-only-auth-secret";
  const env = { AUTH_URL: origin, AUTH_SECRET: secret, AUTH_TRUST_HOST: "true", REDIS_URL: "", OBSERVABILITY_STORAGE: "memory" };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const runtime = globalThis as typeof globalThis & { React?: typeof React };
  const originalReact = runtime.React;
  runtime.React = React;
  let userId = "", restaurantId = "", planId = "";
  try {
    await import("next/dist/server/node-environment");
    const [web, jwt, requestRuntime, workUnit, work, actions, menu, { PublicMenuClient }] = await Promise.all([
      import("next/server"), import("next-auth/jwt"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-unit-async-storage.external"), import("next/dist/server/app-render/work-async-storage.external"),
      import("@/app/dashboard/[restaurantSlug]/actions"), import("@/app/m/[restaurantSlug]/[menuSlug]/page"), import("@/components/public-menu/public-menu-client"),
    ]);
    const slug = `food-info-${randomUUID()}`;
    const owner = await prisma.user.create({ data: { email: `${slug}@example.invalid` } });
    userId = owner.id;
    const plan = await prisma.subscriptionPlan.create({ data: { name: slug, slug, interval: "MONTHLY", priceInCents: 1 } });
    planId = plan.id;
    const restaurant = await prisma.restaurant.create({ data: { slug, name: "رستوران آزمایشی", status: "ACTIVE", currency: "TOMAN", orderingMode: "ORDER_ACTIVE", orderMode: "OPEN", paymentMode: "CASH_ONLY" } });
    restaurantId = restaurant.id;
    await prisma.restaurantUser.create({ data: { restaurantId, userId, role: "RESTAURANT_OWNER" } });
    await prisma.subscription.create({ data: { restaurantId, planId, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 60_000), currentPeriodEnd: new Date(Date.now() + 60_000) } });
    const category = await prisma.category.create({ data: { restaurantId, name: "غذاهای آزمایشی", slug: "food" } });
    await prisma.menuItem.create({ data: { restaurantId, categoryId: category.id, name: "خوراک بدون اطلاعات", slug: "unknown", priceInCents: 90_000 } });
    const cookie = await jwt.encode({ secret, salt: "mizino.session-token", token: { id: userId } });
    async function request<T>(path: string, operation: () => T | Promise<T>) {
      const req = new web.NextRequest(`${origin}${path}`, { headers: { host: "127.0.0.1:3101", cookie: `mizino.session-token=${cookie}` } });
      const pathname = req.nextUrl.pathname;
      const store = requestRuntime.createRequestStoreForAPI(req, { pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      return work.workAsyncStorage.run({ isStaticGeneration: false, page: pathname, route: pathname, incrementalCache: {} } as WorkStore, () => workUnit.workUnitAsyncStorage.run(store, operation));
    }
    const option = (name: string, foodInfo?: object) => ({ id: randomUUID(), name, isAvailable: true, priceInCents: 3_000, ...(foodInfo ? { foodInfo } : {}) });
    const groups = [{ id: randomUUID(), name: "افزودنی", minSelections: 0, maxSelections: 3, options: [
      option("سس خامه", { ingredients: ["خامه"], contains: ["شیر"] }),
      option("سس سبزی", { ingredients: ["ریحان"], doesNotContain: ["شیر"], labels: ["گیاهی"] }),
      option("دورچین روز"),
    ] }];
    const base = { ingredients: ["برنج", "عدس"], contains: ["گندم"], doesNotContain: ["شیر"], labels: ["گیاهی"] };
    const save = (extra: Record<string, string>) => request(`/dashboard/${slug}/menu`, () => {
      const form = new FormData();
      for (const [key, value] of Object.entries({ restaurantSlug: slug, name: "عدس‌پلو آزمایشی", slug: "test-dish", categoryId: category.id, isAvailable: "on", priceInCents: "120000", ...extra })) form.set(key, value);
      return actions.saveMenuItem(form);
    });
    async function published() {
      const page = await request(`/m/${slug}/main?skipTable=1`, () => menu.default({ params: Promise.resolve({ restaurantSlug: slug, menuSlug: "main" }), searchParams: Promise.resolve({ skipTable: "1" }) }));
      const view = React.Children.toArray(page.props.children).find(element => React.isValidElement(element) && element.type === PublicMenuClient);
      assert.ok(React.isValidElement<React.ComponentProps<typeof PublicMenuClient>>(view));
      return new Map(view.props.restaurant.categories.flatMap(category => category.menuItems).map(item => [item.slug, item]));
    }
    let itemId = "";
    await t.test("only declared item and option data are projected into the real public page", async () => {
      const result = await save({ foodInfo: JSON.stringify(base), modifierGroups: JSON.stringify(groups) });
      assert.ok(result.success, result.message);
      const stored = await prisma.menuItem.findFirstOrThrow({ where: { restaurantId, slug: "test-dish" } });
      itemId = stored.id;
      assert.deepEqual(stored.foodInfo, base);
      const items = await published();
      assert.deepEqual(items.get("test-dish")?.foodInfo, base);
      assert.equal(items.get("unknown")?.foodInfo, undefined);
      assert.deepEqual(items.get("test-dish")?.modifierGroups?.[0].options.map(option => [option.foodInfo?.contains, option.foodInfo?.doesNotContain]), [[ ["شیر"], [] ], [ [], ["شیر"] ], [ undefined, undefined ]]);
    });

    await t.test("invalid declarations do not overwrite history; legacy updates and deliberate clearing keep the right fields", async () => {
      const contradictory = await save({ menuItemId: itemId, foodInfo: JSON.stringify({ contains: ["شير"], doesNotContain: ["شیر"] }) });
      assert.equal(contradictory.success, false);
      assert.match(contradictory.message, /اطلاعات غذایی/);
      const invalidOption = [{ ...groups[0], options: [option("سس نامعتبر", { ingredients: ["شیر"], doesNotContain: ["شیر"] })], maxSelections: 1 }];
      assert.equal((await save({ menuItemId: itemId, modifierGroups: JSON.stringify(invalidOption) })).success, false);
      assert.ok((await save({ menuItemId: itemId, priceInCents: "125000" })).success);
      const retained = await prisma.menuItem.findUniqueOrThrow({ where: { id: itemId } });
      assert.deepEqual(retained.foodInfo, base);
      assert.equal(readModifierGroups(retained.modifierGroups)[0].options.length, 3);
      assert.ok((await save({ menuItemId: itemId, foodInfo: "null" })).success);
      const cleared = (await published()).get("test-dish")!;
      assert.equal(cleared.foodInfo, undefined);
      assert.equal(cleared.modifierGroups?.[0].options[0].foodInfo?.contains[0], "شیر");
    });
  } finally {
    runtime.React = originalReact;
    if (restaurantId) await prisma.restaurant.delete({ where: { id: restaurantId } });
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
