import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import * as React from "react";
import { prisma } from "./prisma";

test("Printed restaurant and table QR links survive normal restaurant slug changes", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);
  const origin = "http://127.0.0.1:3101", secret = "restaurant-qr-rename-fixture-secret-long-enough";
  const env = { AUTH_URL: origin, AUTH_SECRET: secret, AUTH_TRUST_HOST: "true", OBSERVABILITY_STORAGE: "memory", REDIS_URL: "" };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const runtime = globalThis as typeof globalThis & { React?: typeof React };
  const originalReact = runtime.React;
  runtime.React = React;

  const ids: string[] = [];
  let ownerId = "", planId = "", restorePlatform: (() => Promise<unknown>) | undefined;
  try {
    await import("next/dist/server/node-environment");
    const [web, jwt, requestRuntime, workUnit, work, { AfterContext }, page, { PublicMenuClient }, { saveRestaurantProfile }, { createUniqueRestaurantSlug }, { buildPublicOrderUrl }, { qrCodeDataUrl }] = await Promise.all([
      import("next/server"), import("next-auth/jwt"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-unit-async-storage.external"), import("next/dist/server/app-render/work-async-storage.external"), import("next/dist/server/after/after-context"),
      import("@/app/m/[restaurantSlug]/[menuSlug]/page"), import("@/components/public-menu/public-menu-client"), import("@/app/dashboard/[restaurantSlug]/actions"),
      import("./restaurant-public-slugs"), import("./public-order"), import("./qr-code-image"),
    ]);

    async function request<T>(url: string, operation: () => T | Promise<T>, cookie?: string) {
      const req = new web.NextRequest(new URL(url, origin), { method: cookie ? "POST" : "GET", headers: { host: "127.0.0.1:3101", ...(cookie ? { cookie } : {}) } });
      const pathname = new URL(req.url).pathname;
      const reqStore = requestRuntime.createRequestStoreForAPI(req, { pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      const closes: (() => void)[] = [], tasks: Promise<unknown>[] = [];
      const afterContext = new AfterContext({ waitUntil: item => { tasks.push(item); }, onClose: close => { closes.push(close); }, onTaskError: undefined });
      const workStore = { isStaticGeneration: false, page: pathname, route: pathname, incrementalCache: {}, afterContext } as WorkStore;
      const result = await work.workAsyncStorage.run(workStore, () => workUnit.workUnitAsyncStorage.run(reqStore, operation));
      closes.forEach(close => close());
      await Promise.all(tasks);
      return result;
    }
    const marker = `printed-qr-${randomUUID()}`, firstSlug = `${marker}-first`, secondSlug = `${marker}-second`, thirdSlug = `${marker}-third`;
    async function tenant(slug: string) {
      const restaurant = await prisma.restaurant.create({ data: { slug, name: "Fixture QR restaurant", status: "ACTIVE", orderingMode: "ORDER_ACTIVE", orderMode: "TABLE", paymentMode: "CASH_ONLY", currency: "TOMAN" } });
      ids.push(restaurant.id);
      return restaurant;
    }
    const restaurant = await tenant(firstSlug), another = await tenant(`${marker}-foreign`);
    const plan = await prisma.subscriptionPlan.create({ data: { name: marker, slug: marker, interval: "MONTHLY", priceInCents: 1 } });
    planId = plan.id;
    await prisma.subscription.create({ data: { restaurantId: restaurant.id, planId, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 3600_000), currentPeriodEnd: new Date(Date.now() + 3600_000) } });
    const owner = await prisma.user.create({ data: { email: `${marker}@example.invalid`, passwordHash: "fixture-hash" } });
    ownerId = owner.id;
    await prisma.restaurantUser.create({ data: { restaurantId: restaurant.id, userId: owner.id, role: "RESTAURANT_OWNER" } });
    const sessionCookie = "mizino.session-token";
    const token = await jwt.encode({ secret, salt: sessionCookie, token: { id: owner.id } });
    const cookie = `${sessionCookie}=${token}`;
    const category = await prisma.category.create({ data: { restaurantId: restaurant.id, name: "Fixture dishes", slug: "dishes" } });
    const item = await prisma.menuItem.create({ data: { restaurantId: restaurant.id, categoryId: category.id, name: "Fixture food", slug: "food", priceInCents: 60_000 } });
    const table = await prisma.table.create({ data: { restaurantId: restaurant.id, name: "Fixture table 7", code: "T07" } });
    const foreignTable = await prisma.table.create({ data: { restaurantId: another.id, name: "Fixture table foreign", code: "T08" } });

    const pagePath = (url: string) => {
      const address = new URL(url, origin);
      const [, ,restaurantSlug,menuSlug] = address.pathname.split("/");
      return request(address.href, () => page.default({ params: Promise.resolve({ restaurantSlug, menuSlug }), searchParams: Promise.resolve(Object.fromEntries(address.searchParams)) }));
    };
    async function redirectedTo(url: string, target: string) {
      await assert.rejects(() => pagePath(url), error => {
        const digest = (error as { digest?: string }).digest?.split(";");
        assert.equal(digest?.[0], "NEXT_REDIRECT");
        assert.equal(digest?.[2], target);
        return true;
      });
      return target;
    }
    async function menu(url: string) {
      const tree = await pagePath(url);
      const element = React.Children.toArray(tree.props.children).find(entry => React.isValidElement(entry) && entry.type === PublicMenuClient);
      assert.ok(React.isValidElement<React.ComponentProps<typeof PublicMenuClient>>(element));
      return element.props;
    }
    const settings = (previous: string, next: string) => {
      const form = new FormData();
      for (const [key, value] of Object.entries({ restaurantSlug: previous, slug: next, name: restaurant.name, currency: "TOMAN", locale: "fa-IR", timezone: "Asia/Tehran" })) form.set(key, value);
      return request(`/dashboard/${previous}/settings`, () => saveRestaurantProfile(form), cookie);
    };
    const oldMenu = buildPublicOrderUrl(origin, firstSlug), oldTable = buildPublicOrderUrl(origin, firstSlug, table.publicToken);

    await t.test("the normal settings write reserves the old slug and both printed URLs open their original context", async () => {
      for (const href of [oldMenu, oldTable]) {
        const image = await qrCodeDataUrl(href);
        assert.match(image, /^data:image\/svg\+xml;base64,/);
        assert.match(Buffer.from(image.split(",")[1], "base64").toString(), /<svg[^>]+viewBox=/);
      }
      const initial = (await menu(oldTable)).table;
      assert.equal(initial?.id, table.id);
      const change = await settings(firstSlug, secondSlug);
      assert.equal(change.success, true, change.message);
      const target = await redirectedTo(oldTable, `/m/${secondSlug}/${table.publicToken}`);
      const returned = await menu(target);
      assert.equal(returned.restaurant.id, restaurant.id);
      assert.equal(returned.table?.id, table.id);
      assert.equal(returned.table?.sessionId, initial?.sessionId);
      const publicView = await menu(await redirectedTo(oldMenu, `/m/${secondSlug}/main`));
      assert.equal(publicView.restaurant.categories[0].menuItems[0].id, item.id);
      assert.equal(publicView.table, null);
      assert.equal(await prisma.tableSession.count({ where: { tableId: table.id } }), 1);
    });

    await t.test("past slugs stay with their owner across multiple renames and cannot be claimed by another tenant", async () => {
      assert.equal((await settings(secondSlug, thirdSlug)).success, true);
      await redirectedTo(oldTable, `/m/${thirdSlug}/${table.publicToken}`);
      await redirectedTo(`/m/${secondSlug}/main?table=${table.publicToken}`, `/m/${thirdSlug}/${table.publicToken}`);
      assert.equal(await createUniqueRestaurantSlug(firstSlug, another.id), `${firstSlug}-1`);
      await assert.rejects(() => prisma.restaurant.update({ where: { id: another.id }, data: { slug: firstSlug } }), { code: "P2002" });
      assert.equal((await settings(thirdSlug, firstSlug)).success, true);
      assert.equal((await menu(oldTable)).table?.id, table.id);
      await redirectedTo(`/m/${thirdSlug}/main`, `/m/${firstSlug}/main`);
    });

    await t.test("an alias never publishes another tenant's table token and disabled menus stay offline", async () => {
      const invalid = await redirectedTo(`/m/${thirdSlug}/${foreignTable.publicToken}?skipTable=1`, `/m/${firstSlug}/main?skipTable=1`);
      assert.equal((await menu(invalid)).table, null);
      assert.equal(await prisma.tableSession.count({ where: { tableId: foreignTable.id } }), 0);
      await prisma.restaurant.update({ where: { id: restaurant.id }, data: { status: "ARCHIVED" } });
      await assert.rejects(() => pagePath(`/m/${thirdSlug}/main`), /NEXT_HTTP_ERROR_FALLBACK;404/);
      await prisma.restaurant.update({ where: { id: restaurant.id }, data: { status: "ACTIVE" } });
      const where = { key: "platform" };
      const platform = await prisma.platformSetting.findUnique({ where, select: { enablePublicMenus: true } });
      await prisma.platformSetting.upsert({ where, create: { ...where, enablePublicMenus: false }, update: { enablePublicMenus: false } });
      restorePlatform = () => platform ? prisma.platformSetting.update({ where, data: platform }) : prisma.platformSetting.delete({ where });
      await assert.rejects(() => pagePath(`/m/${thirdSlug}/main`), /NEXT_HTTP_ERROR_FALLBACK;404/);
    });
  } finally {
    runtime.React = originalReact;
    if (restorePlatform) await restorePlatform();
    await prisma.restaurantPublicSlug.deleteMany({ where: { restaurantId: { in: ids } } });
    await prisma.restaurant.deleteMany({ where: { id: { in: ids } } });
    if (ownerId) await prisma.user.deleteMany({ where: { id: ownerId } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
