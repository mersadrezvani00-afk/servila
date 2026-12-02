import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import { Children, createElement, isValidElement, type ComponentProps } from "react";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { prisma } from "./prisma";

test("Table-only public menu: browse by default and order only from a validated table context", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);

  const secret = "public-table-menu-isolated-fixture-secret-long-enough";
  const env = { ORDER_TRACKING_SECRET: secret, OBSERVABILITY_STORAGE: "memory", REDIS_URL: "" };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  // The local tsx loader uses the classic pragma for Next's jsx: preserve setting.
  const runtime = globalThis as typeof globalThis & { React?: typeof React };
  const previousReact = runtime.React;
  runtime.React = React;
  const restaurantIds: string[] = [];
  let planId = "", restorePlatform: (() => Promise<unknown>) | undefined;

  try {
    await import("next/dist/server/node-environment");
    const [web, requestRuntime, workUnit, work, { AfterContext }, menuPage, { PublicMenuClient }, { TableEntryScreen }, { ToastProvider }, { createTableOrder }, { buildPublicOrderUrl }, { AppRouterContext }] = await Promise.all([
      import("next/server"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-unit-async-storage.external"), import("next/dist/server/app-render/work-async-storage.external"),
      import("next/dist/server/after/after-context"), import("@/app/m/[restaurantSlug]/[menuSlug]/page"), import("@/components/public-menu/public-menu-client"),
      import("@/components/public-menu/table-entry-screen"), import("@/components/ui/toast-provider"), import("@/app/m/[restaurantSlug]/[menuSlug]/actions"), import("./public-order"),
      import("next/dist/shared/lib/app-router-context.shared-runtime"),
    ]);

    const origin = "http://127.0.0.1:3101";
    async function request<T>(path: string, fn: () => T | Promise<T>, ip?: string) {
      const req = new web.NextRequest(`${origin}${path}`, { method: ip ? "POST" : "GET", headers: { host: "127.0.0.1:3101", ...(ip ? { "x-forwarded-for": ip } : {}) } });
      const pathname = new URL(req.url).pathname;
      const reqStore = requestRuntime.createRequestStoreForAPI(req, { pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      const onClose: (() => void)[] = [], pending: Promise<unknown>[] = [];
      const afterContext = new AfterContext({ waitUntil: task => { pending.push(task); }, onClose: callback => { onClose.push(callback); }, onTaskError: undefined });
      const workStore = { isStaticGeneration: false, page: pathname, route: pathname, incrementalCache: {}, afterContext } as WorkStore;
      const result = await work.workAsyncStorage.run(workStore, () => workUnit.workUnitAsyncStorage.run(reqStore, fn));
      onClose.forEach(callback => callback());
      await Promise.all(pending);
      return result;
    }

    const platformWhere = { key: "platform" }, enabled = { enablePublicMenus: true, enableOrdering: true, maintenanceMode: false };
    const priorPlatform = await prisma.platformSetting.findUnique({ where: platformWhere, select: { enablePublicMenus: true, enableOrdering: true, maintenanceMode: true } });
    await prisma.platformSetting.upsert({ where: platformWhere, create: { ...platformWhere, ...enabled }, update: enabled });
    restorePlatform = () => priorPlatform ? prisma.platformSetting.update({ where: platformWhere, data: priorPlatform }) : prisma.platformSetting.delete({ where: platformWhere });

    const marker = `table-menu-${randomUUID()}`;
    async function createRestaurant(slug: string) {
      const tenant = await prisma.restaurant.create({ data: { name: "Fixture menu", slug, currency: "TOMAN", locale: "fa-IR", timezone: "Asia/Tehran",
        status: "ACTIVE", orderMode: "TABLE", orderingMode: "ORDER_ACTIVE", paymentMode: "CASH_ONLY", customerAccountEnabled: true,
      } });
      restaurantIds.push(tenant.id);
      return tenant;
    }
    const restaurant = await createRestaurant(marker), other = await createRestaurant(`${marker}-other`);
    const { id: restaurantId, slug } = restaurant;
    const plan = await prisma.subscriptionPlan.create({ data: { name: marker, slug: marker, interval: "MONTHLY", priceInCents: 1 } });
    planId = plan.id;
    await prisma.subscription.create({ data: { restaurantId, planId, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 3600_000), currentPeriodEnd: new Date(Date.now() + 3600_000) } });
    const category = await prisma.category.create({ data: { restaurantId, name: "Fixture dishes", slug: "food" } });
    const item = await prisma.menuItem.create({ data: { restaurantId, categoryId: category.id, slug: "kebab", name: "Fixture kebab", priceInCents: 165_000 } });
    const createTable = (code: string, tenant = restaurantId, status: "ACTIVE" | "DISABLED" = "ACTIVE") => prisma.table.create({ data: { restaurantId: tenant, name: `Fixture table ${code}`, code, status } });
    const seven = await createTable("7"), nine = await createTable("9"), inactive = await createTable("X", restaurantId, "DISABLED"), foreign = await createTable("F", other.id);

    type Search = { table?: string | string[]; skipTable?: string | string[] };
    type Props = ComponentProps<typeof PublicMenuClient>;
    const page = (menuSlug = "main", search: Search = {}) => request(`/m/${slug}/${menuSlug}`, () => menuPage.default({ params: Promise.resolve({ restaurantSlug: slug, menuSlug }), searchParams: Promise.resolve(search) }));
    async function menu(menuSlug?: string, search?: Search) {
      const tree = await page(menuSlug, search);
      const view = Children.toArray(tree.props.children).find(entry => isValidElement(entry) && entry.type === PublicMenuClient);
      assert.ok(isValidElement<Props>(view));
      const router = { back() {}, forward() {}, push() {}, replace() {}, prefetch() {}, refresh() {}, hmrRefresh() {} };
      const html = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router }, createElement(ToastProvider, null, view)));
      return { props: view.props, html };
    }
    const noExposedKeys = ({ props, html }: { props: Props; html: string }, allowed?: string) => {
      for (const table of [seven, nine, inactive, foreign]) {
        if (table.publicToken === allowed) continue;
        assert.equal(JSON.stringify(props).includes(table.publicToken), false);
        assert.equal(html.includes(table.publicToken), false);
        assert.equal(html.includes(table.name), false);
      }
      assert.equal(props.publicUrl, `${origin}/m/${slug}/main`);
    };
    let ip = 1;
    const submit = (tableCode = "", tableSessionId = "", fulfillmentType = "DINE_IN") => {
      const data = new FormData();
      for (const [key, value] of Object.entries({ restaurantSlug: slug, tableCode, tableSessionId, fulfillmentType,
        idempotencyKey: randomUUID(), paymentMethod: "CASH", cart: JSON.stringify([{ id: item.id, quantity: 1 }]),
      })) data.set(key, value);
      return request(`/m/${slug}/main`, () => createTableOrder({ success: false, message: "" }, data), `198.51.100.${ip++}`);
    };

    await t.test("public metadata and body respect publication independently and remain fresh", async () => {
      const metadata = (restaurantSlug = slug, menuSlug = "main") => request(`/m/${restaurantSlug}/${menuSlug}`, () => menuPage.generateMetadata({ params: Promise.resolve({ restaurantSlug, menuSlug }) }));
      const alias = `${slug}-old`;
      await prisma.restaurantPublicSlug.create({ data: { slug: alias, restaurantId } });
      try {
        assert.equal((await metadata()).title, "Fixture menu - Menu");
        assert.equal((await metadata(alias, seven.publicToken)).title, "Fixture menu - Menu");
        assert.equal((await metadata(`${slug}-missing`)).title, "Menu not found");
        assert.equal(await prisma.tableSession.count({ where: { restaurantId } }), 0);
        await prisma.restaurant.update({ where: { id: restaurantId }, data: { name: "Updated fixture menu", description: "Fresh public description" } });
        await prisma.menuItem.update({ where: { id: item.id }, data: { priceInCents: 190_000 } });
        const fresh = await metadata();
        assert.equal(fresh.title, "Updated fixture menu - Menu");
        assert.equal(fresh.description, "Fresh public description");
        assert.equal((await menu()).props.restaurant.categories[0].menuItems[0].priceInCents, 190_000);
        await prisma.menuItem.update({ where: { id: item.id }, data: { isAvailable: false } });
        assert.equal((await menu()).props.restaurant.categories[0].menuItems.length, 0);
        assert.equal((await metadata()).title, "Updated fixture menu - Menu");
        await prisma.platformSetting.update({ where: platformWhere, data: { enablePublicMenus: false } });
        assert.equal((await metadata()).title, "Menu not found");
        await assert.rejects(page(), /NEXT_HTTP_ERROR_FALLBACK;404/);
        await prisma.platformSetting.update({ where: platformWhere, data: { enablePublicMenus: true, maintenanceMode: true } });
        assert.equal((await metadata(alias)).title, "Menu not found");
        await assert.rejects(page(), /NEXT_HTTP_ERROR_FALLBACK;404/);
      } finally {
        await prisma.platformSetting.update({ where: platformWhere, data: enabled });
        await prisma.restaurant.update({ where: { id: restaurantId }, data: { name: restaurant.name, description: restaurant.description } });
        await prisma.menuItem.update({ where: { id: item.id }, data: { isAvailable: true, priceInCents: item.priceInCents } });
        await prisma.restaurantPublicSlug.delete({ where: { slug: alias } });
      }
    });

    await t.test("the public link and manager preview show the menu, prices and scan hint without keys or checkout", async () => {
      const preview = new URL(buildPublicOrderUrl(origin, slug));
      const views = [await menu(), await menu(preview.pathname.split("/").at(-1)), await menu("main", { skipTable: "1" })];
      for (const view of views) {
        assert.equal(view.props.table, null);
        assert.equal(view.props.restaurant.categories[0].menuItems[0].priceInCents, 165_000);
        assert.match(view.html, /Fixture kebab/);
        assert.match(view.html, /کد QR روی میز/);
        assert.doesNotMatch(view.html, /name="tableCode"|name="tableSessionId"|ثبت سفارش/);
        noExposedKeys(view);
      }
      assert.equal(await prisma.tableSession.count({ where: { restaurantId } }), 0);
      assert.equal((await submit()).success, false);
      assert.equal(await prisma.order.count({ where: { restaurantId } }), 0);
    });

    await t.test("a valid path and legacy query select only their own table and one reusable session", async () => {
      const first = await menu(seven.publicToken), query = await menu("main", { table: seven.publicToken });
      assert.equal(first.props.table?.name, seven.name);
      assert.equal(first.props.table?.code, seven.publicToken);
      assert.equal(first.props.table?.sessionId, query.props.table?.sessionId);
      assert.match(first.html, /ثبت سفارش/);
      noExposedKeys(first, seven.publicToken);
      noExposedKeys(query, seven.publicToken);
      const created = await submit(seven.publicToken, first.props.table?.sessionId);
      assert.equal(created.success, true, created.message);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: created.data!.orderId } });
      assert.equal(order.tableId, seven.id);
      assert.equal(order.tableSessionId, first.props.table?.sessionId);
      assert.equal(await prisma.tableSession.count({ where: { restaurantId, tableId: seven.id } }), 1);
      assert.equal(await prisma.tableSession.count({ where: { restaurantId, tableId: nine.id } }), 0);
      assert.equal((await submit(nine.publicToken, first.props.table?.sessionId)).success, false);
      assert.equal(await prisma.order.count({ where: { restaurantId } }), 1);
    });

    await t.test("unknown, inactive, foreign and ambiguous table links browse without establishing sessions", async () => {
      for (const input of [await menu(randomUUID()), await menu(inactive.publicToken), await menu("main", { table: foreign.publicToken }), await menu("main", { table: [seven.publicToken, nine.publicToken] })]) {
        assert.equal(input.props.table, null);
        assert.match(input.html, /کد QR روی میز/);
        noExposedKeys(input);
      }
      assert.equal(await prisma.tableSession.count({ where: { restaurantId } }), 1);
      assert.equal(await prisma.tableSession.count({ where: { restaurantId: other.id } }), 0);
    });

    await t.test("table-only dine-in preserves separately enabled takeaway without offering a dine-in checkout", async () => {
      await prisma.restaurant.update({ where: { id: restaurantId }, data: { takeawayEnabled: true } });
      const view = await menu();
      assert.match(view.html, /کد QR روی میز/);
      assert.match(view.html, /بیرون‌بر/);
      assert.doesNotMatch(view.html, /سرو در محل/);
      noExposedKeys(view);
      const created = await submit("", "", "TAKEAWAY");
      assert.equal(created.success, true, created.message);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: created.data!.orderId } });
      assert.equal(order.tableId, null);
      assert.equal(order.fulfillmentType, "TAKEAWAY");
      assert.equal((await submit()).success, false);
    });

    await t.test("view-only, platform menu disable and non-table mode still apply", async () => {
      await prisma.restaurant.update({ where: { id: restaurantId }, data: { orderingMode: "VIEW_ONLY" } });
      const readOnly = await menu(seven.publicToken);
      assert.equal(readOnly.props.restaurant.orderingEnabled, false);
      assert.equal(readOnly.props.table, null);
      assert.match(readOnly.html, /این منو فقط برای مشاهده است/);
      assert.doesNotMatch(readOnly.html, /ثبت سفارش/);
      noExposedKeys(readOnly);
      assert.equal((await submit("", "", "TAKEAWAY")).success, false);

      await prisma.platformSetting.update({ where: platformWhere, data: { enablePublicMenus: false } });
      await assert.rejects(() => page(), /NEXT_HTTP_ERROR_FALLBACK;404/);
      await assert.rejects(() => page(seven.publicToken), /NEXT_HTTP_ERROR_FALLBACK;404/);
      const metadata = await menuPage.generateMetadata({ params: Promise.resolve({ restaurantSlug: slug, menuSlug: "main" }) });
      assert.equal(metadata.title, "Menu not found");

      await prisma.platformSetting.update({ where: platformWhere, data: enabled });
      for (const orderMode of ["OPEN", "HYBRID"] as const) {
        await prisma.restaurant.update({ where: { id: restaurantId }, data: { orderingMode: "ORDER_ACTIVE", orderMode } });
        const entry = await page();
        assert.ok(Children.toArray(entry.props.children).some(child => isValidElement(child) && child.type === TableEntryScreen));
        const walkIn = await menu("main", { skipTable: "1" });
        assert.equal(walkIn.props.table, null);
        assert.match(walkIn.html, /ثبت سفارش/);
        assert.doesNotMatch(walkIn.html, /کد QR روی میز/);
        noExposedKeys(walkIn);
      }
    });
  } finally {
    runtime.React = previousReact;
    if (restorePlatform) await restorePlatform();
    await prisma.payment.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
    await prisma.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
