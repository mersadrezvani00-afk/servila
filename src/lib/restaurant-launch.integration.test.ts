import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { WorkStore } from "next/dist/server/app-render/work-async-storage.external";
import * as React from "react";
import { renderToReadableStream } from "react-dom/server";
import { prisma } from "./prisma";

test("a new owner can resume the real steps from empty menu to public menu and table QR", { skip: process.env.OPERATIONS_DB_TESTS !== "1" }, async t => {
  const database = new URL(process.env.DATABASE_URL!);
  assert.equal(database.hostname, "127.0.0.1");
  assert.equal(database.port, "15432");
  assert.match(database.pathname, /test$/);
  const origin = "http://127.0.0.1:3101", secret = "restaurant-launch-test-local-auth-secret";
  const env = { AUTH_URL: origin, AUTH_SECRET: secret, AUTH_TRUST_HOST: "true", REDIS_URL: "", OBSERVABILITY_STORAGE: "memory" };
  const previousEnv = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
  Object.assign(process.env, env);
  const runtime = globalThis as typeof globalThis & { React?: typeof React };
  const originalReact = runtime.React;
  runtime.React = React;
  const restaurantIds: string[] = [], userIds: string[] = [];
  let planId = "", restorePlatform: (() => Promise<unknown>) | undefined;
  try {
    await import("next/dist/server/node-environment");
    const [web, jwt, requestRuntime, workUnit, work, launch, overview, manage, tableActions, tables, publicPage, { PublicMenuClient }, { AppRouterContext }, { DrawerProvider, ModalProvider }, { ToastProvider }] = await Promise.all([
      import("next/server"), import("next-auth/jwt"), import("next/dist/server/async-storage/request-store"),
      import("next/dist/server/app-render/work-unit-async-storage.external"), import("next/dist/server/app-render/work-async-storage.external"),
      import("./restaurant-launch"), import("@/app/dashboard/[restaurantSlug]/overview/page"), import("@/app/dashboard/[restaurantSlug]/actions"),
      import("@/app/dashboard/[restaurantSlug]/tables/actions"), import("@/app/dashboard/[restaurantSlug]/tables/page"), import("@/app/m/[restaurantSlug]/[menuSlug]/page"),
      import("@/components/public-menu/public-menu-client"), import("next/dist/shared/lib/app-router-context.shared-runtime"),
      import("@/components/ui/interaction-provider"), import("@/components/ui/toast-provider"),
    ]);
    const marker = `restaurant-launch-${randomUUID()}`;
    const platformWhere = { key: "platform" }, flags = { enablePublicMenus: true, enableOrdering: true, maintenanceMode: false };
    const previousPlatform = await prisma.platformSetting.findUnique({ where: platformWhere, select: { enablePublicMenus: true, enableOrdering: true, maintenanceMode: true } });
    await prisma.platformSetting.upsert({ where: platformWhere, create: { ...platformWhere, ...flags }, update: flags });
    restorePlatform = () => previousPlatform ? prisma.platformSetting.update({ where: platformWhere, data: previousPlatform }) : prisma.platformSetting.delete({ where: platformWhere });
    const plan = await prisma.subscriptionPlan.create({ data: { name: marker, slug: marker, interval: "MONTHLY", priceInCents: 1 } });
    planId = plan.id;
    async function tenant(suffix: string, orderMode: "TABLE" | "OPEN") {
      const row = await prisma.restaurant.create({ data: { slug: `${marker}-${suffix}`, name: "رستوران آزمایشی", currency: "TOMAN", timezone: "Asia/Tehran", status: "ACTIVE", orderMode, orderingMode: "ORDER_ACTIVE", paymentMode: "CASH_ONLY" } });
      restaurantIds.push(row.id);
      await prisma.subscription.create({ data: { restaurantId: row.id, planId, status: "ACTIVE", currentPeriodStart: new Date(Date.now() - 60_000), currentPeriodEnd: new Date(Date.now() + 60_000) } });
      return row;
    }
    const restaurant = await tenant("main", "TABLE"), foreign = await tenant("foreign", "OPEN");
    const { id: restaurantId, slug } = restaurant;
    async function user(suffix: string, role: "RESTAURANT_OWNER" | "KITCHEN_STAFF") {
      const account = await prisma.user.create({ data: { email: `${marker}-${suffix}@example.invalid` } });
      userIds.push(account.id);
      await prisma.restaurantUser.create({ data: { restaurantId, userId: account.id, role } });
      return jwt.encode({ secret, salt: "mizino.session-token", token: { id: account.id } });
    }
    const owner = await user("owner", "RESTAURANT_OWNER"), kitchen = await user("kitchen", "KITCHEN_STAFF");
    const base = `/dashboard/${slug}`;
    const params = Promise.resolve({ restaurantSlug: slug });

    async function request<T>(path: string, operation: () => T | Promise<T>, token = owner) {
      const req = new web.NextRequest(`${origin}${path}`, { headers: { cookie: `mizino.session-token=${token}`, host: "127.0.0.1:3101" } });
      const pathname = req.nextUrl.pathname;
      const context = requestRuntime.createRequestStoreForAPI(req, { pathname }, { tags: [], expirationsByCacheKind: new Map() }, undefined, undefined);
      return work.workAsyncStorage.run({ isStaticGeneration: false, page: pathname, route: pathname, incrementalCache: {} } as WorkStore, () => workUnit.workUnitAsyncStorage.run(context, operation));
    }
    async function html(element: React.ReactNode) {
      const router = { back() {}, forward() {}, push() {}, replace() {}, prefetch() {}, refresh() {}, hmrRefresh() {} };
      const tree = React.createElement(AppRouterContext.Provider, { value: router }, React.createElement(ModalProvider, null,
        React.createElement(DrawerProvider, null, React.createElement(ToastProvider, null, element))));
      const stream = await renderToReadableStream(tree);
      await stream.allReady;
      return (await new Response(stream).text()).replaceAll("<!-- -->", "");
    }
    async function form(path: string, action: (data: FormData) => Promise<{ success: boolean; message: string }>, fields: Record<string, string>) {
      const data = new FormData();
      for (const [key, value] of Object.entries({ ...fields, restaurantSlug: slug })) data.set(key, value);
      const result = await request(`${base}/${path}`, () => action(data));
      assert.ok(result.success, result.message);
    }
    const read = () => launch.getRestaurantLaunchProgress(restaurantId);
    const screen = () => request(`${base}/overview`, async () => html(await overview.default({ params })));
    const publicPath = (menuSlug = "main") => `/m/${slug}/${menuSlug}`;
    async function publicMenu(menuSlug = "main") {
      const tree = await request(publicPath(menuSlug), () => publicPage.default({ params: Promise.resolve({ restaurantSlug: slug, menuSlug }), searchParams: Promise.resolve(menuSlug === "main" ? { skipTable: "1" } : {}) }));
      const view = React.Children.toArray(tree.props.children).find(element => React.isValidElement(element) && element.type === PublicMenuClient);
      assert.ok(React.isValidElement<React.ComponentProps<typeof PublicMenuClient>>(view));
      return view.props;
    }
    const foreignCategory = await prisma.category.create({ data: { restaurantId: foreign.id, name: "دستهٔ رستوران دیگر", slug: "other" } });
    await prisma.menuItem.create({ data: { restaurantId: foreign.id, categoryId: foreignCategory.id, name: "آیتم رستوران دیگر", slug: "other", priceInCents: 1_000 } });
    await prisma.table.create({ data: { restaurantId: foreign.id, name: "میز رستوران دیگر", code: "other" } });
    await prisma.category.create({ data: { restaurantId, name: "دسته غیرفعال", slug: "inactive", isActive: false } });
    await prisma.table.create({ data: { restaurantId, name: "میز غیرفعال", code: "inactive", status: "DISABLED" } });

    await t.test("new and returning owner see the next real step; foreign and inactive records do not advance it", async () => {
      assert.equal((await read()).next?.id, "category");
      assert.match(await screen(), /قدم بعدی · دستهٔ اول/);
      await assert.rejects(request(`${base}/overview`, () => overview.default({ params }), kitchen), /NEXT_HTTP_ERROR_FALLBACK;404/);
      await form("categories", manage.saveCategory, { name: "غذاهای آزمایشی", slug: "sample-food", isActive: "on" });
      assert.equal((await read()).next?.id, "item");
      assert.match(await screen(), /قدم بعدی · آیتم اول/);
      const category = await prisma.category.findFirstOrThrow({ where: { restaurantId, slug: "sample-food" } });
      await form("menu", manage.saveMenuItem, { name: "چلو آزمایشی", slug: "sample-rice", categoryId: category.id, priceInCents: "180000", isAvailable: "on" });
      assert.equal((await read()).next?.id, "table");
      const waiting = await screen();
      assert.match(waiting, /قدم بعدی · میز اول/);
      assert.match(waiting, /منوی عمومی آماده است/);
      assert.match(waiting, /به میز فعال و اسکن QR/);
      assert.ok(waiting.includes(`${publicPath()}?skipTable=1`));
    });

    await t.test("the actual preview and QR page open against the same active menu and table", async () => {
      await form("tables", tableActions.saveTable, { name: "میز آزمایشی ۷", code: "qa-07" });
      const table = await prisma.table.findFirstOrThrow({ where: { restaurantId, code: "qa-07" } });
      const state = await read();
      assert.equal(state.next, undefined);
      assert.equal(state.publicReady, true);
      assert.match(state.ordering, /تنظیمات سفارش‌گیری فعال است/);
      const ready = await screen();
      assert.match(ready, /منوی عمومی و QR در دسترس‌اند/);
      assert.ok(ready.includes(`${base}/tables?printTable=${table.id}#table-qr-print`));
      const printPage = await request(`${base}/tables?printTable=${table.id}`, async () => html(await tables.default({ params, searchParams: Promise.resolve({ printTable: table.id }) })));
      assert.match(printPage, /id="table-qr-print"/);
      assert.match(printPage, /data:image\/svg\+xml;base64,/);
      const preview = await publicMenu();
      assert.equal(preview.table, null);
      assert.equal(preview.restaurant.categories[0].menuItems[0].priceInCents, 180_000);
      assert.equal((await publicMenu(table.publicToken)).table?.id, table.id);
      const otherTable = await prisma.table.findFirstOrThrow({ where: { restaurantId: foreign.id } });
      assert.equal((await publicMenu(otherTable.publicToken)).table, null);
    });

    await t.test("visibility, QR plan and order-mode changes show specific reasons", async () => {
      await prisma.subscriptionPlan.update({ where: { id: planId }, data: { allowQRCode: false } });
      const noPrint = await read();
      assert.equal(noPrint.next?.id, "qr");
      assert.equal(noPrint.next?.link?.href, `${base}/billing`);
      assert.equal(noPrint.publicReady, true);
      await prisma.subscriptionPlan.update({ where: { id: planId }, data: { allowQRCode: true } });
      await prisma.platformSetting.update({ where: platformWhere, data: { enablePublicMenus: false } });
      const unpublished = await read();
      assert.equal(unpublished.next?.id, "preview");
      assert.match(unpublished.next?.detail ?? "", /نمایش منوهای عمومی/);
      assert.equal(unpublished.publicReady, false);
      await prisma.platformSetting.update({ where: platformWhere, data: flags });
      await prisma.restaurant.update({ where: { id: restaurantId }, data: { orderingMode: "VIEW_ONLY", orderMode: "OPEN" } });
      await prisma.table.updateMany({ where: { restaurantId }, data: { status: "DISABLED" } });
      const open = await read();
      assert.equal(open.next, undefined);
      assert.match(open.ordering, /حالت مشاهده/);
      assert.equal(open.steps.find(step => step.id === "table")?.state, "optional");
      assert.equal(open.steps.find(step => step.id === "qr")?.link?.href, `${base}/menu#main-menu-qr`);
    });
  } finally {
    runtime.React = originalReact;
    await prisma.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    if (planId) await prisma.subscriptionPlan.deleteMany({ where: { id: planId } });
    await restorePlatform?.();
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await prisma.$disconnect();
  }
});
